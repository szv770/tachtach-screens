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
