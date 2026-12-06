package com.elgonady.watr;

import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** قراءة مكتبة الصوت والفيديو + التنقل في ملفات الجهاز. */
public final class Library {

    static final Set<String> AUDIO_EXT = new HashSet<>(Arrays.asList(
            "mp3", "m4a", "aac", "wav", "ogg", "oga", "flac", "opus", "m4b", "3gp", "amr", "mid", "xmf", "wma"));
    static final Set<String> VIDEO_EXT = new HashSet<>(Arrays.asList(
            "mp4", "mkv", "webm", "avi", "mov", "3gp", "ts", "m4v", "flv", "wmv", "mpg", "mpeg"));

    private Library() { }

    static String extOf(String name) {
        if (name == null) return "";
        int i = name.lastIndexOf('.');
        return i < 0 ? "" : name.substring(i + 1).toLowerCase();
    }

    static boolean isMedia(File f) {
        String e = extOf(f.getName());
        return AUDIO_EXT.contains(e) || VIDEO_EXT.contains(e);
    }

    static String kindOf(String name) {
        String e = extOf(name);
        if (VIDEO_EXT.contains(e)) return "video";
        if (AUDIO_EXT.contains(e)) return "audio";
        return "";
    }

    /** كل الملفات من MediaStore (صوت + فيديو). */
    static JSONArray scan(Context ctx) {
        JSONArray out = new JSONArray();
        Set<String> seen = new HashSet<>();
        try {
            collect(ctx, MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, true, out, seen);
        } catch (Throwable t) { Log.w("scan audio: " + t); }
        try {
            collect(ctx, MediaStore.Video.Media.EXTERNAL_CONTENT_URI, false, out, seen);
        } catch (Throwable t) { Log.w("scan video: " + t); }
        try {
            scanTree(new File(Environment.getExternalStorageDirectory(), ""), out, seen, 0);
        } catch (Throwable t) { Log.w("scan tree: " + t); }
        return out;
    }

    private static void collect(Context ctx, Uri uri, boolean audio, JSONArray out, Set<String> seen) {
        String[] cols = {
                MediaStore.MediaColumns._ID, MediaStore.MediaColumns.TITLE,
                MediaStore.MediaColumns.DISPLAY_NAME, MediaStore.MediaColumns.DATA,
                MediaStore.MediaColumns.SIZE, MediaStore.MediaColumns.DATE_ADDED,
                MediaStore.MediaColumns.MIME_TYPE, MediaStore.MediaColumns.DURATION
        };
        Cursor c = null;
        try {
            c = ctx.getContentResolver().query(uri, cols, null, null,
                    MediaStore.MediaColumns.DATE_ADDED + " DESC");
            if (c == null) return;
            while (c.moveToNext()) {
                String path = str(c, 3);
                String name = str(c, 2);
                if (path == null) continue;
                if (seen.contains(path)) continue;
                JSONObject o = new JSONObject();
                String title = str(c, 1);
                if (title == null || title.trim().isEmpty()) title = stripExt(name);
                o.put("id", "m" + c.getLong(0) + (audio ? "a" : "v"));
                o.put("title", title);
                o.put("path", path);
                o.put("folder", folderOf(path));
                o.put("kind", audio ? "audio" : "video");
                o.put("ext", extOf(name));
                o.put("size", c.getLong(4));
                o.put("date", c.getLong(5) * 1000L);
                long dur = c.getLong(7);
                o.put("dur", dur);
                String mime = str(c, 6);
                o.put("mime", mime == null ? "" : mime);
                o.put("artist", audio ? safeArtist(ctx, c.getLong(0)) : "");
                o.put("album", audio ? safeAlbum(ctx, c.getLong(0)) : "");
                out.put(o);
                seen.add(path);
            }
        } catch (Throwable t) {
            Log.w("collect: " + t);
        } finally {
            if (c != null) try { c.close(); } catch (Throwable ignored) { }
        }
    }

    private static String safeArtist(Context ctx, long id) {
        try {
            Uri u = android.content.ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, id);
            Cursor c = ctx.getContentResolver().query(u, new String[]{MediaStore.Audio.Media.ARTIST}, null, null, null);
            if (c != null) {
                String v = c.moveToFirst() ? c.getString(0) : "";
                c.close();
                return v == null || "<unknown>".equals(v) ? "" : v;
            }
        } catch (Throwable ignored) { }
        return "";
    }

    private static String safeAlbum(Context ctx, long id) {
        try {
            Uri u = android.content.ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, id);
            Cursor c = ctx.getContentResolver().query(u, new String[]{MediaStore.Audio.Media.ALBUM}, null, null, null);
            if (c != null) {
                String v = c.moveToFirst() ? c.getString(0) : "";
                c.close();
                return v == null || "<unknown>".equals(v) ? "" : v;
            }
        } catch (Throwable ignored) { }
        return "";
    }

    private static String str(Cursor c, int i) {
        try { return c.isNull(i) ? null : c.getString(i); } catch (Throwable t) { return null; }
    }

    private static String stripExt(String n) {
        if (n == null) return "";
        int i = n.lastIndexOf('.');
        return i > 0 ? n.substring(0, i) : n;
    }

    static String folderOf(String path) {
        if (path == null) return "بدون مجلد";
        int i = path.lastIndexOf('/');
        if (i <= 0) return "بدون مجلد";
        String dir = path.substring(0, i);
        String[] parts = dir.split("/");
        String last = parts.length > 0 ? parts[parts.length - 1] : dir;
        String root = Environment.getExternalStorageDirectory().getAbsolutePath();
        String rel = dir.startsWith(root) ? dir.substring(root.length()) : dir;
        if (rel.startsWith("/")) rel = rel.substring(1);
        return rel.isEmpty() ? last : rel;
    }

    /** يمشي على شجرة التخزين ويلقط الملفات اللي MediaStore سابها. */
    private static void scanTree(File dir, JSONArray out, Set<String> seen, int depth) {
        if (depth > 8 || dir == null) return;
        File[] files = dir.listFiles();
        if (files == null) return;
        for (File f : files) {
            String n = f.getName();
            if (n.startsWith(".")) continue;
            if (f.isDirectory()) {
                if (n.equals("Android") || n.equals("data") || n.equals("obb")) continue;
                scanTree(f, out, seen, depth + 1);
            } else if (isMedia(f) && !seen.contains(f.getAbsolutePath())) {
                try {
                    JSONObject o = new JSONObject();
                    o.put("id", "f" + Integer.toHexString(f.getAbsolutePath().hashCode()));
                    o.put("title", stripExt(n));
                    o.put("path", f.getAbsolutePath());
                    o.put("folder", folderOf(f.getAbsolutePath()));
                    o.put("kind", kindOf(n));
                    o.put("ext", extOf(n));
                    o.put("size", f.length());
                    o.put("date", f.lastModified());
                    o.put("dur", 0);
                    o.put("mime", "");
                    o.put("artist", "");
                    o.put("album", "");
                    out.put(o);
                    seen.add(f.getAbsolutePath());
                } catch (Throwable ignored) { }
            }
        }
    }

    /** تصفح مجلد: مجلدات + ملفات. */
    static JSONObject browse(String path) {
        JSONObject o = new JSONObject();
        try {
            File dir = (path == null || path.isEmpty())
                    ? Environment.getExternalStorageDirectory()
                    : new File(path);
            o.put("path", dir.getAbsolutePath());
            o.put("parent", dir.getParent() == null ? "" : dir.getParent());
            JSONArray dirs = new JSONArray(), files = new JSONArray();
            File[] list = dir.listFiles();
            if (list != null) {
                List<File> ds = new ArrayList<>(), fs = new ArrayList<>();
                for (File f : list) {
                    if (f.getName().startsWith(".")) continue;
                    if (f.isDirectory()) ds.add(f); else if (isMedia(f)) fs.add(f);
                }
                Collections.sort(ds, byName);
                Collections.sort(fs, byName);
                for (File f : ds) {
                    JSONObject d = new JSONObject();
                    d.put("name", f.getName());
                    d.put("path", f.getAbsolutePath());
                    dirs.put(d);
                }
                for (File f : fs) {
                    JSONObject x = new JSONObject();
                    x.put("id", "f" + Integer.toHexString(f.getAbsolutePath().hashCode()));
                    x.put("title", stripExt(f.getName()));
                    x.put("path", f.getAbsolutePath());
                    x.put("folder", folderOf(f.getAbsolutePath()));
                    x.put("kind", kindOf(f.getName()));
                    x.put("ext", extOf(f.getName()));
                    x.put("size", f.length());
                    x.put("date", f.lastModified());
                    x.put("dur", 0);
                    x.put("artist", "");
                    x.put("album", "");
                    files.put(x);
                }
            }
            o.put("dirs", dirs);
            o.put("files", files);
        } catch (Throwable t) {
            Log.w("browse: " + t);
        }
        return o;
    }

    private static final Comparator<File> byName = new Comparator<File>() {
        @Override public int compare(File a, File b) {
            return a.getName().compareToIgnoreCase(b.getName());
        }
    };

    /** جذور التخزين المتاحة (داخلي + كارت ميموري). */
    static JSONArray roots() {
        JSONArray a = new JSONArray();
        try {
            JSONObject o = new JSONObject();
            o.put("name", "التخزين الداخلي");
            o.put("path", Environment.getExternalStorageDirectory().getAbsolutePath());
            a.put(o);
            if (Build.VERSION.SDK_INT >= 19) {
                for (File f : new File("/storage").listFiles() == null ? new File[0] : new File("/storage").listFiles()) {
                    if (f.isDirectory() && !f.getName().equals("emulated") && !f.getName().equals("self")) {
                        JSONObject x = new JSONObject();
                        x.put("name", f.getName());
                        x.put("path", f.getAbsolutePath());
                        a.put(x);
                    }
                }
            }
        } catch (Throwable ignored) { }
        return a;
    }
}
