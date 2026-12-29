package org.tachtach.tv;

import android.annotation.SuppressLint;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.SystemClock;
import android.provider.Settings;
import java.security.MessageDigest;
import java.util.Collections;
import java.util.HashSet;
import java.util.Set;

/** The few things kept on the stick. commit(), not apply(): a power cut right after must not lose them. */
@SuppressLint("ApplySharedPref")
final class Store {
    private final SharedPreferences p;
    private final Context c;
    Store(Context c) { this.c = c; p = c.getSharedPreferences("tv", Context.MODE_PRIVATE); }

    /** The address that was typed or connected, or else the welcome link built into the app (build.sh, TT_TV_START): it shows a QR code. */
    String address() { return p.getString("address", welcome()); }
    /** null = back to the welcome link. */
    void address(String a) { p.edit().putString("address", a).commit(); }
    String welcome() { return Rules.address(c.getString(R.string.start_link), null); }

    boolean hasPin() { return p.contains("pin"); }
    void pin(String pin) { p.edit().putString("pin", hash(pin)).putInt("wrong", 0).putLong("wait", 0).commit(); }
    boolean pinIs(String pin) { return MessageDigest.isEqual(hash(pin).getBytes(), p.getString("pin", "").getBytes()); }
    int wrong() { return p.getInt("wrong", 0); }
    void wrong(int n, long wait) { p.edit().putInt("wrong", n).putLong("wait", wait).putLong("since", SystemClock.elapsedRealtime()).putInt("boot", boot()).commit(); }
    /** Milliseconds the staff code pad still has to wait. After a restart the whole wait starts again, and is written down so. */
    long waitLeft() {
        long wait = p.getLong("wait", 0);
        if (wait > 0 && p.getInt("boot", -1) != boot()) wrong(wrong(), wait);
        return Rules.waitLeft(wait, p.getLong("since", 0), p.getInt("boot", -1), SystemClock.elapsedRealtime(), boot());
    }
    private int boot() { return Settings.Global.getInt(c.getContentResolver(), Settings.Global.BOOT_COUNT, 0); }

    /** The home apps we hid, to bring back when the lock comes off. */
    Set<String> hidden() { return p.getStringSet("hidden", Collections.emptySet()); }
    void hidden(Set<String> all) { p.edit().putStringSet("hidden", new HashSet<>(all)).commit(); }

    /** "Leave the kiosk" was chosen, and the stick has not restarted since. */
    boolean open() { return p.getInt("open", -1) == boot(); }
    void open(boolean on) { p.edit().putInt("open", on ? boot() : -1).commit(); Diary.add(c, on ? "the kiosk is open" : "the kiosk is closed again"); }

    boolean perf() { return p.getBoolean("perf", false); }
    void perf(boolean on) { p.edit().putBoolean("perf", on).commit(); }

    /** Small counters for the test: how often the stick started, the page was restarted, and why the last time. */
    int count(String what) { return p.getInt("n-" + what, 0); }
    void add(String what) { p.edit().putInt("n-" + what, count(what) + 1).commit(); }
    void note(String text) { p.edit().putString("note", text).commit(); Diary.add(c, "problem: " + text); }
    String note() { return p.getString("note", "none"); }

    private static String hash(String s) {
        try {
            StringBuilder b = new StringBuilder();
            for (byte x : MessageDigest.getInstance("SHA-256").digest(("tachtach-tv:" + s).getBytes("UTF-8"))) b.append(String.format("%02x", x));
            return b.toString();
        } catch (Exception e) { throw new IllegalStateException(e); }
    }
}
