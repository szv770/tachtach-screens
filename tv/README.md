# TV stick player (TEST version)

A small Android app that shows one web page and, once a computer has made it the stick's **device owner**, locks the stick to it. Why a stick and why this way: `docs/saas/TV-STICK.md`. For the owner: `kit/READ-ME-FIRST.txt`. First seen on a real stick 2026-12-28 (page shown, not locked yet).

| Path | What |
|---|---|
| `src/org/tachtach/tv/Rules.java` | Decisions without Android (address, same site, retry, staff code, remote sequence); tests `test/RulesTest.java` |
| `ScreenActivity.java` | The page, putting itself back after errors, the staff menu |
| `Owner.java` | The lock: every rule set at each start, and undone by `release` |
| `FromComputer.java` | Orders over adb (`setup`, `status`, `log`, `speed`, `release`), closed to apps by the `DUMP` permission |
| `PowerOn.java`, `Store.java`, `Diary.java` | Start after power-up; the few saved values; what happened |
| `kit/` | Windows script for one stick. The zip for the owner = this folder + the APK |

Build: `ANDROID_HOME=… TT_TV_KEYSTORE=… TT_TV_KEYPASS=… tv/build.sh` (also `debug`, `test`). Google's SDK tools and a JDK only: no Gradle, no libraries. The key never goes into the repository.

## Rules
- https only (the debug build also allows the simulator's `10.0.2.2`). The page may not leave its own site; an unsafe certificate is always refused. No bridge from the page into Android (`addJavascriptInterface`).
- **A test build must always be unlockable**: `testOnly="true"` lets a computer take the lock off even when the app is broken (`dpm remove-active-admin`; the kit uses it only when the app is **not** the owner, because on a locked stick it would leave Google's home hidden). So this version does not block the reset or adb. The real player will, and needs its own package name (`org.tachtach.tv`), its own key with two backups, and its own review.
- **Google's home app has to be hidden.** It has a higher rank than ours, and Android then ignores the owner's "always this home app" rule: seen in the simulator, one crash of ours and Google's home was back. The names are written down before hiding, and `release` keeps the ownership until every one is back, because only the owner can bring them back (adb cannot).
- **"Leave the kiosk" never shows Google's home.** Without an account that home sends everybody into "Set up Google TV" again and again (real Onn, 2026-12-28). So it stays hidden, we stay the home, and `openHome()` is a small list: back and lock, Wi-Fi, settings, the apps. The open state is kept with the boot count, so a restart always locks.
- **Wi-Fi off = nobody can reach the stick.** The app switches it on again (`Owner.wifiOn`, only the device owner may) when there is no working internet: at power on, when it comes to the front and every 20 seconds. While the page is not on the screen, OK alone opens the code box.
- A 4xx answer is retried only every 5 minutes: the live link locks out whoever guesses fast.
- The page is opened fresh every night around 3 (frees memory, renews the live link's 7-day pass).

## The zip for the owner
`tv/build.sh`, then `tv/make-kit.sh /new/folder`: `kit/` + the APK + Google's adb (`platform-tools/`) + scrcpy 5.2 for Windows (`scrcpy/`, Genymobile, Apache 2.0, unchanged with its licence). Both downloads are checked against fingerprints from the makers' own pages. Never commit them. Get scrcpy only from `github.com/Genymobile/scrcpy`: there are fake sites. The kit fetches adb itself only when the folder is missing: the owner's computer could not reach `dl.google.com` (2026-12-28).

## Tried in the Google TV simulator (2026-12-28), never on a real stick
Android 14, through the real kit script (PowerShell 7 on Linux; **not** run in Windows PowerShell 5.1): lock, refused Home / Settings / other apps, back after a crash, a force-stop, an update and a power cut, staff code and menu with the remote's keys, Wi-Fi settings and back to the lock, 404 message, unlock by computer and by remote with Google's home back, remove. Android 16: put on and lock only.
**App 0.4 / kit 8 (2026-12-29), same simulator:** kit choice 1 with only Enter = the QR code page's address, update over a locked 0.3, start screen with our logo, new menu item, Assistant hidden by the update and back after `release`. **Not shown there: the page itself.** The web engine (113 and 143) crashes in this software-only simulator, on 143 also for a bare test app with one word. So these wait for a real stick: the page, leaving the site, the watchdog, the nightly restart, speed, and the real remote (microphone, Netflix button, Back + Down). A warm restart also looped in that simulator, after our app had been removed too; a cold start worked.

## Seen on the first real stick (owner's Onn, 2026-12-28)
- **The page shows inside the app** (`page=shown`). The page watchdog restarted it once for nothing: Android froze the app behind the Settings (fixed: `Rules.stuck`).
- One account, but **two Android users**: Google TV 14 makes a user for each extra profile, and Android refuses a device owner then. The kit shows the kind and removes it only after `REMOVE` is typed.
- Google's **setup app** (`com.google.android.tungsten.setupwraith`) is a home app on Onn sticks, so the lock hides it, and Android then forgets a Wi-Fi that was joined during the first setup (reported by others for Onn boxes, not tried by us). The kit refuses the lock until the Wi-Fi was forgotten and joined again in the settings.

## One window only
Android can hold two of our screens at once: one as "home" (type home) and one that was opened by name. Found 2026-12-28 in the simulator: two web pages ran together, and the second one put the lock back after it was left. So the newest one takes over and the older one is put to rest without a page (Android may keep its empty window while the lock is on), and on a locked stick we open ourselves through "home".

## The computer side
- **Window (6)**: scrcpy with the kit's own adb (`ADB`), no sound, 1280 px, 30 pictures a second. Tried with the Linux build of the same version against Android 14 while locked: it connects and gets the picture. `--legacy-paste` types the clipboard as keys.
- **Simple remote (7)**: `input text`, sent as base64 so no character becomes a command.
- **Test (8) and report (9)**: one text file in `logs/`, also copied. Everything goes through `Protect-Text`; outputs that list names (accounts, users, Wi-Fi) are never written down, only counted. A new adb call that can show a name must be added to that list in `Invoke-Adb`.
- **Diary** (`Diary.java`, order `log`): Android's own log is gone after a restart, so the app keeps its last 20-40 KB itself: starts, page shown / failed, network, lock, crashes with where, errors of the page. Through `Rules.clean`: no address, no mail.
- **Speed** (order `speed`): counts drawn frames in the page for up to 2 minutes. It cannot see frames the TV drops after that; the picture on the TV is the judge.
- The kit uses the computer's own adb from version 30 on, else the one in its folder, and stops that one when it ends: a running adb.exe keeps Windows from deleting the folder. A stick that shows up both on the cable and over the Wi-Fi counts once, the cable wins.

## Not in it
Pairing and a screen token (NO-SERVER-PLAN step 5), offline copy (7), self-update, video sign-in, night and Shabbos rules. It shows the public live view, so what the live view hides is missing here too.
