# The TV stick is the target (owner, 2026-12-28: "not have it run on a Pi, that's the whole point")

Replaces the proposal in `OWN-TV-BOX.md` and corrects layers 2-3 in `CLOUDFLARE-PLAN.md`. **Nothing here was run on a stick.** The test app exists since 2026-12-28 (`tv/`), tried in a Google TV simulator only. Prices from walmart.com, seen 2026-12-28.

## Owner's idea: our own app takes over the stick. Yes, with one addition
A launcher app alone can be pushed aside (users reported it in March 2026). Our app must also be made **Device Owner** (Android's own mode for company and kiosk devices, no hacking): it becomes Home, blocks the Home button and other apps (lock task mode), hides Google's home and set-up app, updates itself silently, and may join Wi-Fi itself.
- Best evidence: the open-source OnnShell does it on the Onn 4K Pro 2nd gen, Android 14 (github.com/wyrmbound/onnshell). No report found of a system update on an Onn afterwards, good or bad.
- Set once per stick, over ADB, with no Google account on it. **We prepare each stick before it ships** (estimate 5-10 min hands-on, 20-30 min waiting). A school cannot do it from a new box with one QR code. "Basic TV" may not be offered on sticks; then sign in with a spare account and remove it.
- After a power cut right after an app update, Google's home came back once on OnnShell: update at night and force the save to disk (`sync`).
- System updates: night window, 30-day delay, or freezes of up to 90 days with 60-day gaps. Never forever.
- Lose the app's signing key, or press the reset button = the stick must be prepared again. Two key backups; a spare stick.
- From 2027 Google wants app makers registered ($25 once, ID). ADB installs stay exempt; our self-updates may not be. Register.

## Devices
| Device | Price | Verdict |
|---|---|---|
| The Onn the owner already has | 0 | Test first; model unknown |
| Onn 4K Pro 2nd gen, 2026, 3 GB | $69.98 | Best evidence, about 50% faster than the first Pro, network socket |
| Onn 4K stick 2026, 2 GB | $49.98 | Cheapest likely fit; buy this one if it passes both tests |
| Used Asus Chromebox 3, i3, 8 GB, "UEFI unlocked" | ~$90 (eBay) | Backup if the sticks are too slow |
| Fire TV Stick HD 2026 / 4K Select / 4K 3rd gen | - | No: Vega OS cannot install our app |
| No-name Android sticks, boxes, tablets | $33-51 | **Never on a school network**: FBI warning June 2025 (ic3.gov/PSA/2025/PSA250605); hardly cheaper; many lack the lock |

## Order of work
1. **Speed test** on the owner's Onn: TV Bro + the public live link + `?perf=1`, one full round, photo. Not covered: JEMStream, and takeovers unless one is running.
2. **Lock test** with our own test app and kit (`tv/`, steps in `tv/kit/READ-ME-FIRST.txt`). Needs every account removed from the stick, not an erase. 10 power cuts, every remote button, TV off overnight.
   Learned in the simulator: Google's home app outranks ours, the "always this home" rule alone does nothing, it must be hidden.
3. The cloud TV page: pairing code, saved offline copy, "I'm alive" signal (NO-SERVER-PLAN steps 3, 5, 7).
4. Player app v1 (~1,200-1,800 lines of Kotlin, estimate): full-screen WebView, Device Owner lock, start on power-up, restart if frozen, Wi-Fi with the remote, silent updates; only our address, HTTPS only, screen token in the Android Keystore.
5. One script that prepares a stick.
6. 7 days: 20 power cuts (2 right after an app update), one real system update, all-day video, a Wi-Fi change.
7. One school, 5 units, then more.

## Lighter screen for sticks, same look (from the code)
Static gradients and big art as one picture per theme (`takeover/css.js`); letterhead typing without `clip-path`; no slide movement on photo pages; photos at 1920x1080 at most and two in memory; 4-5 loops per takeover; a style that still fails becomes a video.

## Unknown
Real speed; JEMStream all day in a WebView; WebView updates with no Google account; whether the stick can open its own temporary Wi-Fi for a phone QR (fallback: the remote, or we load the Wi-Fi before shipping); switching the TV off (a normal app cannot: black page at night or the TV's own timer).

## Real Onn, report of 2026-12-28 19:23 (kit 7, app 0.3) and what app 0.4 does about it
- Good: 59 pictures a second, locked, back by itself 46 s after a restart, page shown after 49 s.
- **"No connection" for some seconds at power-up:** there is no Wi-Fi yet and the stick's clock stands months back until it has one (the diary shows June), so no safe connection is possible. App 0.4 shows our logo and "Starting..." for the first two minutes and tries every 3 seconds.
- **The microphone button opened a window over our screen** (the Assistant): 0.4 hides that app as long as the lock is on. Not proven on the real stick yet.
- **Google's logo at power-up can not be swapped.** It lies in the part of the stick that is checked at every start; changing it means breaking that protection, and then the stick may not start at all. Only a stick made by a maker for us would have our logo.

## Checklist for the real stick with the cloud version (not done yet)
Connect to the made-up school; wait two minutes; internet off: the screen goes on; power off and on without internet: it comes up from its own copy; internet on: the small "Last updated" line goes. Then: microphone button, a picture, an album, a video.

## Casting from a phone (owner's idea, 2026-12-29)
The Onn can be cast to. Under our lock it should not work, because only our app may be in front (not tried). That is also what we want by default: **a TV that takes casts takes them from everybody on the same Wi-Fi**, a boy's phone too. Good shape for later: "Let people cast for an hour", switched on by an admin, then the lock closes again by itself; off on Shabbos and Yom Tov. First thing to try on the real stick: does Google's cast app start when it is on the list of allowed apps, and does our screen come back by itself after it.
**2026-12-29, real Onn, kit 8 (app 0.4): casting does not work** (the owner says it did before). Two suspects: the lock lets only our app in front (all versions), and 0.4 also hides the Assistant (`com.google.android.katniss`), which stays hidden after "Leave the kiosk for now". Asked the owner to cast with the kiosk left: works = the lock, does not work = most likely the Assistant. Then build "Let people cast for an hour". Rest of the kit 8 report: 9 good, 59 pictures a second, page shown 49 s after a restart; the one BAD is Android's own microphone/camera notice at the start.
**Answer of the owner (same day): with the kiosk left, casting works, so it is the lock.** Wanted, after the move (one new app version for all of it):
- Admin > Screens, per TV: "Let people cast for an hour" (also 15 min / until I stop it), "Stop casting"; closes by itself, never on Shabbos or Yom Tov, only for `screens.manage`, a line in History. The app adds Google's cast app to the allowed ones for that time (its package name still to be read on the real stick) and comes back in front afterwards.
- Volume: the remote's buttons work, and a slider + mute per TV in the admin. To find out on the stick: `isVolumeFixed`, and whether the remote drives the TV itself (infrared or HDMI-CEC); if so the admin can only set the sound of our page.
- Both need a way for the page to give the app a few fixed orders, taken only from our own address.
- The owner's remote: volume buttons "work", but no volume bar is seen (the lock hides Android's own bar, probably). The new app version draws one itself.
