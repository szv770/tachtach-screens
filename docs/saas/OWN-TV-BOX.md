# Our own TV box instead of a Google TV stick (research 2026-12-28)

**Dropped by the owner 2026-12-28 (no Pi, a cheap stick is the point): see `TV-STICK.md`. Kept for the prices and the Wi-Fi setup notes.**

Owner's idea: a cheap computer that only ever shows TachTach. Plug in, scan a QR code, choose the Wi-Fi, done.
**Nothing here was run on a real board.** Prices are US, before tax, seen 2026-12-28.

## What was proposed
**Raspberry Pi 5 with 2 GB, TV output at 1080p.** Not a Pi Zero. The Onn stick stays the budget fallback. Order in quantity only after the tests below.

| Device | Complete | Verdict |
|---|---|---|
| Onn 4K 2026, 2 GB | $49.98 | Fallback: Google's home screen has to be switched off on each stick and can return |
| **Pi 5, 2 GB + Micro Center kit** | **$127.98** (77.99 + 49.99) | **Test this** |
| Pi 5, 4 GB + kit | $159.98 | If 2 GB runs out of memory |
| Mini PC N150, 8 GB | $219, plus ~$57 to switch the TV on/off | Only for schools with video all day |
| MeLE N100 PC stick | $247.49 | Poor value, still needs its own plug |
| Pi Zero 2 W | $17.25 bare board, sold out at PiShop | **No**: 512 MB in total; our page's browser alone used 321-548 MB at 1080p here. 2.4 GHz Wi-Fi only |

Links: microcenter.com/product/683269 (board), /683905 (kit), walmart.com/ip/18355665352 (Onn).

## What the school sees
1. Plug into the TV and the wall. Our logo, then a QR code.
2. The phone scans it and joins the box's own temporary Wi-Fi (new random password each time, shown only on the TV).
3. The setup page opens (iPhone: normally by itself; Google and Samsung: tap a notification). The TV also shows the page address as a second QR.
4. Choose the school Wi-Fi, type the password. The TV, not the phone, says "Connected" or "Wrong password, scan again" (one radio cannot do both networks at once).
5. The screen appears. The box is given to its school in our dashboard before it ships; names stay off until that school's admin taps Approve.
- Spare box: shows a 6-character code to type in the admin, as already planned.
- Not supported: Wi-Fi with a login page (use a cable or have IT allow the box) and certificate-based Wi-Fi.

## Build on
Raspberry Pi's `rpi-image-gen` web-kiosk example + Screenly's open-source `wifi-connect` (Apache-2.0, about two months old). Traps: the example waits for internet time before it starts the browser, and it uses iwd while the setup page needs NetworkManager. Read-only system, small writable part, watchdog, clock battery. Updates: Raspberry Pi Connect, $0.50 per device a month; it goes back only when a new version fails to BOOT, so we need our own "screen is healthy" check. Reuse from `deploy/`: `kiosk-launch.sh`, the watchdog, `wait-for-time-sync.sh`, the diagnose script.

## What it costs beyond the price
About 30 minutes of work per box (estimate), about one spare per ten, and we become the hardware support. Selling: the box needs a "Contains TX FCC ID: 2ABCB-RPI5" label and whoever sells the finished product is responsible for it; ask a compliance lab before selling in quantity (not legal advice).

## Tests that decide it
1. 7 days at 1080p with today's full TachTach: every slide, photos, the big takeovers and one full day of the real JEMStream. Pass: at least 50 fps (`?perf=1`), no freeze, no crash, memory level after the first hour. Switch the 4-hourly restart off for this test, or it hides the Pi 5 graphics problem seen at 4K (GOTCHAS).
2. Side by side with the Onn on the public live link with `?perf=1`.
3. Someone non-technical sets it up with an iPhone, a Pixel and a Samsung, with one wrong password first, in under 10 minutes.
4. Once our image exists: pull the plug 50 times, and start once with no internet. The saved screen returns every time.
5. Only then try `total_mem=1024` to see whether the $45 board (1 GB) would do.

## Unknown
JEMStream all day (the Pi 5 has no H.264 hardware decoder), real start-up time, whether the graphics problem is gone at 1080p, how many schools use login-page Wi-Fi.
