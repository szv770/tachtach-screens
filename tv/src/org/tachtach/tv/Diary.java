package org.tachtach.tv;

import android.content.Context;
import android.util.Log;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** What happened on this stick, in one small file: Android's own log is gone after a restart. The computer reads it (order "log").
 *  Never an address, a code or a text of the screen: everything goes through Rules.clean. */
final class Diary {
    private static final int MAX = 40_000;
    private static String last = "";
    private static int again;

    static synchronized void add(Context c, String what) {
        String line = Rules.clean(what);
        Log.i("TachTachTV", line);
        // The same thing over and over (no internet all night) must not push out what came before.
        if (line.equals(last)) { again++; return; }
        String text = (again > 0 ? "    (the line above " + again + " more times)\n" : "") + new SimpleDateFormat("MM-dd HH:mm:ss", Locale.US).format(new Date()) + "  " + line + "\n";
        last = line;
        again = 0;
        try {
            File f = file(c);
            if (f.length() > MAX) {
                String all = read(c);
                Files.write(f.toPath(), all.substring(all.indexOf('\n', all.length() / 2) + 1).getBytes(StandardCharsets.UTF_8));
            }
            try (FileOutputStream o = new FileOutputStream(f, true)) { o.write(text.getBytes(StandardCharsets.UTF_8)); }
        } catch (IOException | RuntimeException e) { Log.w("TachTachTV", "diary", e); } // a full disk must never stop the screen
    }

    static synchronized String read(Context c) {
        try { return new String(Files.readAllBytes(file(c).toPath()), StandardCharsets.UTF_8) + (again > 0 ? "    (the line above " + again + " more times)\n" : ""); } catch (IOException e) { return ""; }
    }

    /** A crash of ours is written down first, then Android handles it as always. */
    static void catchCrashes(Context c) {
        final Thread.UncaughtExceptionHandler before = Thread.getDefaultUncaughtExceptionHandler();
        if (before instanceof Crash) return;
        Thread.setDefaultUncaughtExceptionHandler(new Crash(c.getApplicationContext(), before));
    }
    private static final class Crash implements Thread.UncaughtExceptionHandler {
        private final Context c;
        private final Thread.UncaughtExceptionHandler before;
        Crash(Context c, Thread.UncaughtExceptionHandler before) { this.c = c; this.before = before; }
        @Override public void uncaughtException(Thread t, Throwable e) {
            try {
                StringBuilder b = new StringBuilder("CRASH " + e);
                for (Throwable x = e; x != null && b.length() < 1500; x = x.getCause()) {
                    if (x != e) b.append(" caused by ").append(x);
                    int n = 0;
                    for (StackTraceElement s : x.getStackTrace()) if (n++ < 6) b.append(" < ").append(s.getClassName()).append('.').append(s.getMethodName()).append(':').append(s.getLineNumber());
                }
                add(c, b.toString());
            } catch (Throwable ignored) { // out of memory, for example
            } finally { // Android must always hear of it: otherwise the screen freezes instead of starting again
                if (before != null) before.uncaughtException(t, e);
            }
        }
    }
    private static File file(Context c) { return new File(c.getFilesDir(), "diary.txt"); }
    private Diary() { }
}
