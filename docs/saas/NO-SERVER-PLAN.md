# TachTach on Cloudflare without a server: the detailed plan (2026-12-28)

Status: **plan + local proof. Nothing built into the app, nothing deployed, nothing on `main` or the Pi.**
Replaces the "container first" recommendation in `CLOUDFLARE-PLAN.md`: the real app was run inside Cloudflare's own engine on this machine and it works with small swap-in files, so the months-long rewrite that plan feared is not needed. The container version (`CLOUD-DEPLOY.md`) stays as plan B.

Owner's rules for this: no $8 a month, no real extra cost per school, no lag, the Pi only shows the screen, nothing may break what runs today.

## 1. The shape

```
 phones (admin)                       TVs (Pi now, Onn stick later)
      |                                    |  keeps its own copy: works with no internet
      v                                    v
 Worker "front door"  ── pages, scripts, fonts: static files (free, never wake the school)
      |                ── pictures / videos: straight from R2 after a pass check
      v
 One Durable Object per school = today's app + its database
      sleeps when nobody needs it · wakes in a fraction of a second · one alarm clock · live line to every TV
```

- **One Worker, and inside it one Durable Object per school** with its own database, key and web address (changed 2026-12-28, see `OWNER-DASHBOARD.md` 6: a new school is then one tap, and the dashboard needs no Cloudflare key). Schools may share memory and time on a machine, so nothing about a school may live in shared code memory.
- **One codebase.** The Pi and Windows keep running exactly today's code; the cloud build swaps a few files (section 3). The same tests run for both.

## 2. Proof so far

"Local" = Cloudflare's real engine (workerd) on this machine with made-up data. **Nothing has run on the real Cloudflare network.**

| Checked | Result |
|---|---|
| Whole app starts | 25-65 ms per wake after the first; first ever ~0.3 s |
| Sleeps with a TV connected | **Yes**, as long as the app holds no timer. One leftover 60 s timer = never sleeps |
| TV line survives the nap | Yes, and a push after the nap arrives |
| Data after a nap | Kept; first answer after a nap 44-86 ms |
| Several naps | 24 naps over 8 schools: memory flat (85, 88, 88 MB) **only** if the old copy is closed on wake; without that 85, 109, 133 MB (limit 128) |
| Six schools in one process | 0 messages crossed, 0 logins accepted at the wrong school, each on its own time zone |
| Time zone | 5 zones including clock changes, ~105,000 lines each, 0 differences from real Node |
| Save | 11-24 ms, written before the phone hears "saved" |
| Password check | ~0.4 s (rules out the free plan: 10 ms of work per request) |
| Outside feeds, AI tool call | Work with the swap-in files |
| Video | 60 MB in and a jump to the middle work, streamed, not held in memory |
| Document size | 7 MB saves, 9 MB refused (hard limit 8 MB) |

**Not tested yet:** the real network (speed from Florida, sleeping and the bill there), picture upload through the app, PDF, phone notifications arriving, live view, the start-up job in its cloud form, many days in a row.

## 3. Every problem found, and what we do

Proof: **T** tested locally · **D** from Cloudflare's documentation · **O** open, has to be tested in the step named in section 7.

### Staying asleep (this is what keeps it cheap)
| # | Problem | Fix | Proof |
|---|---|---|---|
| 1 | ~20 repeating timers start with the app, more after its start-up job; any one keeps it awake all day | Cloud build starts no timers. One list of jobs with "next due" times in the database, and one alarm set to the earliest. Each job becomes `runDue(now)`; the Pi keeps its timers calling the same functions | T (step 2) |
| 2 | TV asks for everything every 5 s, "alive" every 20 s, Kiddush Levana every 20 s | TV listens on the line; full check only on reconnect and every 5 minutes; ping/pong answered without waking; "alive" goes with the 5-minute check | T (line, ping) / O |
| 3 | Admin pages poll every 5-30 s | Same line for the admin (only a "something changed" nudge); polls stay as a slow fallback and stop when the tab is hidden (already do) | O |
| 4 | Today's live updates (SSE) hold a request open = awake the whole time, including the small preview in the admin and the live view | All of them move to the sleeping kind of WebSocket, behind the same `broadcast*` functions, viewer limits kept | T (line) / O (preview, live view) |
| 5 | Countdown alerts tick from the server every 10 s | Server sends start and end only; the TV counts by itself from the end time, by the school's clock (a stick's own can be wrong) | T (step 3) |
| 6 | The start-up job runs migrations and fetches every website at every start; in the cloud every wake is a start | Split: migrations once per app version; fetches only when due | T (steps 1 and 2) |

### Waking up clean
| # | Problem | Fix | Proof |
|---|---|---|---|
| 7 | About 40 pieces of the code's memory survive a nap although the school's object is new, so the second start fails ("address in use") | The app is bundled as a function; each wake makes its own fresh copy | T |
| 8 | Old copies pile up (~3 MB per wake) until the 128 MB limit | On wake, close and forget this school's previous copy | T |
| 9 | **AI connector: "preview, then yes" fails after a nap**, because the signing key is made up at each start | Keep that key in the school's database (secret class) | T (step 1) |
| 10 | claude.ai sign-in codes and request limiters live only in memory | Codes: small table with expiry. Limiters: the expensive ones (login, imports, uploads) also at the front door, which does not sleep. Login lockouts are already saved | T (codes) / O (limiters) |
| 11 | "Kiosk last seen", screen state, silent-TV alert are memory only | Save last-seen (at most every 5 min); the silent-TV alert becomes a due job | O |

### Time and dates
| # | Problem | Fix | Proof |
|---|---|---|---|
| 12 | Cloud clock is UTC: "today", zmanim, schedule and Shabbos would be hours off | Each school's copy gets a clock in its own time zone, from its settings; also as the default zone for date formatting | T (clock and formatting) |
| 13 | A TV set to the wrong zone would show wrong times | TV page uses the school's zone, not the device's | O |
| 14 | An alarm can come late, or twice | Every job checks "is it due, did I already do it" and can safely run twice; one failing job never blocks the others | T (step 2) |

### Outside websites
| # | Problem | Fix | Proof |
|---|---|---|---|
| 15 | Feeds arrive still compressed; the safe-link checker does not run at all | Swap-in versions, same safety rules on every redirect | T |
| 16 | Chabad.org's normal pages answer "Just a moment" to machines (Hayom Yom); its feeds work | The data pack (prepared ahead, months at a time) is the main source; live pages are a bonus. If a day is missing the slide is skipped, never wrong | T (feeds), pack exists |
| 17 | Every school fetching the same page | One shared fetch per date / per place, stored once. Never keyed by school, never holds school data | O |
| 18 | Max 6 outside connections at a time, 30 s of work per request | Fetch jobs in small groups | D |

### Pictures, videos, PDF
| # | Problem | Fix | Proof |
|---|---|---|---|
| 19 | The picture tool (`sharp`) cannot run there | The phone shrinks the picture before sending (also faster on school Wi-Fi) and works out the background colour. Server still checks the real file type and size | O |
| 20 | A 50 MB upload held in 128 MB of memory | Videos go straight to R2 as a stream, never through the app's memory | T (stream) |
| 21 | Pictures from the AI connector and Google Photos have no phone to shrink them | Cloudflare Images: 5,000 a month free, stops rather than charges | D / O |
| 22 | PDF slides need a program that is not there | The admin's own browser turns the pages into pictures | O |
| 23 | Chazan calendar PDF | Print page (exists already); real PDF through Cloudflare's browser, 10 hours a month included | D / O |
| 24 | Very long Google Photos albums need a browser | Same included browser time, or the first part only with a clear note | O |
| 25 | Uploaded files open for anyone who has the address (today too) | In the cloud: school-only pass for TVs and signed-in people; live view only what it may show | O |

### Saving
| # | Problem | Fix | Proof |
|---|---|---|---|
| 26 | A document over 8 MB cannot be saved | Warn at 5 MB on the Health page, split the lists that grow (history, undo, averages), clear message instead of a lost save | T (limit) / O |
| 27 | Two people saving the same thing | Same per-file lock as today; one school = one object, so there is never a second writer | T (same code) |
| 28 | Somebody deletes a lot by mistake | Cloudflare can rewind a school to any moment in the last 30 days, plus a nightly copy to R2, plus today's Undo | D / O (practise a restore before go-live) |

### Updates
| # | Problem | Fix | Proof |
|---|---|---|---|
| 29 | An update breaks things for a moment, or a TV still runs the old page | Our school first, others later; old and new must understand each other for one version; one command goes back | D / O |
| 30 | An open admin page asks for a script the update removed (blank page) | On such an error the page reloads itself once | O |
| 31 | Buttons that only make sense on a Pi (update the box, restart, vitals, local https) | Hidden in the cloud; "restart the TV" becomes a message to that TV | O |

## 4. Security (checked at every step, not at the end)

1. **The big one:** today "the request comes from this machine" means "this is the TV". On Cloudflare *every* request looks like that. The cloud build must switch that rule **off completely** and a test must prove it: no local trust, whatever the headers say.
2. **TVs get a pass, never a login.** New TV shows a code, an admin types it in, that TV gets its own random pass (stored hashed, can be cancelled from the phone, sees only what the screen needs). Codes: short life, few tries.
3. Names (roster, birthdays, chazan), the login file, the JEM link and all keys are encrypted with that school's own random key before they are saved. Those keys are wrapped by one master key, kept in a tiny separate Worker the app code cannot reach, **and in the owner's password manager**: lose both and the data is unreadable. The app gets a short allow-list of settings, never all of them.
4. The JEM link goes only to a paired TV; never to the live view, the AI, History or logs.
5. Front door: hides that private addresses exist (404), limits logins and uploads before the school wakes (also protects the bill), sets the visitor address itself and ignores what visitors claim.
6. Every school has its own database and key, the school comes from the web address only, and an automatic test proves that school A's login, TV pass and file addresses fail at school B, also with both awake. Cookies are locked to one address (`__Host-`) and requests from another address are refused.
7. No school data, names or keys in Cloudflare logs.

## 5. TVs: no lag, no black screen

- The TV keeps the page, the pictures and the last content on itself. **Internet down = it keeps running**: clock, schedule, zmanim, slides.
- For that it must hold several days ahead (schedule, zmanim, daily content); today it gets mostly today. Target: 7 days, then a small "no connection since" note.
- Motion never depends on the cloud: slides and takeovers are drawn on the TV as today.
- The line reconnects by itself with growing pauses, then asks for the full content once.
- Pi: the freeze watcher and nightly restart stay on the Pi; the watcher must learn to look at the cloud page.
- **Trade-off:** with the internet down, nobody can change anything (today the admin still works inside the building). The TV keeps going either way.

## 6. Cost

| | |
|---|---|
| Base | $5 a month for the whole Cloudflare **account**, not per school |
| While asleep | No running-time charge, also with TVs connected |
| Included each month | 1 million school requests, 400,000 GB-s of running time (~889 hours awake), 5 GB database, 10 GB files |
| My estimate per school | 30,000-100,000 requests a month, minutes of real work a day → **at least 10 schools inside the $5**; past that about 15 cents per further million requests, so roughly 1-2 cents per school |
| Files | After 10 GB: under 2 cents per GB a month |

This replaces the earlier "30 schools, then 20 cents each" estimate: with sleeping proven locally, requests run out first, not hours. **Real numbers only after a week on real Cloudflare.**
- **Biggest surprise possible:** running time is billed in whole steps. A school that never sleeps uses about 80% of the monthly allowance alone; two of them cost $12.50 extra.
- Guards: warning emails at $6 and $10, **not** a hard stop (a hard stop would switch the TVs' updates off). A test fails if the app starts any timer in the cloud build. The Health page shows "awake today: x minutes".
- Free plan: not possible, a password check alone is 40 times over its limit.

## 7. Build order (each step has to pass before the next)

| Step | What | Passes when |
|---|---|---|
| 1 | Cloud build of the app: swap-in files, own copy per school, database behind `storage.js`, local trust off | Full existing test suite still green on the Pi version; new tests in Cloudflare's engine: strangers get 404, nap test, time-zone test |
| 2 | One alarm instead of timers; start-up job split | "No timer" test; every job runs once when due, safe when run twice; a pretend week including Shabbos and a clock change |
| 3 | Live line instead of SSE and polling; TV counts countdowns itself | Change on a phone shows on the TV within 1 s; sleeps with TV, admin and live view open |
| 4 | **First time online: made-up school on the owner's Cloudflare** (needs the owner's OK and a new key) | Real speed from the school, really sleeps, bill after a few days |
| 5 | TV pairing and passes | White-hat pass: guessing codes, stolen or cancelled pass, school A against B |
| 6 | Pictures, videos, PDF, Google Photos, notifications | Upload from an iPhone and an Android; 50 MB video; big albums |
| 7 | TV's own copy | Internet pulled for a day; power cut with no internet; update while offline |
| 8 | Backup, restore practice, warnings, move tool | A school restored from yesterday, for real |
| 9 | **Our school's move** (separate OK for names) | See below |
| 10 | Onn stick, then a second school (developer dashboard V2) | Later |

**State of step 1 (2026-12-28): built and tested on one machine only, in Cloudflare's own engine (workerd). Nothing is online.** Code, commands and the list of swaps: `cloud/native/README.md`. Tests: `npm run test:cloud`.

- [x] The real app starts inside a Worker, one database per school; a fresh copy per school and per wake; own clock, time zone, folder and environment
- [x] A save is encrypted and on disk before the reply; naps, a restart of the engine and 12 saves at once lose nothing; over 8 MB is refused with a clear message, over 5 MB the Health page warns
- [x] Each school has its own key, wrapped by a master key that only the separate vault Worker has; no readable name, message or login on the disk; a document moved to another name or school does not open
- [x] Strangers and spoofed Host / forwarded / internal headers get 404 on every TV-only address; unknown web addresses get a plain 404
- [x] `__Host-` cookies, exact Origin check, login with 2-step across a nap, a real Chrome signs in and saves
- [x] AI connector works inside the school, and "preview, then yes" survives a nap
- [x] No timer left after a start; the school really falls asleep with a line open; memory flat over 130 wakes (about 32 MB)
- [x] Every readable admin address answers like the Node version with the same made-up data (61 addresses, same status: 52 answer, 9 give the same refusal; for the 49 that do not describe the machine or the clock the content is compared too)
- [x] Break-in and correctness test by two reviewers, ten findings, all fixed with tests: code inside the app could reach the Worker's keys and other schools (now three walls: `cloud/native/README.md`), and the freeze button kept a school awake for good. The attacker's own script was run again and every try failed
- [ ] **Before anything goes online:** one more independent break-in test of the fixed version (the fixes were checked by the one who wrote them)
- [ ] **Not proven:** anything on the real network (speed, real sleep, the bill, CPU time per wake), many days in a row, more than seven schools at once, real data
- [ ] **Not in it yet:** TV pairing (a TV gets 404), live updates (`/stream` tells the browser to stop), pictures / videos / PDF / fonts / Google Photos (clear "not available yet"), request limits at the front door, a way to add a school other than from code

**State of step 2 (2026-12-28): built and tested on one machine only, in Cloudflare's own engine. Nothing is online.** The table of all timed work and the rules: `cloud/native/README.md`, "The alarm".

- [x] One alarm per school, no timer left: it rings while the school sleeps, does what is due, sets the next one, and the school falls asleep again
- [x] Every timed job of the Pi has a decision: alarm, worked out when read, not needed, or a later step
- [x] A job is done only when something really arrived; failures wait longer each time (5 minutes up to 1 or 6 hours) and never block the others; asked twice it runs once; a crash half way loses nothing
- [x] Nine pretend days with Shabbos and a clock change, forward and back, in New York, Jerusalem and Sydney: every job at the right local time, once; five days asleep are caught up once
- [x] A dead site is cut off (30 s per job, 90 s per alarm); saving a new place, unit, feed or sheet link moves the alarm; two schools do not touch each other
- [x] claude.ai sign-in codes survive a nap, work once, and are kept only as a hash
- [x] An independent check of step 2 found 6 things, all fixed with a test: a half-failed refresh counted as done; a hostile package could take the key of another school in the same process (now it can not, tested; what it could still do is in the README, Rules); four small ones about waiting times and feeds
- [ ] **Worked out, not measured:** about 42 wakes and 10 to 15 awake minutes a day per school for the alarm alone; one TV that is always on adds about 288 short wakes (step 3), together about an hour awake a day. At that rate the included running time is enough for more than 20 schools. The pretend days run in the planner, not in the engine; nothing has run for days on end
- [ ] **Not proven:** the real websites from inside a Worker (every test uses a made-up internet; Chabad.org may refuse machines), and Chabad.org's answer one minute after midnight
- [ ] **Left for later:** one shared fetch for all schools (problem 17), phone alerts (step 6), the Health line "awake today", request limits at the front door, Mivtzah names and Google Photos

**State of step 3 (2026-12-28): built and tested on one machine only, in Cloudflare's own engine and a real Chrome. Nothing is online.** How it works: `cloud/native/README.md`, "The live line".

- [x] One sleeping WebSocket per page instead of SSE and polling, behind the same `broadcast` functions; the Pi keeps SSE
- [x] **Measured here:** from the save to the message about 50 ms, also out of a nap; from the save to the words on the screen in a real Chrome 130 to 230 ms. The internet, and a real cold start, come on top (step 4)
- [x] The school falls asleep with a TV line, an admin page and a live view open; two real pages asked nothing at all in 14 quiet seconds; the lines survive naps, and pages come back by themselves after an engine restart
- [x] Signed out, removed, expired, live view off or another word: that line is closed before the answer; strangers, a wrong Origin and another school get none, and without a cookie of ours the school does not even wake
- [x] A live viewer never receives an admin event, a name, a command or the stream address: messages carry no content, the page asks through its own gate
- [x] Countdown and freeze: start and end only, about 50 ms after the moment, by the alarm; no timer left
- [ ] **Not proven:** anything on the real network (how long lines really stay open there, phones that change from wifi to mobile), many pages at once, days on end. The TV's line is tested with a made-up pairing and no real TV page
- [x] Two independent checkers (break-in and correctness) found 16 things. 14 are fixed, each looked at again here first. The big ones: a line that ignores a close kept the school awake and could pile up by the thousand (now limited and cut off); a change of time zone lost its History row and Undo; overlapping countdowns blanked the TV; a TV with a wrong clock counted wrongly; one failed look left a screen old for five minutes; a healthy TV was called frozen; a slow website held up a countdown. The other two are a wrong number in this plan (corrected) and the school that is switched off (below)
- [ ] **For the developer dashboard:** switching a school off today only stops new requests. The same action must also call the school's object to close every line and drop its alarm; otherwise pages that are open keep hearing "something changed" (never content), and a paired TV its commands
- [ ] **Not checked by anyone else yet:** these fixes
- [ ] **Left for later:** the TV itself (404 until pairing, step 5), with its time zone and the last "I am painting" note; a limit at the front door on how often one address may ask or open lines (needed before anything goes online: inside the school such a counter is forgotten at every nap)

**The move:** copy the data up, compare both sides item by item. One spare screen shows the cloud for a week while the hallway TV stays on the Pi. Then point the TV at the cloud on a quiet day (not Friday, not before Yom Tov). The Pi's own app stays installed and untouched for two weeks; going back = one setting on the Pi. During the week with two copies only **one** may be edited, the other says "read only", so nothing gets lost. When our web address moves to the cloud, logins, live links, notifications and AI connections keep the same address.

**Step 4, next up (2026-12-28).** The owner said yes to a test copy with a **made-up school** on their Cloudflare account. No real names or data. Done, in this order:
1. Limits at the front door (`cloud/native/src/front.mjs`): Cloudflare's rate limit binding, keyed by school + address (IPv6 per /48): all requests, opening a line, sign-in tries. The tests need a stand-in in `test/lib.mjs`.
2. One independent break-in test of everything so far, then fix.
3. Deploy: vault first with a new master key (tell the owner to keep it in their password manager), then a KV registry, then the school Worker on a workers.dev address. The other Workers on the account belong to other projects: never touch them. The account's plan could not be read with the key we have (no billing right); ask before any charge.
4. Measure: speed, whether it really sleeps, the bill after a few days.

**State of step 4 (2026-12-28): online, made-up school only.** Break-in test and two reviewers done, findings fixed. Measured from a data centre, not from Florida: /api/state 0.3-0.8 s, a post on the screen 0.27-0.40 s later, 1.1 s when the school slept; Chabad.org and the weather answer a Worker (weather only came after "Refresh", watch it). For minutes after the first deploy the new address gave a 404 of Cloudflare's own now and then. **Not known yet:** the account's plan and the bill, whether it really sleeps for days, a real stick. **Found:** a page shows the clock of the device, not of the school (a phone in another time zone sees its own hour): fix with step 5. "Linux computer" and "TV offline" in the admin are Pi wording. Request logs are off on purpose (links stand in the addresses).

**Step 5, connecting a screen (owner's words, 2026-12-28: every stick gets the same link, a welcome page with a big QR code or a code, the phone does the rest). BUILT 2026-12-29, online on the made-up school:**
- **One address for every stick**, built into the kit: nobody types a link any more. A TV that belongs to no school shows **Welcome**, a big QR code, and an 8-character code under it (no look-alike letters). The code lives 10 minutes and renews itself while the page is open.
- **The TV shows the code, the phone types it, never the other way round.** Typing with a remote is slow, and a place where a TV may guess codes would be a door into every school. The phone side is already signed in, so guesses there are few and have a name.
- **On the phone:** scan (or Admin > Screens > Add a screen, and type the code) -> sign in if needed -> "Connect this screen?" with two words that the TV shows too, so nobody connects a stranger's TV -> give it a name (Hallway, Dining room) and pick what it shows -> done; the TV switches over by itself in a second or two.
- **The school comes from the person who is signed in**, never from the TV or the code. With more than one school (the developer) the page asks which one.
- **The TV then holds its own pass** (long, random, HttpOnly; the school keeps only the hash). It is not a login: it opens the screen and nothing else. It survives a power cut. Admin > Screens lists every TV with name, online or not, last seen, Rename, Show something else, Disconnect (at once), Replace this TV.
- **Waiting costs nothing:** one small object for all waiting TVs (not a school), over a sleeping line; it knows codes and hashes, no school data. Needs: limits per address and in total, one use per code, a new right "connect screens" (admins), a History line, a break-in test (guessed code, stolen pass, two people at the same moment, a code shown to somebody as a trick, school A against B).
- **How it is built:** `/tv` and `/tv-line` answered by the front door without waking a school; `cloud/native/src/lobby.mjs` (one object, sleeping lines, no tables); `src/server/screensStore.js` + `routes/screens.js` (list, tickets, only hashes); `lineGate.js` (what a TV may read); page `cloud/native/tv-page/`; Admin > Screens. The person **taps** the TV's two words out of three pairs; a wrong tap uses the code up. Tests `cloud/native/test/screens.test.mjs`, `browser.test.mjs`, `test/screensStore.test.js`.
- **Measured online (from a data centre):** welcome with a code after 1.4 s, from the tap to the screen on the TV 3.2 s, a post on that TV 0.8 s later, back after a reload, Disconnect takes it away at once.
- **Break-in check (2026-12-29), 8 findings, all fixed:** no way in without an account and none across schools. Fixed: 30 connections from one address kept its new TVs out (now the oldest makes room; 8 lobbies, `lobbyOf`); error pages without a retry (`Refresh` on `/tv` and `/screen`, `/screen` without a pass goes to `/tv`, a TV leaves its page only when the next one answers); Disconnect with an old live cookie; the "cut" limit forgotten at a restart; a name blocked after a failed try; a lost answer to the ticket (`proof`). The fixes were tested here (189 cloud tests), not looked at by a second person.
- **Not in it yet:** "pick what it shows" per screen (all show the same), more than one school per person, the clock (the page still shows the device's time, not the school's).
- **The stick app:** starts with that address; the staff menu gets "Connect to another school" (forgets the pass) in place of typing a link.

**Steps 6, 7 and 8 (2026-12-29): BUILT and joined.** Owner: "turn off the Pi and move the screen to the stick as soon as possible."
- **Files (6):** one private bucket `tachtach-files` (binding `FILES`), keys `<school>/<area>/<name>`; the school only says yes, the front door streams. The admin's browser prepares pictures and PDF pages (nothing in the cloud can). Files are closed: signed-in people, the school's TVs, and a live-link visitor only what is really shown (`src/server/filesGate.js`: **a new document that shows an upload must be added to `viewerState`**). 5 GB per school, 50 MB per GIF or video.
- **Google Photos (6):** one alarm job per album, 60 photos at a time; Google makes the sizes. Looked at every 3 hours, "Sync now" at once. An error page never removes photos. A very long album shows only what Google's first page gives.
- **Hayom Yom:** Chabad.org turns the cloud away (seen online 2026-12-29; study, zmanim, weather and quote do come). The move brings the data pack along and the cloud takes Hayom Yom from it. **Before the move: Health > Offline data > Build on the Pi.** A school that never had a Pi has no Hayom Yom yet: open.
- **The clock (problem 13):** a page of the cloud version runs on the school's clock and zone, whatever the device says (`cloud/native/page/clock.js`).
- **Offline (7):** a connected TV keeps its own copy of program, state and pictures (`cloud/native/tv-sw/`). After a day without internet it shows the right day (`src/shared/offlineDay.js`); what it can not know it hides; when it does not know the time it says so. **A new answer the TV reads must be added to `rules.js`.** The copy is on the stick, with names, not encrypted.
- **Move (8):** `cloud/native/src/{move,moving}.mjs`, `src/server/move.js`. **A new file in `data/` must be decided in `src/shared/moveSchool.js`.**
- **Backup (8):** every night 02:00, documents only, sealed, 14 nights, in the same bucket; restore with `cloud/native/setup/school-tool.mjs` through the temporary setup door. "Download everything" for an admin.
- **Found when joining the parts:** the front door dropped the headers for zone and "you are a TV"; a wrong clock was corrected twice offline; moved files were in the bucket but in no list. All fixed, each with a test.

- **After a restore or rewind (2026-12-29):** TVs, live link and AI connections stay as today, everybody signs in again, the lists of files are made anew from the bucket, and nothing is cleaned up for 30 days. Rewind was only simulated.
- **Photos moved from the Pi** stay until their replacements are here; of a long album the ones Google's first page does not show stay too, after the others (to drop them: remove the album and add it again).
- **Finish without an answer:** the Pi stays read-only until Finish is pressed again (it can ask for 30 days) or Undo. Look at the cloud before Undo.

**Go live, in this order:** 1) made-up school online with a picture, a PDF and a real public album; 2) kit 8 on the real Onn against the made-up school, unplug the internet, then the power; 3) the owner's yes for the real school; `main` for the Pi, build the data pack there; 4) setup door on, `new-move`, Copy, compare, Finish, door deleted; 5) stick beside the Pi for some days, compare every slide and the number of album photos; 6) Pi off, kept untouched for two weeks.
**Never proven:** the real stick, Google against the cloud, rewind, a move from a real Pi over the internet, the bill. **Still missing:** phone alerts from the cloud (TV off is on Home), the all-schools dashboard, own videos (off).

## 8. What would make us stop
- Step 4 shows it does not sleep on the real network, or starts feel slow from Florida → fix, or plan B (container).
- Cloudflare changes prices or rules → the same app still runs on a Pi or Windows PC, and the data can be exported.
