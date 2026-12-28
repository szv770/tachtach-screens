package org.tachtach.tv;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.SystemClock;

/** After power-up, ten minutes in the settings (BACK), or an update of this app. A forged BACK from another app only opens the screen. A locked stick opens us as Home by itself; this is the second way in. */
public final class PowerOn extends BroadcastReceiver {
    static final String BACK = "org.tachtach.tv.BACK";

    @Override public void onReceive(Context c, Intent i) {
        String a = String.valueOf(i.getAction());
        if (a.equals(Intent.ACTION_BOOT_COMPLETED)) { new Store(c).add("starts"); Diary.add(c, "power on, " + SystemClock.elapsedRealtime() / 1000 + " s after the start"); }
        else if (a.equals(Intent.ACTION_MY_PACKAGE_REPLACED)) Diary.add(c, "the app was updated");
        else if (!a.equals(BACK)) return;
        if (!Owner.is(c)) return;
        Owner.wifiOn(c);
        ScreenActivity.open(c);
    }
}
