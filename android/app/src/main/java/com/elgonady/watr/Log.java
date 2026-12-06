package com.elgonady.watr;

/** سجل بسيط — بيبان في logcat باسم Watr. */
public final class Log {
    static final String TAG = "Watr";
    private Log() { }
    public static void w(String m) { try { android.util.Log.w(TAG, String.valueOf(m)); } catch (Throwable ignored) { } }
    public static void i(String m) { try { android.util.Log.i(TAG, String.valueOf(m)); } catch (Throwable ignored) { } }
}
