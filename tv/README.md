# TV stick player (TEST version)

A small Android app that shows one web page and, once a computer has made it the stick's **device owner**, locks the stick to it. Why a stick and why this way: `docs/saas/TV-STICK.md`. For the owner: `kit/READ-ME-FIRST.txt`. **Never run on a real stick yet.**

| Path | What |
|---|---|
| `src/org/tachtach/tv/Rules.java` | Decisions without Android (address, same site, retry, staff code, remote sequence); tests `test/RulesTest.java` |
| `ScreenActivity.java` | The page, putting itself back after errors, the staff menu |
| `Owner.java` | The lock: every rule set at each start, and undone by `release` |
| `FromComputer.java` | Orders over adb (`setup`, `status`, `release`), closed to apps by the `DUMP` permission |
| `PowerOn.java`, `Store.java` | Start after power-up; the few saved values |
| `kit/` | Windows script for one stick. The zip for the owner = this folder + the APK |

Build: `ANDROID_HOME=… TT_TV_KEYSTORE=… TT_TV_KEYPASS=… tv/build.sh` (also `debug`, `test`). Google's SDK tools and a JDK only: no Gradle, no libraries. The key never goes into the repository.

## Rules
- https only (the debug build also allows the simulator's `10.0.2.2`). The page may not leave its own site; an unsafe certificate is always refused. No bridge from the page into Android (`addJavascriptInterface`).
- **A test build must always be unlockable**: `testOnly="true"` lets a computer take the lock off even when the app is broken (`dpm remove-active-admin`; the kit uses it only when the app is **not** the owner, because on a locked stick it would leave Google's home hidden). So this version does not block the reset or adb. The real player will, and needs its own package name (`org.tachtach.tv`), its own key with two backups, and its own review.
- **Google's home app has to be hidden.** It has a higher rank than ours, and Android then ignores the owner's "always this home app" rule: seen in the simulator, one crash of ours and Google's home was back. The names are written down before hiding, and `release` keeps the ownership until every one is back, because only the owner can bring them back (adb cannot).
- A 4xx answer is retried only every 5 minutes: the live link locks out whoever guesses fast.
- The page is opened fresh every night around 3 (frees memory, renews the live link's 7-day pass).

## The zip for the owner
`kit/` + the release APK as `tachtach-tv-test.apk` + `platform-tools/` with `adb.exe`, `AdbWinApi.dll`, `AdbWinUsbApi.dll`, `NOTICE.txt` from Google's Windows zip (check its SHA-1 against `repository2-3.xml`; never commit it). The kit downloads it only when the folder is missing: the owner's computer could not reach `dl.google.com` (2026-12-28).

## Tried in the Google TV simulator (2026-12-28), never on a real stick
Android 14, through the real kit script (PowerShell 7 on Linux; **not** run in Windows PowerShell 5.1): lock, refused Home / Settings / other apps, back after a crash, a force-stop, an update and a power cut, staff code and menu with the remote's keys, Wi-Fi settings and back to the lock, 404 message, unlock by computer and by remote with Google's home back, remove. Android 16: put on and lock only.
**Not shown there: the page itself.** The web engine (113 and 143) crashes in this software-only simulator, on 143 also for a bare test app with one word. So these wait for a real stick: the page, leaving the site, the watchdog, the nightly restart, speed, and the real remote (microphone, Netflix button, Back + Down). A warm restart also looped in that simulator, after our app had been removed too; a cold start worked.

## Seen on the first real stick (owner's Onn, 2026-12-28)
- **The page shows inside the app** (`page=shown`). The page watchdog restarted it once for nothing: Android froze the app behind the Settings (fixed: `Rules.stuck`).
- One account, but **two Android users**: Google TV 14 makes a user for each extra profile, and Android refuses a device owner then. The kit shows the kind and removes it only after `REMOVE` is typed.
- Google's **setup app** (`com.google.android.tungsten.setupwraith`) is a home app on Onn sticks, so the lock hides it, and Android then forgets a Wi-Fi that was joined during the first setup (reported by others for Onn boxes, not tried by us). The kit refuses the lock until the Wi-Fi was forgotten and joined again in the settings.

## One window only
Android can hold two of our screens at once: one as "home" (type home) and one that was opened by name. Found 2026-12-28 in the simulator: two web pages ran together, and the second one put the lock back after it was left. So the newest one takes over and the older one is put to rest without a page (Android may keep its empty window while the lock is on), and on a locked stick we open ourselves through "home".

## The computer side
Kit choice 6 turns the computer into the remote and types the clipboard (`input text`, sent as base64 so no character becomes a command; shell part tried on Android 14, the typing itself never seen in a real text box yet: the simulator kept crashing by itself). The kit uses the computer's own adb from version 30 on, else the one in its folder, and stops that one when it ends: a running adb.exe keeps Windows from deleting the folder. A stick that shows up both on the cable and over the Wi-Fi counts once, the cable wins.

## Not in it
Pairing and a screen token (NO-SERVER-PLAN step 5), offline copy (7), self-update, video sign-in, night and Shabbos rules. It shows the public live view, so what the live view hides is missing here too.
