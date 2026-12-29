package org.tachtach.tv;

import android.app.admin.DeviceAdminReceiver;
import android.app.admin.DevicePolicyManager;
import android.app.admin.SystemUpdatePolicy;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.net.wifi.WifiManager;
import android.os.BatteryManager;
import android.os.UserManager;
import android.provider.Settings;
import java.util.Set;
import java.util.TreeSet;

/** The lock. It only does something once a computer has made this app the stick's "device owner" (kit/stick.ps1). */
public final class Owner extends DeviceAdminReceiver {
    static ComponentName me(Context c) { return new ComponentName(c, Owner.class); }
    static DevicePolicyManager dpm(Context c) { return c.getSystemService(DevicePolicyManager.class); }
    static boolean is(Context c) { return dpm(c).isDeviceOwnerApp(c.getPackageName()); }

    /** Every rule is set again at each start; one that a stick does not know must not stop the others. Returns what failed. */
    static String lock(Context c, String... alsoAllowed) {
        if (!is(c)) return "not the owner";
        DevicePolicyManager d = dpm(c);
        ComponentName a = me(c);
        StringBuilder bad = new StringBuilder();
        String[] allowed = new String[alsoAllowed.length + 1];
        allowed[0] = c.getPackageName();
        System.arraycopy(alsoAllowed, 0, allowed, 1, alsoAllowed.length);
        step(bad, "allowed apps", () -> d.setLockTaskPackages(a, allowed));
        step(bad, "no system buttons", () -> d.setLockTaskFeatures(a, DevicePolicyManager.LOCK_TASK_FEATURE_NONE));
        step(bad, "home", () -> {
            IntentFilter home = new IntentFilter(Intent.ACTION_MAIN);
            home.addCategory(Intent.CATEGORY_HOME);
            home.addCategory(Intent.CATEGORY_DEFAULT);
            d.addPersistentPreferredActivity(a, home, new ComponentName(c, ScreenActivity.class));
        });
        step(bad, "stay on", () -> d.setGlobalSetting(a, Settings.Global.STAY_ON_WHILE_PLUGGED_IN, String.valueOf(BatteryManager.BATTERY_PLUGGED_AC | BatteryManager.BATTERY_PLUGGED_USB | BatteryManager.BATTERY_PLUGGED_WIRELESS)));
        step(bad, "updates at night", () -> d.setSystemUpdatePolicy(a, SystemUpdatePolicy.createWindowedInstallPolicy(120, 300)));
        step(bad, "no safe mode", () -> d.addUserRestriction(a, UserManager.DISALLOW_SAFE_BOOT));
        step(bad, "no second user", () -> d.addUserRestriction(a, UserManager.DISALLOW_ADD_USER));
        // Without this a crash of ours opens Android's own "app stopped" box over the lock.
        step(bad, "no error boxes", () -> d.addUserRestriction(a, UserManager.DISALLOW_SYSTEM_ERROR_DIALOGS));
        // The rule "home" above is NOT enough on Google TV: its own home app has a higher rank, and Android then never looks at our
        // rule. Seen in the simulator: our app died once and Google's home was back. So every other home app is hidden.
        step(bad, "hide the other home", () -> hideOtherHomes(c));
        // The microphone button opened the Assistant over our locked screen (real Onn, report of 2026-12-28 19:23).
        step(bad, "hide the assistant", () -> { if (there(c, ASSISTANT)) hide(c, Set.of(ASSISTANT)); });
        // On purpose NOT here in the test version: blocking the reset or the computer (adb).
        return bad.length() == 0 ? "ok" : bad.toString();
    }

    /** The other home apps, without Android's own emergency home (it has a rank below zero and must stay). */
    @SuppressWarnings("deprecation")
    static Set<String> otherHomes(Context c) {
        Set<String> all = new TreeSet<>();
        Intent home = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME);
        for (ResolveInfo r : c.getPackageManager().queryIntentActivities(home, PackageManager.MATCH_ALL)) {
            if (r.priority >= 0 && !r.activityInfo.packageName.equals(c.getPackageName())) all.add(r.activityInfo.packageName);
        }
        // Never the stick's own Settings: staff need it to give the stick a new Wi-Fi password.
        for (String s : new String[] {Settings.ACTION_SETTINGS, Settings.ACTION_WIFI_SETTINGS, Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS})
            for (ResolveInfo r : c.getPackageManager().queryIntentActivities(new Intent(s), PackageManager.MATCH_ALL)) all.remove(r.activityInfo.packageName);
        return all;
    }

    private static final String ASSISTANT = "com.google.android.katniss";
    private static boolean there(Context c, String p) {
        try { return c.getPackageManager().getApplicationInfo(p, 0).enabled; } catch (PackageManager.NameNotFoundException e) { return false; }
    }
    private static void hideOtherHomes(Context c) {
        Set<String> others = otherHomes(c);
        if (!others.isEmpty()) hide(c, others);
    }
    private static void hide(Context c, Set<String> others) {
        Store s = new Store(c);
        Set<String> hidden = new TreeSet<>(s.hidden());
        hidden.addAll(others);
        s.hidden(hidden); // written down BEFORE hiding, so that release always knows what to bring back
        for (String p : others) dpm(c).setApplicationHidden(me(c), p, true);
    }

    /**
     * Leave the kiosk for a while. The stick's own home stays hidden, and we stay the home: on the real Onn, Google's home without an
     * account sends everybody into "Set up Google TV" again and again, and the Wi-Fi was off afterwards (2026-12-28).
     * Nobody may lock any more, so Android ends the lock of every window of ours. lock() allows it again.
     */
    static void pause(Context c) {
        if (is(c)) step(new StringBuilder(), "allowed apps", () -> dpm(c).setLockTaskPackages(me(c), new String[0]));
    }

    /** Wi-Fi off and no working internet = a stick nobody can reach. Only the owner may switch it on; true when it was needed. */
    @SuppressWarnings("deprecation")
    static boolean wifiOn(Context c) {
        try {
            if (!is(c)) return false;
            ConnectivityManager m = c.getSystemService(ConnectivityManager.class);
            NetworkCapabilities n = m.getNetworkCapabilities(m.getActiveNetwork());
            if (n != null && n.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)) return false; // really online, for example by cable
            WifiManager w = c.getApplicationContext().getSystemService(WifiManager.class);
            if (w == null || w.isWifiEnabled() || w.getWifiState() == WifiManager.WIFI_STATE_ENABLING) return false;
            Diary.add(c, "the Wi-Fi was off, switching it on: " + w.setWifiEnabled(true));
            return true;
        } catch (RuntimeException e) { Diary.add(c, "the Wi-Fi could not be switched on: " + e); return false; }
    }

    /** Bring the hidden home apps back. Returns the ones that are still hidden; the store keeps exactly those. */
    @SuppressWarnings("deprecation")
    private static Set<String> showHomes(Context c, StringBuilder ignored) {
        DevicePolicyManager d = dpm(c);
        ComponentName a = me(c);
        Set<String> hidden = new TreeSet<>(new Store(c).hidden());
        for (String p : new TreeSet<>(hidden)) step(ignored, "show " + p, () -> { if (gone(c, p) || d.setApplicationHidden(a, p, false) || !d.isApplicationHidden(a, p)) hidden.remove(p); });
        new Store(c).hidden(hidden);
        return hidden;
    }

    /** Give the stick back: undo every rule first, the ownership last. Returns what is still hidden when it could not. */
    @SuppressWarnings("deprecation")
    static String release(Context c) {
        if (!is(c)) return "";
        DevicePolicyManager d = dpm(c);
        ComponentName a = me(c);
        StringBuilder ignored = new StringBuilder();
        Set<String> hidden = showHomes(c, ignored);
        if (!hidden.isEmpty()) return String.join(", ", hidden); // never give up the ownership while a home app is still hidden: only the owner can bring it back
        step(ignored, "home", () -> d.clearPackagePersistentPreferredActivities(a, c.getPackageName()));
        step(ignored, "stay on", () -> d.setGlobalSetting(a, Settings.Global.STAY_ON_WHILE_PLUGGED_IN, "0"));
        step(ignored, "updates", () -> d.setSystemUpdatePolicy(a, null));
        step(ignored, "safe mode", () -> d.clearUserRestriction(a, UserManager.DISALLOW_SAFE_BOOT));
        step(ignored, "second user", () -> d.clearUserRestriction(a, UserManager.DISALLOW_ADD_USER));
        step(ignored, "error boxes", () -> d.clearUserRestriction(a, UserManager.DISALLOW_SYSTEM_ERROR_DIALOGS));
        step(ignored, "allowed apps", () -> d.setLockTaskPackages(a, new String[0]));
        new Store(c).open(false);
        d.clearDeviceOwnerApp(c.getPackageName());
        return "";
    }

    /** No longer on the stick at all, for example replaced by a system update: Android calls such an app "hidden" for ever. */
    private static boolean gone(Context c, String p) {
        try { c.getPackageManager().getApplicationInfo(p, PackageManager.MATCH_UNINSTALLED_PACKAGES); return false; } catch (PackageManager.NameNotFoundException e) { return true; }
    }

    private static void step(StringBuilder bad, String name, Runnable r) {
        try { r.run(); } catch (RuntimeException e) { bad.append(name).append(" (").append(e.getClass().getSimpleName()).append(") "); }
    }
}
