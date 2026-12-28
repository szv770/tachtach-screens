# TachTach as a service on Cloudflare: the plan (2026-12-20)

**2026-12-28: how it is hosted changed. Read `NO-SERVER-PLAN.md` first: the whole app inside a Worker + Durable Object, no container ("A" below, which a local test showed to be far smaller than "months"). The owner decisions, TV and boot-to-TachTach parts below still apply.**

Status: **plan; the first piece (today's app in a container with permanent storage) is built, not deployed: `CLOUD-DEPLOY.md`.** Owner 2026-12-28: cloud first with the Pi as its screen, then the Onn stick. Replaces the hosting choice in `CLOUD-PLAN.md` (Vercel + Supabase, Pi as the
player). Everything else there (org isolation layers, support visits, platform dashboard, migration care, risks) still
applies unless this file says otherwise. `FIT-RULES.md` and `NEXT-STEPS.md` stay the rules and the prep backlog.

## Owner decisions (2026-12-20)

| # | Decision |
|---|---|
| C1 | Host on **Cloudflare**: domain, database (D1), files (R2), live push, scheduled jobs. |
| C2 | **Never depend on one device.** Unplugging, breaking or losing any TV device must not take the admin down or lose data. The admin website and all data live in the cloud. |
| C3 | Screens = **any device with a browser**: Google TV / Onn stick, Fire TV Stick, a smart TV's own browser, and existing Raspberry Pis. |
| C4 | Student names (roster, birthdays, chazan) live in the cloud, **encrypted per school** (replaces CLOUD-PLAN D4's "Mode L" default; no local names box needed). |
| C5 | Share with other schools / orgs; setup must be easy (wizard + pair a TV with a code). |

## The shape

```
 phones / computers (admin)            TVs (players: stick, smart TV, Pi)
          |                                      |
          v                                      v
 ┌────────────── Cloudflare ─────────────────────────────────────┐
 │  <school>.tachtach.app  →  Worker (front door, sign-in,       │
 │                             routing, device API, caching)     │
 │        │                                                     │
 │        ├── App server: TODAY's Node app, org-aware          │
 │        │   (Cloudflare Container, restarts by itself)        │
 │        ├── D1  (database: one row-set per school)           │
 │        ├── R2  (photos, PDFs, fonts, uploads per school)     │
 │        ├── Durable Object per school (live push to TVs +    │
 │        │   admins; replaces today's SSE /stream)             │
 │        └── Cron Triggers (zmanim, Chabad.org, HebCal, RSS,   │
 │            weather: fetched once per city/feed, shared)      │
 └──────────────────────────────────────────────────────────────┘
```

- **Nothing important lives on a TV.** A player keeps only a cache (the app, the last content, the photos) so it keeps
  showing the last good screen with no internet and after a cold boot. A dead device is swapped: plug in, type the code.
- **The admin never goes down with a TV.** It is a website in the cloud; any phone reaches it any time.

## Why "today's app first, in a container" (recommended path)

Two ways onto Cloudflare:

| | A. Rewrite for Workers now | B. Today's app in a Cloudflare Container, storage on D1/R2, then move parts to Workers |
|---|---|---|
| Time to a 2nd school | months (≈1,400 tests of behaviour to re-create) | weeks (the storage switch is already designed: `STORAGE-INTERFACE.md`) |
| Risk | re-introduces fixed bugs | low: same code, same tests |
| Running cost | lowest | low (Workers Paid $5/mo + small container usage) |
| Single device? | no | no: the container is managed by Cloudflare and restarts itself; data is in D1/R2, not in the container |
| Later | done | move the busiest parts (device API, state reads) into Workers one at a time |

**Recommendation: B.** It is the fastest way to "best and not tied to one device", keeps everything that works today,
and still ends fully on Cloudflare. Things that do not fit Workers stay in the container: image resizing (`sharp`),
the headless browser for PDF slides / Chabad.org pages behind a challenge / long Google Photos albums.

## The player (TV)

- **One web player**: today's `/screen` SPA, loaded from `https://<school>.tachtach.app/play`, plus a Service Worker
  that caches the app, the last state and the media, so it starts offline and survives reboots.
- **Pairing**: the player shows a 6-digit code; an admin types it in Screens > Add a TV; the device gets its own
  revocable token (never a person's login). Matches `SCREENS-GROUPS.md` G2-G5 (one device-token door).
- **Devices**:
  - Google TV / Onn / Fire TV: a tiny Android app we build (full-screen WebView, starts on boot, keeps the screen on,
    reloads if it hangs) or, to start, an off-the-shelf kiosk browser (Fully Kiosk) pointed at the pairing URL.
  - Smart TV browser: open the URL; quality varies by TV (some sleep or block full screen).
  - Raspberry Pi: Chromium kiosk pointed at the same URL (the Pi stops being a server).
- **Speed**: a $25 stick is far weaker than a Pi 5, but the look is **NOT simplified** (owner 2026-12-20: keep it
  exactly as it is). Instead the heavy layers become videos made in the cloud (see "Same look on a stick" below);
  only if a device still cannot keep up does it draw at 1080p (same design, fewer pixels). Test on real sticks first.
- **Health**: the player reports "alive / painting" every minute (today's `/api/screen/alive` idea); the dashboard
  shows every TV; an alert goes out when one is silent for 15 minutes.

## Boots straight into TachTach (owner top requirement, 2026-12-21)

**C10: whenever a TV device powers on, it shows ONLY the TachTach screen, never the Google TV / Fire TV home
screen, and Home / Back on a remote never leave it for good.** This is the first thing every player must pass.

**Corrected 2026-12-28, see `TV-STICK.md`:** layer 3 (Device Owner) is the main method and layer 2 the last resort; that system updates "cannot" bring the old home back is still to be tested on an Onn; "Basic TV" may not be offered on sticks.

What it takes on the Onn (Google TV), in three layers:

| Layer | What | Who / when |
|---|---|---|
| 1. The app is the home screen | An Android app that declares itself a **home app** (launcher) and also starts itself on boot. Today, to test: **Fully Kiosk Browser** (needs its paid PLUS licence for kiosk mode, roughly $8 one-time per device; check the price) with "Start on boot" + "Kiosk mode" + "Keep screen on". Product: our own **TachTach Player** app (CF6, moved up next to CF3): home app + start on boot, full-screen page with no browser bar, keeps the screen on, restarts itself if it crashes, shows the 6-digit pairing code on first start, works offline. | Fully Kiosk now (CF0); our app at CF3/CF6 |
| 2. Switch off Google TV's own home | Google TV has no menu to pick another home app, so a one-time setup step over **ADB** (Developer options > network debugging, from a computer on the same Wi-Fi) disables the stock home (`pm disable-user --user 0 com.google.android.apps.tv.launcherx`, and `com.google.android.tungsten.setupwraith`, which otherwise turns it back on). After that, boot and the Home button both land in TachTach. Same step also: screensaver off, sleep never, HDMI-CEC "turn TV on" on. We ship this as one script (`deploy/onn/setup-onn`), ~15 min per stick. | Owner, once per stick |
| 3. Full lock (try in CF0) | Android "dedicated device" mode: factory-reset stick, set up as **Basic TV** (no Google account), make our app the device owner over ADB, then Android's lock-task mode means no button can leave the app and system updates cannot bring the old home back. Not every Google TV build allows it, so it is a test item, not a promise. | Test in CF0; becomes the default setup if it works |

Honest limits: the Onn's own power-on logo always shows for a few seconds (cannot be removed). Without layer 3, a
Google TV system update can occasionally switch the stock home back on; the player still starts on boot, so the TV
ends up on TachTach anyway, and the dashboard flags "showed the Google TV home" so the stick can be re-run through the
setup script. Fire TV is harder to lock this way (Amazon blocks some of it), so **Onn / Google TV is the recommended
stick**; the Pi already boots straight into its kiosk.

Pass test (CF0 and every player release): pull the power, plug it back in, and the TV goes to the TachTach screen
with no remote touched; press Home, Back and the Google button: still TachTach.

## Data on Cloudflare

- **D1**: `orgs`, `users`, `memberships`, `devices`, `audit_log`, and the school's documents (today's JSON files:
  settings, slides, schedule, announcements, …) as rows `(org_id, doc, json, version, updated_at)`: the store adapter
  in `STORAGE-INTERFACE.md` maps 1:1 onto this. Shared caches (zmanim per location, Chabad.org pages per date) keyed by
  what they depend on, never by school.
- **R2**: `orgs/<org_id>/uploads/…`, `fonts/…`, `photos/…`; served through the Worker with checks (fixes red-team F5:
  uploads are no longer downloadable by guessing a filename).
- **Names** (roster, birthdays, chazan): encrypted per school with a key held as a Cloudflare secret, decrypted only
  in the app server; never in logs, never to an AI key (today's rules stay).
- **Backups**: D1 time travel (point-in-time restore) + a nightly export of each school to R2; `export-org` /
  `import-org` (NEXT-STEPS N17) so any school can leave with its data.

## Setup for a new school (target: 10 minutes)

1. Owner sends an invite (no public sign-up at first).
2. Wizard: name + logo → zip code (zmanim, weather, time zone) → paste the schedule (today's paste format) → pick a
   look → invite staff (Simple view by default).
3. Plug in a stick, open the app, type the code shown on the TV into Add a TV. Done.

## Phases

| Phase | What | Done when |
|---|---|---|
| CF0 | Test zone on the owner's existing domain (already on Cloudflare, e.g. `screens.szvtech.org`; `tachtach.szvtech.org` stays on the Pi tunnel untouched); buy 2 test sticks (Onn 4K, Fire TV Stick 4K); measure today's screen on them (`?perf=1` meter); set one Onn up with Fully Kiosk + the ADB home switch-off and try device-owner lock | A list of which layers stutter on a stick; the C10 power-cut test passed |
| CF1 | Finish "org-aware" prep (NEXT-STEPS N2, N4, N5, N7, N10-N13) on the Pi, no behaviour change | Tests green; MLMI unchanged |
| CF2 | Store adapter for D1 + R2; the app runs in a Cloudflare Container against them; two test schools | Cross-school isolation tests green; admin works with no Pi at all |
| CF3 | Player: `/play`, pairing, device tokens, Service Worker offline cache, Durable Object push, cloud-made video layers | Stick unplugged / offline 2 h / cold boot offline all pass |
| CF4 | Move MLMI: copy data up, pair the existing Pi as a player, keep the old Pi app as a rollback for 2 weeks | MLMI on Cloudflare 2 weeks |
| CF5 | Dashboard, alerts, backups, support visits, onboarding wizard | A second school set up from the wizard |
| CF6 | TachTach Player Android app for Google TV / Onn (sideload first, store later); built alongside CF3 because boot-to-TachTach (C10) is the top requirement | Power-cut test: back on TachTach with no remote; Home / Back / Google button never leave it; recovers from hangs on its own |
| CF7 | Move hot paths into Workers (device API, state reads) as cost/speed needs | Optional |

## Owner answers (2026-12-20, second round)

| # | Answer | What it means |
|---|---|---|
| C6 | **Domain later; test first.** | CF0-CF3 run on Cloudflare's free test address (`*.workers.dev`) and a test-only zone; buy the real domain before the first outside school (CF5). Nothing may hard-code the domain (FIT-RULES: no hard-coded site values). |
| C7 | **Charge, with cheaper deals for some.** | A plan per school with a price set per school by the owner (discount = a lower price on that school, no coupon system). Billing (e.g. Stripe) is a later phase; until then the owner invoices by hand and the dashboard shows each school's plan and paid-until date. |
| C8 | **Names are optional.** Most will accept encrypted cloud storage; a school that does not simply does not enter names (birthdays / roster / chazan slides stay off). | No local "names box" is built. Onboarding says plainly what is stored and how. |
| C9 | **Support access: yes, for now** (open any school's admin, every visit logged where the school can see it). Later maybe only with a code the school gives. | Build CLOUD-PLAN D8 support visits; design it so a per-school "needs our code" switch can be added without a rewrite. |

## Why a $25 stick needs care (and what we do about it)

A stick plays Netflix easily because video is decoded by a **dedicated video chip**: the main processor barely works.
Our screen is not a video. It is a **live web page** the stick's browser draws itself every frame: Hebrew and English
text laid out and fitted, a ticking clock, slide transitions, photos scaled, letters typed out. That work runs on the
stick's main processor and graphics, which are roughly 3x slower than a Pi 5's, with half the memory or less.
It will very likely run fine at **1080p with calm motion**; the heavy parts are 4K, many moving layers at once, and big
photos scaled on the device.

What we do (owner 2026-12-20: same look as today, nothing simpler):

## Same look on a stick: the TV runs the page, the cloud only sends changes

This is exactly how the **live view link** (the "second screen" link, `/live`) already works: the screen is a web page
running **on the TV**; the cloud only answers "here is the current content" and sends a small nudge when something
changes. Nothing runs in the cloud per TV between changes, so it costs almost nothing per screen. (Only the rejected
"stream the screen as live video" idea below would need the cloud running all the time.)

To keep today's full look smooth on a weak stick, the work is split by weight:

| Layer | Examples | Where it is made | How often |
|---|---|---|---|
| **Live and light** | clock, text, zmanim, schedule, messages, letters typing, slide changes, most takeovers | drawn on the TV, as today | every second |
| **Heavy motion** | the rich takeover art (menorah, chassidic rays, confetti, particle/3D-looking art), Countdown hero backgrounds and stage scenes, big animated backgrounds | **recorded in the cloud into a short seamless video loop** (headless browser renders the exact same animation, saved as MP4/WebM in R2) | only when that item changes (a new takeover, a new countdown look) |
| **Text on top of a video** | the countdown numbers, names, times over the art | drawn live on the TV over the video | every second |

- A video loop is played by the stick's **video chip**, so the heavy art costs the stick almost nothing and looks
  identical to today.
- The cloud makes a video **once per change** (seconds of work), never per TV and never continuously.
- Each item is marked **live** or **video** by a rule table (which styles/layers are heavy), checked on the real sticks
  in CF0; the Pi and strong TVs can keep drawing everything live.
- Photos are sized in the cloud for the TV's resolution; fonts are trimmed; schedules and zmanim arrive computed.
- Offline: the videos are cached on the TV with everything else.

Last resort only if a TV still cannot keep up: draw at 1080p (same design, fewer pixels).

## Optional on-site box (later, if a school asks)

A Raspberry Pi kit as a premium "on-site box" (about $200 more than a stick): a stronger player, and the place for
anything that must stay in the building. Same player software; sticks remain the default because they are cheaper.

## Not chosen: streaming the whole screen as live video

The cloud would draw the screen and stream it to the TV like Netflix. It runs on any TV, but it needs a browser running
24/7 per screen in the cloud (real money per screen per month), and the TV goes blank whenever the internet drops (no
offline copy). Not needed: the page runs on the TV and only the heavy art becomes video (above).
