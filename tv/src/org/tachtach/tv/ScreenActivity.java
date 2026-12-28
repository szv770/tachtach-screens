package org.tachtach.tv;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.ActivityManager;
import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.StateListDrawable;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import android.text.Editable;
import android.text.InputType;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.GridLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.util.Calendar;

/** The whole app: one page, full screen. It puts itself back after anything that goes wrong, and a hidden staff menu opens with the remote. */
public final class ScreenActivity extends Activity {
    private static final long PING_EVERY = 20_000, NO_ANSWER = 120_000, STILL_LOADING = 360_000, HOUR = 3_600_000, AWAY = 10 * 60_000, PANEL_IDLE = 90_000, TYPING_IDLE = 5 * 60_000;
    static String pageState = "off";
    /** The one that works. Android can make two: one as "home" and one that was opened by name (seen in the simulator: two pages at once). The older one is put to rest. */
    private static ScreenActivity now;
    private static long leftAt = -60_000;

    private final Handler clock = new Handler(Looper.getMainLooper());
    private final Rules.Knock knock = new Rules.Knock();
    private Store store;
    private FrameLayout root;
    private WebView web;
    private TextView message;
    private View panel;
    private int failures;
    private boolean failed, refused, onScreen;
    private long loadedAt, answeredAt, emptySince, tickedAt;

    // ── ways in from the other files ────────────────────────────────────────
    /** On a locked stick we are the home, so ask for "home": opening us by name would make a second one. */
    static void open(Context c) {
        Intent i = Owner.is(c) && !new Store(c).hidden().isEmpty() ? new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME) : new Intent(c, ScreenActivity.class);
        c.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    }
    static void reload() { if (now != null) { now.closePanel(); now.failures = 0; now.show(); } }
    static boolean locked(Context c) { return c.getSystemService(ActivityManager.class).getLockTaskModeState() == ActivityManager.LOCK_TASK_MODE_LOCKED; }
    static void unlockNow() { if (now != null && locked(now)) now.stopLockTask(); }
    static String httpHost(Context c) { return (c.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0 ? "10.0.2.2" : null; }

    // ── life ────────────────────────────────────────────────────────────────
    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        store = new Store(this);
        Diary.catchCrashes(this);
        Diary.add(this, "screen opened, " + SystemClock.elapsedRealtime() / 1000 + " s after the start of the stick");
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        setShowWhenLocked(true);
        setTurnScreenOn(true);
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        message = text("", 24);
        message.setGravity(Gravity.CENTER);
        message.setBackgroundColor(Color.BLACK);
        message.setPadding(px(60), px(40), px(60), px(40));
        root.addView(message, fill());
        setContentView(root);
        getSystemService(ConnectivityManager.class).registerDefaultNetworkCallback(network, clock);
        takeOver();
    }

    private void takeOver() {
        if (now == this) return;
        if (now != null) now.rest();
        now = this;
        show();
        clock.postDelayed(this::tick, PING_EVERY);
    }
    private void rest() {
        clock.removeCallbacksAndMessages(null);
        closePanel();
        dropWeb();
        finishAndRemoveTask(); // Android may refuse this while the lock is on; then it stays, empty, and works again if it ever comes to the front
    }

    @Override protected void onResume() {
        super.onResume();
        if (SystemClock.elapsedRealtime() - leftAt < 5000) { finishAndRemoveTask(); return; } // "Leave the kiosk" was chosen a moment ago
        takeOver();
        if (!onScreen) Diary.add(this, "in front");
        onScreen = true;
        answeredAt = tickedAt = SystemClock.elapsedRealtime(); // whatever was before does not count against the page
        emptySince = 0;
        clock.removeCallbacks(comeBack);
        getSystemService(AlarmManager.class).cancel(comeBackAlarm());
        lockNow();
        hideBars();
    }

    @Override protected void onStop() { onScreen = false; Diary.add(this, "not in front any more"); super.onStop(); }

    private void lockNow() {
        if (!Owner.is(this)) return;
        String result = Owner.lock(this);
        if (!result.equals("ok")) store.note("lock: " + result);
        if (!locked(this)) try { startLockTask(); } catch (RuntimeException e) { Diary.add(this, "not locked: " + e); }
    }

    @Override public void onWindowFocusChanged(boolean has) { super.onWindowFocusChanged(has); if (has) hideBars(); }

    @Override protected void onDestroy() {
        clock.removeCallbacksAndMessages(null);
        try { getSystemService(ConnectivityManager.class).unregisterNetworkCallback(network); } catch (RuntimeException ignored) { /* was never on */ }
        dropWeb();
        if (now == this) now = null;
        super.onDestroy();
    }

    @SuppressWarnings("deprecation")
    private void hideBars() {
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController c = getWindow().getInsetsController();
            if (c != null) { c.hide(WindowInsets.Type.systemBars()); c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE); }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION);
        }
    }

    // ── the page ────────────────────────────────────────────────────────────
    private final Runnable showAgain = this::show;

    /** Always a new WebView: that is also what frees the memory of the old one. */
    @SuppressLint("SetJavaScriptEnabled")
    private void show() {
        clock.removeCallbacks(showAgain);
        dropWeb();
        String url = store.address();
        failed = refused = false;
        emptySince = 0;
        loadedAt = answeredAt = SystemClock.elapsedRealtime();
        if (url == null) { state("no-address"); say("TachTach Screen\n\nNot set up yet. Run the stick kit on the computer."); return; }
        state("loading");
        if (failures == 0) say("Opening the screen…");
        try {
            web = new WebView(this);
        } catch (RuntimeException e) { // the stick is updating its web engine right now
            fail("The stick is updating itself.", 0);
            return;
        }
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setUseWideViewPort(true);
        s.setTextZoom(100); // the stick's own "large text" must not break the design
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setGeolocationEnabled(false);
        web.setBackgroundColor(Color.BLACK);
        web.setVerticalScrollBarEnabled(false);
        web.setHorizontalScrollBarEnabled(false);
        web.setFocusable(false);
        web.setWebViewClient(new Page(url));
        web.setWebChromeClient(new WebChromeClient() { // the page's own errors, at most 20 for one load
            private int n;
            // Without these four Android would draw its own box over the screen, and that box takes the remote.
            @Override public boolean onJsAlert(WebView v, String u, String m, JsResult r) { r.cancel(); return true; }
            @Override public boolean onJsConfirm(WebView v, String u, String m, JsResult r) { r.cancel(); return true; }
            @Override public boolean onJsPrompt(WebView v, String u, String m, String d, JsPromptResult r) { r.cancel(); return true; }
            @Override public boolean onJsBeforeUnload(WebView v, String u, String m, JsResult r) { r.confirm(); return true; }
            @Override public boolean onConsoleMessage(ConsoleMessage m) {
                if (m.messageLevel() == ConsoleMessage.MessageLevel.ERROR && n++ < 20) { String t = m.message(); Diary.add(ScreenActivity.this, "error in the page: " + (t.length() > 200 ? t.substring(0, 200) : t)); }
                return true;
            }
        });
        root.addView(web, 0, fill());
        web.loadUrl(store.perf() ? Rules.withPerf(url) : url);
    }

    private void dropWeb() {
        if (web == null) return;
        final WebView old = web;
        web = null;
        root.removeView(old);
        clock.post(old::destroy); // later: we may be inside one of its own calls right now
    }

    private void fail(String why, int httpStatus) {
        if (failed) return;
        failed = true;
        refused = httpStatus >= 400 && httpStatus < 500;
        failures++;
        int wait = Rules.retryAfter(failures, httpStatus);
        state("failed");
        store.note(why);
        dropWeb();
        say(why + "\n\nIt tries again by itself.");
        clock.postDelayed(showAgain, wait * 1000L);
    }

    private void restartPage(String why) {
        store.add("restarts");
        store.note("page restarted, " + why);
        show();
    }

    private final class Page extends WebViewClient {
        private final String home;
        Page(String home) { this.home = home; }
        private boolean old(WebView v) { return v != web; }

        @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            return r.isForMainFrame() && !Rules.sameSite(home, r.getUrl().toString()); // true = do not go there
        }
        @Override public void onPageFinished(WebView v, String url) {
            if (old(v) || failed) return;
            failures = 0;
            state("shown");
                        message.setVisibility(View.GONE);
        }
        @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
            if (!old(v) && r.isForMainFrame()) fail("No connection to the screen's website.\nCheck the internet.", 0);
        }
        @Override public void onReceivedHttpError(WebView v, WebResourceRequest r, WebResourceResponse e) {
            if (old(v) || !r.isForMainFrame()) return;
            int n = e.getStatusCode();
            fail(n < 500 ? "The website answers, but not with the screen (" + n + ").\nThe live link is off, or its word was changed." : "The website has a problem right now (" + n + ").", n);
        }
        @SuppressLint("WebViewClientOnReceivedSslError")
        @Override public void onReceivedSslError(WebView v, SslErrorHandler h, SslError e) {
            h.cancel(); // never go on without a proper lock on the line
            if (!old(v) && Rules.sameSite(home, String.valueOf(e.getUrl()))) fail("The connection is not safe, so it was stopped.\nOften the stick's clock is not right yet.", 0);
        }
        @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            if (old(v)) return true;
            web = null;
            root.removeView(v);
            v.destroy();
            store.add("restarts");
            fail(d.didCrash() ? "The page crashed." : "The stick ran out of memory.", 0);
            return true;
        }
    }

    /** Every 20 seconds: is the page still answering, is it empty, is it time for the nightly fresh start? */
    private void tick() {
        clock.postDelayed(this::tick, PING_EVERY);
        long t = SystemClock.elapsedRealtime();
        long before = tickedAt;
        tickedAt = t;
        final WebView asked = web;
        if (asked == null || failed || !onScreen) return;
        if (t - before >= 3 * PING_EVERY) { answeredAt = t; emptySince = 0; } // we slept, not the page
        // A slow stick may need minutes for the very first load: be patient until the page has been shown once.
        final long patience = pageState.equals("shown") ? NO_ANSWER : STILL_LOADING;
        if (Rules.stuck(t, answeredAt, before, PING_EVERY, onScreen, patience)) { restartPage("the page stopped answering"); return; }
        asked.evaluateJavascript("document.body?document.body.querySelectorAll('*').length:0", n -> {
            if (asked != web) return;
            answeredAt = SystemClock.elapsedRealtime();
            boolean empty = "0".equals(n) || "1".equals(n);
            if (!empty) emptySince = 0;
            else if (emptySince == 0) emptySince = answeredAt;
            else if (answeredAt - emptySince > patience) restartPage("the page stayed empty");
        });
        // A live link's pass lasts 7 days and is renewed by opening the link again.
        boolean night = Calendar.getInstance().get(Calendar.HOUR_OF_DAY) == 3;
        // Never throw away a page that still shows something while there is no internet to open a new one.
        if (((night && t - loadedAt > 20 * HOUR) || t - loadedAt > 72 * HOUR) && online()) show();
    }

    private boolean online() {
        ConnectivityManager m = getSystemService(ConnectivityManager.class);
        NetworkCapabilities n = m.getNetworkCapabilities(m.getActiveNetwork());
        return n != null && n.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
    }

    private final ConnectivityManager.NetworkCallback network = new ConnectivityManager.NetworkCallback() {
        @Override public void onLost(Network n) { if (now == ScreenActivity.this) Diary.add(ScreenActivity.this, "the network is gone"); }
        @Override public void onAvailable(Network n) { if (now == ScreenActivity.this) Diary.add(ScreenActivity.this, "the network is there"); if (now == ScreenActivity.this && failed && !refused) { clock.removeCallbacks(showAgain); clock.postDelayed(showAgain, 1500); } }
    };

    /** Counts drawn frames for the computer's test, in the page itself. First call with seconds starts, a call with 0 reads. */
    static String speed(int seconds) {
        if (seconds <= 0) return speedResult;
        if (now == null || now.web == null || !pageState.equals("shown")) return "NO-PAGE";
        final WebView asked = now.web;
        speedResult = "MEASURING";
        asked.evaluateJavascript("(function(){var s=window.__ttSpeed={n:0,slow:0,worst:0,a:performance.now(),b:[]},l=0;function f(t){if(window.__ttSpeed!==s)return;if(l){var d=t-l;s.n++;if(d>34)s.slow++;if(d>s.worst)s.worst=d;var i=Math.floor((t-s.a)/5000);s.b[i]=(s.b[i]||0)+1}l=t;requestAnimationFrame(f)}requestAnimationFrame(f)})()", null);
        now.clock.postDelayed(() -> asked.evaluateJavascript("(function(){var s=window.__ttSpeed;if(!s)return 'GONE';window.__ttSpeed=null;var t=(performance.now()-s.a)/1000,b=[];for(var i=0;i<Math.floor(t/5);i++)b.push(Math.round((s.b[i]||0)/5));return 'fps='+Math.round(s.n/t)+' slow='+s.slow+' worst='+Math.round(s.worst)+'ms seconds='+Math.round(t)+' per5s='+b.join('/')})()",
            r -> { speedResult = String.valueOf(r).replace("\"", ""); if (now != null) Diary.add(now, "speed: " + speedResult); }), Math.min(seconds, 120) * 1000L);
        return speedResult;
    }
    private static String speedResult = "NONE";

    private void state(String s) { if (!s.equals(pageState) && failures == 0) Diary.add(this, "page: " + s); pageState = s; }
    private void say(String t) { message.setText(t); message.setVisibility(View.VISIBLE); }

    // ── the remote ──────────────────────────────────────────────────────────
    @Override public boolean dispatchKeyEvent(KeyEvent e) {
        int k = e.getKeyCode();
        if (k == KeyEvent.KEYCODE_VOLUME_UP || k == KeyEvent.KEYCODE_VOLUME_DOWN || k == KeyEvent.KEYCODE_VOLUME_MUTE) return super.dispatchKeyEvent(e);
        if (panel != null) {
            touchPanel();
            if (k == KeyEvent.KEYCODE_BACK) { if (e.getAction() == KeyEvent.ACTION_UP) closePanel(); return true; }
            return super.dispatchKeyEvent(e);
        }
        if (e.getAction() == KeyEvent.ACTION_DOWN && e.getRepeatCount() == 0) {
            char c = k == KeyEvent.KEYCODE_DPAD_LEFT ? 'L' : k == KeyEvent.KEYCODE_DPAD_RIGHT ? 'R' : k == KeyEvent.KEYCODE_DPAD_CENTER || k == KeyEvent.KEYCODE_ENTER ? 'O' : 'x';
            if (knock.key(c, SystemClock.elapsedRealtime())) openStaff();
        }
        return true; // nothing else on the remote does anything
    }

    // ── staff menu ──────────────────────────────────────────────────────────
    private final Runnable idle = this::closePanel;
    private long idleAfter = PANEL_IDLE;
    private void touchPanel() { clock.removeCallbacks(idle); clock.postDelayed(idle, idleAfter); }

    private void openPanel(View v) {
        closePanel();
        ScrollView s = new ScrollView(this);
        s.setBackgroundColor(Color.rgb(16, 24, 34));
        s.setFillViewport(true);
        s.addView(v);
        panel = s;
        root.addView(panel, fill());
        touchPanel();
    }
    private void closePanel() {
        clock.removeCallbacks(idle);
        idleAfter = PANEL_IDLE;
        if (panel == null) return;
        root.removeView(panel);
        panel = null;
    }

    private void openStaff() {
        if (store.hasPin()) pinPad("");
        else if (Owner.is(this)) openPanel(column(text("This stick is locked, but it has no staff code. Use the kit on the computer.", 20)));
        else menu();
    }

    private void pinPad(String note) {
        long wait = store.waitLeft();
        if (wait > 0) { openPanel(column(text("Too many wrong codes. Try again in " + (wait / 60_000 + 1) + " min.", 24))); return; }
        StringBuilder typed = new StringBuilder();
        TextView dots = text("–  –  –  –  –  –", 32);
        GridLayout pad = new GridLayout(this);
        pad.setColumnCount(3);
        Button first = null;
        for (String d : new String[] {"1", "2", "3", "4", "5", "6", "7", "8", "9", "Clear", "0", "Close"}) {
            Button b = button(d, null);
            b.setMinWidth(px(110));
            b.setOnClickListener(v -> {
                if (d.equals("Close")) { closePanel(); return; }
                if (d.equals("Clear")) typed.setLength(0); else typed.append(d);
                StringBuilder show = new StringBuilder();
                for (int i = 0; i < 6; i++) show.append(i > 0 ? "  " : "").append(i < typed.length() ? "●" : "–");
                dots.setText(show);
                if (typed.length() == 6) checkPin(typed.toString());
            });
            GridLayout.LayoutParams place = new GridLayout.LayoutParams();
            place.setMargins(px(3), px(3), px(3), px(3));
            pad.addView(b, place);
            if (first == null) first = b;
        }
        LinearLayout box = column(text("Staff code", 26), dots, text(note, 18));
        box.addView(pad, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        openPanel(box);
        first.requestFocus();
    }
    private void checkPin(String typed) {
        if (store.pinIs(typed)) { store.wrong(0, 0); menu(); return; }
        int wrong = store.wrong() + 1;
        long wait = Rules.pinWait(wrong);
        store.wrong(wrong, wait);
        pinPad("That code is not right.");
    }

    private void menu() {
        Button first = button("Load the screen again", v -> { closePanel(); failures = 0; show(); });
        openPanel(column(text("TachTach Screen, staff menu", 26), text(facts(), 15), first,
            button(store.perf() ? "Speed meter: on (turn off)" : "Speed meter: off (turn on)", v -> { store.perf(!store.perf()); closePanel(); show(); }),
            button("Wi-Fi", v -> leaveFor(Settings.ACTION_WIFI_SETTINGS)),
            button("All settings of the stick", v -> leaveFor(Settings.ACTION_SETTINGS)),
            button("Change the address", v -> askAddress("")),
            button("Leave the kiosk for now", v -> askPause()),
            button("Take the lock off for good", v -> askRelease())));
        first.requestFocus();
    }

    /** The settings open without the lock; the Home button, or ten minutes, bring the screen and the lock back. */
    private void leaveFor(String action) {
        closePanel();
        if (locked(this)) stopLockTask();
        clock.postDelayed(comeBack, AWAY);
        // The same once more through Android, in case it stops our app while the settings are in front.
        getSystemService(AlarmManager.class).setWindow(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + AWAY, 10 * 60_000, comeBackAlarm());
        clock.postDelayed(() -> {
            try { startActivity(new Intent(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (RuntimeException e) { store.note("settings did not open"); lockNow(); }
        }, 400);
    }
    private final Runnable comeBack = () -> open(this);
    private PendingIntent comeBackAlarm() {
        return PendingIntent.getBroadcast(this, 1, new Intent(PowerOn.BACK).setClass(this, PowerOn.class), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private void askAddress(String note) {
        EditText e = new EditText(this);
        e.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        e.setSingleLine(true);
        e.setHint("https://…/live/…");
        e.setTextSize(20);
        e.addTextChangedListener(new TextWatcher() { // the on-screen keyboard keeps the remote's keys for itself, so typing is seen here
            @Override public void beforeTextChanged(CharSequence s, int a, int b, int n) { }
            @Override public void onTextChanged(CharSequence s, int a, int b, int n) { }
            @Override public void afterTextChanged(Editable s) { touchPanel(); }
        });
        openPanel(column(text("Address of the screen", 26), text(note, 18), e, button("Save", v -> {
            String url = Rules.address(e.getText().toString(), httpHost(this));
            if (url == null) { askAddress("That is not a web address that starts with https://"); return; }
            store.address(url);
            reload();
        }), button("Cancel", v -> closePanel())));
        idleAfter = TYPING_IDLE;
        touchPanel();
        e.requestFocus();
    }

    private void askPause() {
        if (!Owner.is(this)) { closePanel(); goHome(this); return; }
        Button no = button("No, go back", v -> menu());
        openPanel(column(text("Leave the kiosk for now?", 26), text("The stick then works like a normal one, for everyone with the remote. It locks itself again when it restarts, or when somebody opens TachTach.", 20), no,
            button("Yes, leave", v -> {
                closePanel();
                leftAt = SystemClock.elapsedRealtime();
                String left = Owner.pause(this);
                if (left.isEmpty()) {
                    final Context c = getApplicationContext();
                    new Handler(Looper.getMainLooper()).postDelayed(() -> { if (now != null) now.finishAndRemoveTask(); goHome(c); }, 1500); // the home app needs a moment to be back
                } else {
                    leftAt = -60_000; lockNow(); openPanel(column(text("The stick's own home did not come back: " + left, 20))); }
            })));
        no.requestFocus();
    }
    private static void goHome(Context c) {
        try { c.startActivity(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (RuntimeException e) { new Store(c).note("the stick's home did not open"); }
    }

    private void askRelease() {
        Button no = button("No, go back", v -> menu());
        openPanel(column(text("Take the lock off for good?", 26), text("Everyone with the remote can then use the stick as before. Locking it again needs a computer.", 20), no,
            button("Yes, take it off", v -> {
                unlockNow();
                String left = Owner.release(this);
                if (!Owner.is(this)) { menu(); return; }
                lockNow();
                openPanel(column(text("The lock could not be taken off. Still hidden: " + left + "\nUse the kit on the computer.", 20)));
            })));
        no.requestFocus();
    }

    private String facts() {
        ActivityManager.MemoryInfo m = new ActivityManager.MemoryInfo();
        getSystemService(ActivityManager.class).getMemoryInfo(m);
        PackageInfo engine = WebView.getCurrentWebViewPackage();
        return Build.MANUFACTURER + " " + Build.MODEL + "   Android " + Build.VERSION.RELEASE + "   memory " + m.totalMem / 1_048_576 + " MB (free " + m.availMem / 1_048_576 + ")"
            + "\nWeb engine " + (engine == null ? "?" : engine.versionName) + "   picture " + getResources().getDisplayMetrics().widthPixels + " x " + getResources().getDisplayMetrics().heightPixels
            + "\nLock: " + (locked(this) ? "ON" : Owner.is(this) ? "ready, not on" : "off (not prepared)") + "   starts " + store.count("starts") + "   page restarts " + store.count("restarts") + "   last problem: " + store.note().replace('\n', ' ');
    }

    // ── small pieces ────────────────────────────────────────────────────────
    private int px(int dp) { return Math.round(dp * getResources().getDisplayMetrics().density); }
    private static FrameLayout.LayoutParams fill() { return new FrameLayout.LayoutParams(-1, -1); }
    private TextView text(String t, int size) {
        TextView v = new TextView(this);
        v.setText(t);
        v.setTextSize(size);
        v.setTextColor(Color.rgb(243, 235, 219));
        v.setTypeface(Typeface.create("sans-serif", Typeface.NORMAL));
        v.setPadding(0, px(4), 0, px(4));
        return v;
    }
    private Button button(String t, View.OnClickListener l) {
        Button b = new Button(this);
        b.setText(t);
        b.setAllCaps(false);
        b.setTextSize(18);
        // The chosen button must be clear from across a room.
        GradientDrawable on = new GradientDrawable(), off = new GradientDrawable();
        on.setColor(Color.rgb(243, 235, 219)); on.setCornerRadius(px(6));
        off.setColor(Color.rgb(38, 52, 70)); off.setCornerRadius(px(6));
        StateListDrawable look = new StateListDrawable();
        look.addState(new int[] {android.R.attr.state_focused}, on);
        look.addState(new int[] {}, off);
        b.setBackground(look);
        b.setTextColor(new ColorStateList(new int[][] {{android.R.attr.state_focused}, {}}, new int[] {Color.rgb(16, 24, 34), Color.rgb(243, 235, 219)}));
        b.setOnClickListener(l);
        return b;
    }
    private LinearLayout column(View... all) {
        LinearLayout c = new LinearLayout(this);
        c.setOrientation(LinearLayout.VERTICAL);
        c.setGravity(Gravity.CENTER);
        c.setPadding(px(48), px(20), px(48), px(20));
        for (View v : all) {
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(px(560), ViewGroup.LayoutParams.WRAP_CONTENT);
            p.setMargins(0, px(3), 0, px(3));
            c.addView(v, p);
        }
        return c;
    }
}
