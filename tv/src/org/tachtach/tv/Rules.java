package org.tachtach.tv;

import java.net.URI;
import java.util.Locale;

/** The decisions, without anything of Android in them, so they are tested on a computer (RulesTest). */
final class Rules {
    private Rules() {}

    /** The address to show, or null when it is not one. https only; http only for {@code httpHost} (the simulator, debug build). */
    static String address(String typed, String httpHost) {
        if (typed == null) return null;
        String t = typed.trim();
        if (t.isEmpty() || t.length() > 500) return null;
        if (!t.contains("://")) t = "https://" + t;
        try {
            URI u = new URI(t);
            String scheme = String.valueOf(u.getScheme()).toLowerCase(Locale.ROOT);
            String host = u.getHost();
            if (host == null || u.getRawUserInfo() != null) return null;
            host = host.toLowerCase(Locale.ROOT);
            boolean plain = scheme.equals("http") && httpHost != null && host.equals(httpHost);
            if (!scheme.equals("https") && !plain) return null;
            if (!plain && !host.contains(".")) return null;
            String path = u.getRawPath() == null || u.getRawPath().isEmpty() ? "/" : u.getRawPath();
            return scheme + "://" + host + (u.getPort() > 0 ? ":" + u.getPort() : "") + path + (u.getRawQuery() == null ? "" : "?" + u.getRawQuery());
        } catch (Exception e) {
            return null;
        }
    }

    /** May the whole page go there? Only inside the site we were given (a frame inside the page is not asked). */
    static boolean sameSite(String home, String to) {
        try {
            URI a = new URI(home), b = new URI(to);
            return a.getScheme().equalsIgnoreCase(b.getScheme()) && a.getHost().equalsIgnoreCase(b.getHost()) && port(a) == port(b);
        } catch (Exception e) {
            return false;
        }
    }
    private static int port(URI u) { return u.getPort() > 0 ? u.getPort() : u.getScheme().equalsIgnoreCase("https") ? 443 : 80; }

    /**
     * The welcome page (/tv, one link for every stick) sends a stick that was just connected to the site of its school, with a one-time
     * ticket. Returns that site's own /tv, which is the address from then on; null for everything else. Only the welcome page may do this.
     */
    static String movedTo(String from, String to) {
        try {
            URI a = new URI(from), b = new URI(to);
            if (!"https".equalsIgnoreCase(a.getScheme()) || !"https".equalsIgnoreCase(b.getScheme()) || !"/tv".equals(a.getPath()) || !"/tv".equals(b.getPath()) || b.getRawQuery() != null) return null;
            if (b.getHost() == null || b.getRawUserInfo() != null || b.getRawFragment() == null || !b.getRawFragment().matches("join=[0-9a-f]{16}\\.[A-Za-z0-9_-]{43}")) return null;
            return address("https://" + b.getHost() + (b.getPort() > 0 ? ":" + b.getPort() : "") + "/tv", null);
        } catch (Exception e) {
            return null;
        }
    }

    /** The first two minutes after power-up there is no network yet, and the clock is wrong until there is one (seen on the real Onn: 5 to 20 s). No reason to frighten anybody. */
    static boolean starting(long sincePowerOn, int httpStatus) { return httpStatus == 0 && sincePowerOn < 120_000; }

    static String withPerf(String url) { return url + (url.contains("?") ? "&" : "?") + "perf=1"; }

    /** Seconds until the next try. A refused word is asked rarely: the site locks out whoever guesses fast. */
    static int retryAfter(int failures, int httpStatus) {
        if (httpStatus >= 400 && httpStatus < 500) return 300;
        int[] steps = {5, 10, 20, 40, 60};
        return steps[Math.max(0, Math.min(failures - 1, steps.length - 1))];
    }

    /**
     * Has the page really stopped answering? Only when it was on the TV and we kept asking all that time. A stick that slept, or an app
     * that Android froze behind the Settings, also has an old last answer (seen on the first real stick: a needless restart).
     */
    static boolean stuck(long now, long answeredAt, long askedBefore, long pingEvery, boolean onScreen, long patience) {
        return onScreen && now - askedBefore < 3 * pingEvery && now - answeredAt > patience;
    }

    /** One line for the diary: no web address (the live word is a kind of key), no e-mail, one line, not endless. */
    static String clean(String text) {
        String s = String.valueOf(text).replaceAll("(?i)\\b[a-z][a-z0-9+.-]*://[^\\s\"')<>]+", "<address>").replaceAll("(?i)/live/[^\\s\"')<>]+", "/live/<word>").replaceAll("[^\\s@]+@[^\\s@]+", "<mail>").replaceAll("\\s+", " ").trim();
        return s.length() > 1500 ? s.substring(0, 1500) + "..." : s;
    }

    static boolean goodPin(String p) { return p != null && p.matches("[0-9]{6}"); }

    /** After every fifth wrong code in a row the pad waits: 1, 5, then 15 minutes. In milliseconds. */
    static long pinWait(int wrong) {
        if (wrong < 5 || wrong % 5 != 0) return 0;
        return wrong == 5 ? 60_000L : wrong == 10 ? 300_000L : 900_000L;
    }

    /**
     * How long the pad still has to wait. The stick's own clock can be wrong after power-up, so this counts time since the start;
     * after a restart (another boot number) the whole wait begins again.
     */
    static long waitLeft(long wait, long since, int bootThen, long now, int bootNow) {
        if (wait <= 0) return 0;
        if (bootThen != bootNow || now < since) return wait;
        return Math.max(0, wait - (now - since));
    }

    /** Left, Right, Left, Right, OK on the remote, each within three seconds of the one before. */
    static final class Knock {
        private static final String WANTED = "LRLRO";
        private final StringBuilder keys = new StringBuilder();
        private long last;
        boolean key(char k, long now) {
            if (now - last > 3000) keys.setLength(0);
            last = now;
            keys.append(k);
            if (keys.length() > WANTED.length()) keys.deleteCharAt(0);
            if (!keys.toString().equals(WANTED)) return false;
            keys.setLength(0);
            return true;
        }
    }
}
