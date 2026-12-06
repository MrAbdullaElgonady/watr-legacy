package com.elgonady.watr;

import android.content.Context;
import android.content.res.AssetManager;
import android.media.MediaMetadataRetriever;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * سيرفر صغير على 127.0.0.1 يقدّم واجهة التطبيق من assets والملفات من التخزين.
 * WebView بيشتغل على نفس الأصل، فالصوت والفيديو بيشتغلوا مع السحب (Range) والغلاف المدمج.
 */
public final class MediaServer {
    private final Context ctx;
    private ServerSocket server;
    private int port;
    private volatile boolean running;
    private final ExecutorService pool = Executors.newFixedThreadPool(4);

    MediaServer(Context c) { this.ctx = c.getApplicationContext(); }

    int port() { return port; }
    String base() { return "http://127.0.0.1:" + port; }

    void start() {
        try {
            server = new ServerSocket(0, 16, InetAddress.getByName("127.0.0.1"));
            port = server.getLocalPort();
            running = true;
            Thread t = new Thread(new Runnable() {
                @Override public void run() {
                    while (running) {
                        try {
                            final Socket s = server.accept();
                            pool.execute(new Runnable() {
                                @Override public void run() { handle(s); }
                            });
                        } catch (Throwable e) {
                            if (running) Log.w("accept: " + e);
                        }
                    }
                }
            }, "watr-http");
            t.setDaemon(true);
            t.start();
        } catch (Throwable t) {
            Log.w("server start: " + t);
        }
    }

    void stop() {
        running = false;
        try { if (server != null) server.close(); } catch (Throwable ignored) { }
        pool.shutdownNow();
    }

    private void handle(Socket s) {
        try {
            s.setSoTimeout(20000);
            InputStream in = s.getInputStream();
            StringBuilder head = new StringBuilder();
            int c, nl = 0;
            while ((c = in.read()) != -1) {
                head.append((char) c);
                if (c == '\n') { nl++; if (nl == 2) break; } else if (c != '\r') nl = 0;
                if (head.length() > 8192) break;
            }
            String[] lines = head.toString().split("\r?\n");
            if (lines.length == 0) { s.close(); return; }
            String[] req = lines[0].split(" ");
            if (req.length < 2) { s.close(); return; }
            String method = req[0];
            String target = req[1];
            Map<String, String> hdrs = new HashMap<>();
            for (int i = 1; i < lines.length; i++) {
                int p = lines[i].indexOf(':');
                if (p > 0) hdrs.put(lines[i].substring(0, p).trim().toLowerCase(), lines[i].substring(p + 1).trim());
            }
            String path = target;
            String query = "";
            int q = target.indexOf('?');
            if (q >= 0) { path = target.substring(0, q); query = target.substring(q + 1); }
            String p = null;
            if (query.startsWith("p=")) p = URLDecoder.decode(query.substring(2), "UTF-8");

            if (path.equals("/m") && p != null) serveFile(s, method, new File(p), hdrs);
            else if (path.equals("/art") && p != null) serveArt(s, p);
            else if (path.startsWith("/ui/")) serveAsset(s, method, path.substring(4));
            else if (path.equals("/") || path.equals("/index.html")) serveAsset(s, method, "/index.html");
            else send(s, 404, "text/plain", "not found".getBytes("UTF-8"), null);
        } catch (Throwable t) {
            Log.w("handle: " + t);
        } finally {
            try { s.close(); } catch (Throwable ignored) { }
        }
    }

    private void serveAsset(Socket s, String method, String assetPath) throws IOException {
        AssetManager am = ctx.getAssets();
        String ap = assetPath.startsWith("/") ? "ui" + assetPath : "ui/" + assetPath;
        InputStream is = null;
        try {
            is = am.open(ap);
        } catch (Throwable t) {
            send(s, 404, "text/plain", "missing".getBytes("UTF-8"), null);
            return;
        }
        byte[] data = readAll(is);
        is.close();
        send(s, 200, mimeOf(assetPath), data, null);
    }

    private void serveFile(Socket s, String method, File f, Map<String, String> hdrs) throws IOException {
        if (!f.exists() || !f.isFile()) { send(s, 404, "text/plain", "missing".getBytes("UTF-8"), null); return; }
        long len = f.length();
        long start = 0, end = len - 1;
        String range = hdrs.get("range");
        boolean partial = false;
        if (range != null && range.startsWith("bytes=")) {
            String[] parts = range.substring(6).split("-");
            try {
                if (parts.length > 0 && !parts[0].isEmpty()) start = Long.parseLong(parts[0].trim());
                if (parts.length > 1 && !parts[1].isEmpty()) end = Long.parseLong(parts[1].trim());
                if (end >= len) end = len - 1;
                if (start < 0) start = 0;
                if (start > end) { start = 0; end = len - 1; }
                partial = true;
            } catch (Throwable ignored) { }
        }
        long chunk = end - start + 1;
        OutputStream os = s.getOutputStream();
        StringBuilder h = new StringBuilder();
        h.append(partial ? "HTTP/1.1 206 Partial Content\r\n" : "HTTP/1.1 200 OK\r\n");
        h.append("Content-Type: ").append(mimeOf(f.getName())).append("\r\n");
        h.append("Accept-Ranges: bytes\r\n");
        h.append("Access-Control-Allow-Origin: *\r\n");
        h.append("Cache-Control: no-store\r\n");
        h.append("Content-Length: ").append(chunk).append("\r\n");
        if (partial) h.append("Content-Range: bytes ").append(start).append("-").append(end).append("/").append(len).append("\r\n");
        h.append("Connection: close\r\n\r\n");
        os.write(h.toString().getBytes("UTF-8"));
        if (!"HEAD".equals(method)) {
            FileInputStream fis = new FileInputStream(f);
            try {
                long skipped = 0;
                while (skipped < start) { long k = fis.skip(start - skipped); if (k <= 0) break; skipped += k; }
                byte[] buf = new byte[64 * 1024];
                long left = chunk;
                while (left > 0) {
                    int r = fis.read(buf, 0, (int) Math.min(buf.length, left));
                    if (r <= 0) break;
                    os.write(buf, 0, r);
                    left -= r;
                }
            } finally { fis.close(); }
        }
        os.flush();
    }

    private void serveArt(Socket s, String path) throws IOException {
        MediaMetadataRetriever r = new MediaMetadataRetriever();
        try {
            r.setDataSource(path);
            byte[] pic = r.getEmbeddedPicture();
            if (pic == null || pic.length == 0) { send(s, 404, "text/plain", "noart".getBytes("UTF-8"), null); return; }
            send(s, 200, "image/jpeg", pic, null);
        } catch (Throwable t) {
            send(s, 404, "text/plain", "noart".getBytes("UTF-8"), null);
        } finally {
            try { r.release(); } catch (Throwable ignored) { }
        }
    }

    private void send(Socket s, int code, String type, byte[] body, Map<String, String> extra) throws IOException {
        OutputStream os = s.getOutputStream();
        StringBuilder h = new StringBuilder();
        h.append("HTTP/1.1 ").append(code).append(code == 200 ? " OK" : " ERR").append("\r\n");
        h.append("Content-Type: ").append(type).append("\r\n");
        h.append("Content-Length: ").append(body.length).append("\r\n");
        h.append("Access-Control-Allow-Origin: *\r\n");
        h.append("Connection: close\r\n\r\n");
        os.write(h.toString().getBytes("UTF-8"));
        os.write(body);
        os.flush();
    }

    private static byte[] readAll(InputStream is) throws IOException {
        java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
        byte[] b = new byte[16 * 1024];
        int r;
        while ((r = is.read(b)) > 0) bo.write(b, 0, r);
        return bo.toByteArray();
    }

    static String mimeOf(String name) {
        String n = name.toLowerCase();
        if (n.endsWith(".html")) return "text/html; charset=utf-8";
        if (n.endsWith(".css")) return "text/css; charset=utf-8";
        if (n.endsWith(".js")) return "application/javascript; charset=utf-8";
        if (n.endsWith(".json")) return "application/json; charset=utf-8";
        if (n.endsWith(".ttf")) return "font/ttf";
        if (n.endsWith(".png")) return "image/png";
        if (n.endsWith(".jpg") || n.endsWith(".jpeg")) return "image/jpeg";
        if (n.endsWith(".svg")) return "image/svg+xml";
        if (n.endsWith(".mp3")) return "audio/mpeg";
        if (n.endsWith(".m4a") || n.endsWith(".aac")) return "audio/mp4";
        if (n.endsWith(".wav")) return "audio/wav";
        if (n.endsWith(".ogg") || n.endsWith(".oga")) return "audio/ogg";
        if (n.endsWith(".opus")) return "audio/opus";
        if (n.endsWith(".flac")) return "audio/flac";
        if (n.endsWith(".mp4") || n.endsWith(".m4v")) return "video/mp4";
        if (n.endsWith(".webm")) return "video/webm";
        if (n.endsWith(".mkv")) return "video/x-matroska";
        if (n.endsWith(".avi")) return "video/x-msvideo";
        if (n.endsWith(".mov")) return "video/quicktime";
        if (n.endsWith(".3gp")) return "video/3gpp";
        return "application/octet-stream";
    }
}
