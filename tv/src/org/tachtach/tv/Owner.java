package org.tachtach.tv;

import android.app.admin.DeviceAdminReceiver;
import android.app.admin.DevicePolicyManager;
import android.app.admin.SystemUpdatePolicy;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.BatteryManager;
import android.os.UserManager;
import android.provider.Settings;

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
        // On purpose NOT here in the test version: hiding Google's home app, blocking the reset or the computer (adb).
        return bad.length() == 0 ? "ok" : bad.toString();
    }

    /** Give the stick back: undo every rule first, the ownership last. */
    @SuppressWarnings("deprecation")
    static void release(Context c) {
        if (!is(c)) return;
        DevicePolicyManager d = dpm(c);
        ComponentName a = me(c);
        StringBuilder ignored = new StringBuilder();
        step(ignored, "home", () -> d.clearPackagePersistentPreferredActivities(a, c.getPackageName()));
        step(ignored, "stay on", () -> d.setGlobalSetting(a, Settings.Global.STAY_ON_WHILE_PLUGGED_IN, "0"));
        step(ignored, "updates", () -> d.setSystemUpdatePolicy(a, null));
        step(ignored, "safe mode", () -> d.clearUserRestriction(a, UserManager.DISALLOW_SAFE_BOOT));
        step(ignored, "second user", () -> d.clearUserRestriction(a, UserManager.DISALLOW_ADD_USER));
        step(ignored, "allowed apps", () -> d.setLockTaskPackages(a, new String[0]));
        d.clearDeviceOwnerApp(c.getPackageName());
    }

    private static void step(StringBuilder bad, String name, Runnable r) {
        try { r.run(); } catch (RuntimeException e) { bad.append(name).append(" (").append(e.getClass().getSimpleName()).append(") "); }
    }
}
