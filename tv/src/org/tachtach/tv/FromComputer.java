package org.tachtach.tv;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Base64;
import java.nio.charset.StandardCharsets;

/** Orders from the computer that prepares the stick. The manifest lets only adb in. Answers go back as the broadcast's result. */
public final class FromComputer extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        Store s = new Store(c);
        String order = String.valueOf(i.getStringExtra("order"));
        switch (order) {
            case "setup": {
                // base64, so no character of an address can mean something to a shell on the way
                boolean welcome = i.getStringExtra("address") == null; // no address = the welcome link that is built in
                String url = welcome ? s.welcome() : Rules.address(text(i, "address"), ScreenActivity.httpHost(c));
                String pin = i.getStringExtra("pin");
                if (url == null) { answer(2, welcome ? "NO-WELCOME" : "BAD-ADDRESS"); return; }
                if (!Rules.goodPin(pin)) { answer(2, "BAD-PIN"); return; }
                s.address(welcome ? null : url); s.pin(pin); s.open(false);
                ScreenActivity.reload();
                answer(1, "SAVED");
                return;
            }
            case "status":
                answer(1, "owner=" + Owner.is(c) + " locked=" + ScreenActivity.locked(c) + " address=" + (s.address() != null) + " welcome=" + (s.welcome() != null) + " pin=" + s.hasPin()
                    + " starts=" + s.count("starts") + " pageRestarts=" + s.count("restarts") + " otherHomes=" + Owner.otherHomes(c).size() + " hidden=" + String.join(",", s.hidden()) + " page=" + ScreenActivity.pageState + " lastProblem=" + s.note().replace('\n', ' ').replace('"', ' '));
                return;
            case "log":
                answer(1, Base64.encodeToString(Diary.read(c).getBytes(StandardCharsets.UTF_8), Base64.NO_WRAP));
                return;
            case "speed": answer(1, ScreenActivity.speed(i.getIntExtra("seconds", 0))); return;
            case "release":
                Diary.add(c, "the computer takes the lock off");
                ScreenActivity.unlockNow();
                String left = Owner.release(c);
                answer(1, Owner.is(c) ? "STILL-OWNER " + left : "RELEASED");
                return;
            default: answer(2, "UNKNOWN-ORDER");
        }
    }
    private static String text(Intent i, String name) {
        try { return new String(Base64.decode(i.getStringExtra(name), Base64.DEFAULT), StandardCharsets.UTF_8); } catch (RuntimeException e) { return null; }
    }
    private void answer(int code, String text) { setResult(code, text, null); }
}
