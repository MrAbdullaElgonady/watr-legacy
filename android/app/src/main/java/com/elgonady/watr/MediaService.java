package com.elgonady.watr;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.MediaMetadataRetriever;
import android.media.MediaPlayer;
import android.media.PlaybackParams;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;

/**
 * تشغيل الصوت في الخلفية: MediaPlayer + MediaSession + إشعار بتحكم كامل.
 * الواجهة (WebView) بتكلّم السيرفس عن طريق الجسر، والسيرفس بيرجّع الحالة.
 */
public class MediaService extends Service {

    static MediaService inst;

    private MediaPlayer mp;
    private MediaSession session;
    private AudioManager am;
    private AudioFocusRequest focusReq;
    private PowerManager.WakeLock wake;
    private NotificationManager nm;

    private final JSONArray queue = new JSONArray();
    private int index = -1;
    private float speed = 1f;
    private int sleepMinutes = 0;
    private final Handler h = new Handler(Looper.getMainLooper());
    private SharedPreferences sp;

    static final String CH = "watr_playback";
    static final int NID = 4401;

    public static MediaService get() { return inst; }

    @Override public void onCreate() {
        super.onCreate();
        inst = this;
        sp = getSharedPreferences("watr", MODE_PRIVATE);
        nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        createChannel();
        mp = new MediaPlayer();
        mp.setAudioAttributes(new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build());
        mp.setOnCompletionListener(new MediaPlayer.OnCompletionListener() {
            @Override public void onCompletion(MediaPlayer m) { onEnded(); }
        });
        mp.setOnErrorListener(new MediaPlayer.OnErrorListener() {
            @Override public boolean onError(MediaPlayer m, int what, int extra) {
                Log.w("player error " + what + "/" + extra);
                notifyJs("{\"type\":\"state\",\"pos\":0,\"dur\":0,\"playing\":false}");
                return true;
            }
        });
        setupSession();
        startForeground(NID, buildNotification());
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel c = new NotificationChannel(CH, "التشغيل", NotificationManager.IMPORTANCE_LOW);
            c.setDescription("تحكم التشغيل في الخلفية");
            c.setShowBadge(false);
            c.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(c);
        }
    }

    private void setupSession() {
        session = new MediaSession(this, "Watr");
        session.setFlags(MediaSession.FLAG_HANDLES_MEDIA_BUTTONS | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS);
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { play(); }
            @Override public void onPause() { pause(); }
            @Override public void onSkipToNext() { next(); }
            @Override public void onSkipToPrevious() { prev(); }
            @Override public void onSeekTo(long pos) { seek(pos); }
            @Override public void onStop() { stopPlay(); }
        });
        session.setActive(true);
        setState(false);
    }

    private void setState(boolean playing) {
        try {
            PlaybackState.Builder b = new PlaybackState.Builder()
                    .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE
                            | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_SKIP_TO_NEXT
                            | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_SEEK_TO
                            | PlaybackState.ACTION_STOP);
            b.setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED, position(), speed);
            session.setPlaybackState(b.build());
        } catch (Throwable t) { Log.w("state: " + t); }
    }

    private long position() { try { return mp == null ? 0 : mp.getCurrentPosition(); } catch (Throwable t) { return 0; } }
    private long duration() { try { return mp == null ? 0 : mp.getDuration(); } catch (Throwable t) { return 0; } }

    private JSONObject cur() {
        try { return queue.optJSONObject(index); } catch (Throwable t) { return null; }
    }

    private void notifyJs(String json) {
        try { if (MainActivity.inst != null) MainActivity.inst.emit(json); } catch (Throwable ignored) { }
    }

    /* ------------- واجهة الأوامر ------------- */
    void loadQueue(String json, int startIndex) {
        try {
            JSONArray arr = new JSONArray(json);
            synchronized (queue) {
                while (queue.length() > 0) queue.remove(0);
                for (int i = 0; i < arr.length(); i++) queue.put(arr.get(i));
            }
            playIndex(startIndex);
        } catch (Throwable t) { Log.w("loadQueue: " + t); }
    }

    void playIndex(int i) {
        try {
            JSONObject o = queue.optJSONObject(i);
            if (o == null) return;
            index = i;
            String path = o.optString("path", "");
            String url = o.optString("url", "");
            mp.reset();
            if (path != null && !path.isEmpty()) mp.setDataSource(path);
            else mp.setDataSource(this, Uri.parse(url));
            mp.prepare();
            applySpeed();
            int res = (int) sp.getLong("resume_" + o.optString("id", ""), 0);
            if (res > 3000 && res < duration() - 2000) mp.seekTo(res);
            mp.start();
            updateMeta(o);
            setState(true);
            startForeground(NID, buildNotification());
            notifyJs("{\"type\":\"track\",\"index\":" + index + "}");
            armSleep();
            acquireWake();
        } catch (Throwable t) {
            Log.w("playIndex: " + t);
            notifyJs("{\"type\":\"state\",\"pos\":0,\"dur\":0,\"playing\":false}");
        }
    }

    private void updateMeta(JSONObject o) {
        try {
            MediaMetadata.Builder b = new MediaMetadata.Builder()
                    .putString(MediaMetadata.METADATA_KEY_TITLE, o.optString("title", "وتر"))
                    .putString(MediaMetadata.METADATA_KEY_ARTIST, o.optString("artist", ""))
                    .putString(MediaMetadata.METADATA_KEY_ALBUM, o.optString("album", ""))
                    .putLong(MediaMetadata.METADATA_KEY_DURATION, duration());
            Bitmap art = embeddedArt(o.optString("path", ""));
            if (art != null) b.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, art);
            session.setMetadata(b.build());
        } catch (Throwable t) { Log.w("meta: " + t); }
    }

    private Bitmap embeddedArt(String path) {
        if (path == null || path.isEmpty()) return null;
        MediaMetadataRetriever r = new MediaMetadataRetriever();
        try {
            r.setDataSource(path);
            byte[] pic = r.getEmbeddedPicture();
            if (pic != null) return BitmapFactory.decodeByteArray(pic, 0, pic.length);
        } catch (Throwable ignored) { }
        finally { try { r.release(); } catch (Throwable ignored) { } }
        return null;
    }

    void play() {
        try {
            if (mp == null) return;
            if (!mp.isPlaying() && queue.length() > 0) {
                requestFocus();
                mp.start(); setState(true); startForeground(NID, buildNotification()); acquireWake();
            }
        } catch (Throwable t) { Log.w("play: " + t); }
    }

    void pause() {
        try {
            if (mp != null && mp.isPlaying()) {
                mp.pause();
                saveResume();
                setState(false);
                if (Build.VERSION.SDK_INT >= 24) stopForeground(false);
                startForeground(NID, buildNotification());
            }
        } catch (Throwable t) { Log.w("pause: " + t); }
    }

    void stopPlay() {
        try {
            saveResume();
            if (mp != null) { mp.stop(); mp.reset(); }
            setState(false);
            stopForeground(true);
            releaseWake();
        } catch (Throwable t) { Log.w("stop: " + t); }
    }

    void next() {
        if (index + 1 < queue.length()) playIndex(index + 1);
        else { pause(); }
    }

    void prev() {
        if (position() > 4000) { seek(0); return; }
        if (index > 0) playIndex(index - 1); else seek(0);
    }

    void seek(long ms) {
        try { mp.seekTo((int) Math.max(0, ms)); setState(mp.isPlaying()); } catch (Throwable t) { Log.w("seek: " + t); }
    }

    void setSpeed(float s) {
        speed = s;
        applySpeed();
        setState(mp != null && mp.isPlaying());
    }

    private void applySpeed() {
        if (Build.VERSION.SDK_INT >= 23) {
            try {
                PlaybackParams pp = new PlaybackParams();
                pp.setSpeed(speed);
                pp.setPitch(1f);
                mp.setPlaybackParams(pp);
            } catch (Throwable t) { Log.w("speed: " + t); }
        }
    }

    void setSleep(int minutes) {
        sleepMinutes = minutes;
        armSleep();
    }

    private void armSleep() {
        h.removeCallbacksAndMessages(null);
        if (sleepMinutes > 0) {
            h.postDelayed(new Runnable() {
                @Override public void run() {
                    pause();
                    sleepMinutes = 0;
                    notifyJs("{\"type\":\"sleep\"}");
                }
            }, sleepMinutes * 60000L);
        }
    }

    String stateJson() {
        try {
            JSONObject o = new JSONObject();
            o.put("pos", position());
            o.put("dur", duration());
            o.put("playing", mp != null && mp.isPlaying());
            o.put("index", index);
            return o.toString();
        } catch (Throwable t) { return "{}"; }
    }

    private void saveResume() {
        try {
            JSONObject o = cur();
            if (o != null) sp.edit().putLong("resume_" + o.optString("id", ""), position()).apply();
        } catch (Throwable ignored) { }
    }

    private void onEnded() {
        saveResume();
        if (index + 1 < queue.length()) playIndex(index + 1);
        else { setState(false); notifyJs("{\"type\":\"state\",\"pos\":" + duration() + ",\"dur\":" + duration() + ",\"playing\":false}"); }
    }

    private void requestFocus() {
        try {
            if (Build.VERSION.SDK_INT >= 26) {
                if (focusReq == null) {
                    focusReq = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                            .setAudioAttributes(new AudioAttributes.Builder()
                                    .setUsage(AudioAttributes.USAGE_MEDIA)
                                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
                            .setOnAudioFocusChangeListener(new AudioManager.OnAudioFocusChangeListener() {
                                @Override public void onAudioFocusChange(int f) {
                                    if (f == AudioManager.AUDIOFOCUS_LOSS) pause();
                                    else if (f == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) pause();
                                }
                            }).build();
                }
                am.requestAudioFocus(focusReq);
            } else {
                am.requestAudioFocus(null, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN);
            }
        } catch (Throwable ignored) { }
    }

    private void acquireWake() {
        try {
            if (wake == null) {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                wake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "watr:playback");
                wake.setReferenceCounted(false);
            }
            if (!wake.isHeld()) wake.acquire(3 * 60 * 60 * 1000L);
        } catch (Throwable ignored) { }
    }

    private void releaseWake() {
        try { if (wake != null && wake.isHeld()) wake.release(); } catch (Throwable ignored) { }
    }

    private PendingIntent act(String action, int code) {
        Intent i = new Intent(this, MediaService.class).setAction(action);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) flags |= PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getService(this, code, i, flags);
    }

    private Notification buildNotification() {
        Intent open = new Intent(this, MainActivity.class);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) flags |= PendingIntent.FLAG_IMMUTABLE;
        PendingIntent pi = PendingIntent.getActivity(this, 0, open, flags);
        JSONObject o = cur();
        String title = o == null ? "وتر" : o.optString("title", "وتر");
        String sub = o == null ? "" : o.optString("artist", "");
        boolean playing = mp != null && mp.isPlaying();

        Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(this, CH) : new Notification.Builder(this);
        b.setSmallIcon(R.drawable.ic_stat)
                .setContentTitle(title)
                .setContentText(sub)
                .setContentIntent(pi)
                .setOngoing(playing)
                .setOnlyAlertOnce(true)
                .setShowWhen(false)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .addAction(new Notification.Action.Builder(null, "السابق", act("PREV", 1)).build())
                .addAction(new Notification.Action.Builder(null, playing ? "إيقاف" : "تشغيل", act("TOGGLE", 2)).build())
                .addAction(new Notification.Action.Builder(null, "التالي", act("NEXT", 3)).build());
        if (Build.VERSION.SDK_INT >= 21) {
            Notification.MediaStyle st = new Notification.MediaStyle().setShowActionsInCompactView(0, 1, 2);
            try { st.setMediaSession(session.getSessionToken()); } catch (Throwable ignored) { }
            b.setStyle(st);
        }
        Bitmap art = o == null ? null : embeddedArt(o.optString("path", ""));
        if (art != null) b.setLargeIcon(art);
        return b.build();
    }

    private void refreshNotification() {
        try { nm.notify(NID, buildNotification()); } catch (Throwable ignored) { }
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        try {
            String a = intent == null ? null : intent.getAction();
            if (a != null) {
                if (a.equals("TOGGLE")) { if (mp != null && mp.isPlaying()) pause(); else play(); refreshNotification(); notifyJs(stateJson("state")); }
                else if (a.equals("NEXT")) { next(); refreshNotification(); }
                else if (a.equals("PREV")) { prev(); refreshNotification(); }
                else if (a.equals("STOP")) { stopPlay(); }
            }
        } catch (Throwable t) { Log.w("onStartCommand: " + t); }
        return START_STICKY;
    }

    private String stateJson(String type) {
        try {
            JSONObject o = new JSONObject(stateJson());
            o.put("type", type);
            return o.toString();
        } catch (Throwable t) { return "{\"type\":\"state\"}"; }
    }

    @Override public IBinder onBind(Intent i) { return null; }

    @Override public void onTaskRemoved(Intent rootIntent) {
        // سيب التشغيل شغّال حتى لو المستخدم قفل التطبيق من قائمة التشغيل
        super.onTaskRemoved(rootIntent);
    }

    @Override public void onDestroy() {
        try { saveResume(); } catch (Throwable ignored) { }
        releaseWake();
        try { if (session != null) { session.setActive(false); session.release(); } } catch (Throwable ignored) { }
        try { if (mp != null) { mp.release(); mp = null; } } catch (Throwable ignored) { }
        inst = null;
        super.onDestroy();
    }
}
