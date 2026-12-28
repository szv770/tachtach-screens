package org.tachtach.tv;

import android.annotation.SuppressLint;
import android.content.Context;
import android.content.SharedPreferences;
import java.security.MessageDigest;

/** The few things kept on the stick. commit(), not apply(): a power cut right after must not lose them. */
@SuppressLint("ApplySharedPref")
final class Store {
    private final SharedPreferences p;
    Store(Context c) { p = c.getSharedPreferences("tv", Context.MODE_PRIVATE); }

    String address() { return p.getString("address", null); }
    void address(String a) { p.edit().putString("address", a).commit(); }

    boolean hasPin() { return p.contains("pin"); }
    void pin(String pin) { p.edit().putString("pin", hash(pin)).putInt("wrong", 0).putLong("until", 0).commit(); }
    boolean pinIs(String pin) { return MessageDigest.isEqual(hash(pin).getBytes(), p.getString("pin", "").getBytes()); }
    int wrong() { return p.getInt("wrong", 0); }
    long waitUntil() { return p.getLong("until", 0); }
    void wrong(int n, long until) { p.edit().putInt("wrong", n).putLong("until", until).commit(); }

    boolean perf() { return p.getBoolean("perf", false); }
    void perf(boolean on) { p.edit().putBoolean("perf", on).commit(); }

    /** Small counters for the test: how often the stick started, the page was restarted, and why the last time. */
    int count(String what) { return p.getInt("n-" + what, 0); }
    void add(String what) { p.edit().putInt("n-" + what, count(what) + 1).commit(); }
    void note(String text) { p.edit().putString("note", text).commit(); }
    String note() { return p.getString("note", "none"); }

    private static String hash(String s) {
        try {
            StringBuilder b = new StringBuilder();
            for (byte x : MessageDigest.getInstance("SHA-256").digest(("tachtach-tv:" + s).getBytes("UTF-8"))) b.append(String.format("%02x", x));
            return b.toString();
        } catch (Exception e) { throw new IllegalStateException(e); }
    }
}
