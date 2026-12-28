package org.tachtach.tv;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** After power-up or an update of this app. A locked stick opens us as Home by itself; this is the second way in. */
public final class PowerOn extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        String a = String.valueOf(i.getAction());
        if (a.equals(Intent.ACTION_BOOT_COMPLETED)) new Store(c).add("starts");
        else if (!a.equals(Intent.ACTION_MY_PACKAGE_REPLACED)) return;
        if (Owner.is(c)) ScreenActivity.open(c);
    }
}
