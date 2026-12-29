# TachTach inside a Cloudflare Worker (no server)

Steps 1 to 8 of `docs/saas/NO-SERVER-PLAN.md`: the real app from `src/server`, one Durable Object with its own database per school.
**The tests run on this computer only and need no Cloudflare account. Online since 2026-12-28 with a made-up school: `wrangler deploy -c wrangler.jsonc` after `node build.mjs`; new schools with `setup/`.** What is and is not proven: section 7 of the plan.

```
npm ci --prefix cloud/native     # once
npm run test:cloud               # builds the pages and the Workers, then tests them in Cloudflare's own engine
```

## How a request travels

`src/front.mjs` finds the school from the web address only, hands out public program files itself, checks Origin, throws away every header that claims who the visitor is
-> `src/school.mjs` (the school's Durable Object) wakes, reads and decrypts its documents
-> `src/copy.mjs` starts a fresh copy of the app and passes the request to it.
`src/vault.mjs` is a second Worker: the only holder of the master key, with one action (give or make one school's key).

| Folder | What |
|---|---|
| `build.mjs` | Turns `src/server` into one function, `makeApp(...)`: each call is a new app with its own module memory. Stops if the app starts using a `node:` module that is not on the list, or if a swapped file was renamed |
| `app/jobs.mjs` | The Pi's start-up job in named pieces: `runLocalSetup` (once per app version), `everyWake`, and the timed work: `plan` and `runJob` |
| `app/plan.mjs` | When each piece of timed work is due and when the alarm must ring next. Pure: no clock, no files, no internet |
| `app/outsideTime.mjs` | The time limit for asking other sites during an alarm; both fetch swaps obey it |
| `app/swaps/` | What replaces a file or package that can not run there. Each says why in its first line |
| `src/lines.mjs` | The live lines of one school: who gets which event, limits, the check before every message (`test/line.test.mjs`; clients that do not play along: `test/rude.test.mjs`) |
| `src/lock.mjs` | Locks what all schools of one process share, before any app copy exists |
| `src/schoolTime.mjs` | `Date` and `Intl` in the school's own time zone |
| `test/` | Made-up schools only. `lib.mjs` starts the engine; `harness-worker.mjs` and `app-entry.mjs` are test-only doors and are never in `out/worker.js` |

In `src/server` everything cloud-only hangs on `TACHTACH_CLOUD_NATIVE=1` (`src/server/cloudNative.js`). It is never set on a Pi or on Windows.

## The alarm: one per school, no timers

`School.alarm()` (`src/school.mjs`) sets a safety alarm 10 minutes ahead, does what `app/plan.mjs` says is due, one job after the other, and then sets the alarm to the next thing on the list.

- **Done means it worked.** Each job looks at what really arrived: zmanim of today *and* tomorrow with times in them, the Hebrew date, the daily study in English and Hebrew. An error page in place of the zmanim never replaces good times. Parsha, Omer, Pirkei Avos, quote, Hayom Yom and Tanya words are not looked at: some days rightly have none, or they need a helper browser. The marks (last success, failed tries) are one sealed row in the database. A job counts as failed until it is finished, so one that takes the process down waits its turn like any other failure.
- **Failures wait** 5, 10, 20, 40 minutes and then up to the job's cap (1 hour; 6 hours for a feed that is not hourly and for the clean-up). Waits of half an hour or more join the ordinary :00 / :30 alarms. The other jobs go on. A person's "Sync" that works ends the waiting.
- **Missed days are caught up once.** A job is due when its latest planned time is newer than its last success, whatever lies between.
- **Changed place, units, feed address or sheet link: due at once.** Saving one of the documents in `PLAN_DOCS` moves the alarm to one second later, also when the alarm was at work just then (what it was fetching for the old place is still written, and replaced a moment later). A new job that depends on another document needs that name in the list.
- **Time limits:** 30 s per job, 90 s per alarm for all other sites together. What did not get its turn comes a minute later.
- **`alarm()` never throws.** The engine would ring six times in a row and then drop the alarm for good. Any visit to a school without an alarm sets one again.
- Times are the school's own clock. An hour that is skipped in spring is skipped, an hour that comes twice in autumn counts once.

**Wakes of the alarm: about 42 a day** for a normal school (every half hour from 6:00 to 23:00, every hour at night), never more than 3 in an hour in the plan, 49 on a day with two dead sites. Each is a few seconds of work plus the ten seconds the engine waits before it lets go: **roughly 10 to 15 awake minutes a day**. Open pages come on top: each looks by itself every five minutes, so a TV that is always on adds about 288 wakes, and **the day comes to about an hour awake** (a second page that is always open adds up to as much again, less when they ask at the same moment). That is worked out, not measured; real websites and the real network come in step 4.

### All timed work of the Pi, and what became of it

| On the Pi | In the cloud |
|---|---|
| Full refresh every 30 min, at start, and at the time set in Settings (Tracks B, C) | **Alarm** `dayData` (Hebrew date, study, parsha, weather): 00:01, every 3 hours, and that same set time |
| Zmanim again at chatzos, plag, shkia, tzeis; tomorrow's after shkia (Track A) | **Alarm** `zmanim`, at the same times as `dayData` but on its own, so a dead study site can not hold it back: today's and tomorrow's together, right after midnight. The page itself knows which time is next |
| Weather (inside the full refresh) | **Alarm** `weather`: every 30 min in the day, every hour at night |
| Refresh after a new zip or units | **Alarm**, one second after the save |
| News feeds (hourly / 6 hours / daily, each its own timer) | **Alarm** `feed:<id>`: on the hour; 00:01, 6, 12, 18; or 6:00. The first fetch of a new feed too |
| Averages sheet, every 1 to 10 min | **Alarm** `averagesSheet`: every 30 min in the day, every hour at night. "Sync now" is still at once. (Every minute would keep the school awake all day) |
| Daily word, story, letter written in the archive (every 10 min) | **Alarm** `newDay`: 00:01. A change on the page records itself |
| Countdown alerts worked out again at midnight | **Alarm** `newDay`, and at every wake. Start and end reach an open page by the live line, at the moment itself |
| Kiddush Levana, every 30 s: writes down when the first and last night open | **Alarm** `kiddushLevana`: at those two moments |
| Clean-up: archived messages deleted for good | **Alarm** `cleanup`: 3:00 (also used-up sign-in codes) |
| Clean-up: unused uploads, old `.bak` and `.tmp` files | **Alarm** `cleanup`, the same rules as on the Pi, plus files in the bucket that no list knows (an upload that broke off), after two days. There are no `.bak` and `.tmp` files |
| Freeze and off-hours (every 15 s) | Worked out when read; an open page is told at the moment it begins or ends |
| Message start and end, repeats, boards, takeovers | Worked out when read (the TV does it, as today) |
| Occasions, birthdays, moments; menu, shiurim, chazan and roster of the day | Worked out when read |
| History, undo, logins, lockouts: old ones removed | At each save, as today |
| Google Photos albums, every 15 min to a day, each its own timer | **Alarm** `album:<id>`: every 3 hours (6 hours or daily if set so), a new album and "Sync now" at once; big albums in slices, one a minute (below) |
| Phone alerts: screen offline, old zmanim | Step 6 (sending), step 5 (a TV that can be missed). Nothing is planned or sent |
| Mivtzah leaderboard, every minute | Later: needs a setting per school. The embedded page works without it |
| "Still there" messages to open screens, countdown ticks | Not needed: the engine answers the pages' own ping, and a page counts by itself |
| Vitals, clock-jump watcher, update check, TV freeze watcher | Not needed in the cloud, or stay on the Pi |

Occasions have no job of their own here, so saving them does not move the alarm. Freeze, schedule and slides (`EDGE_DOCS` in `app/jobs.mjs`) move it only while a page is open.

## The live line: pages hear about a change, and the school still sleeps

An open page holds one WebSocket to `/live-line`. The engine keeps it open while the school sleeps and answers its "ping" by itself. The app calls the same `broadcast` functions as on the Pi (`app/swaps/sse.mjs` replaces `sse.js`); `src/lines.mjs` decides what goes out.

- **A message carries no content.** Almost everything is `{"type":"changed"}`; the page then asks `/api/state`, through its own gate and allow-list. The few events that travel as they are stand in `MAY_HEAR` (`src/lines.mjs`), per kind of line. A new `broadcast('...')` in `src/server` fails a test until somebody decides.
- **Three kinds:** `page` (a signed-in person), `viewer` (the live view's cookie), `tv` (step 5). A viewer hears only `changed`, "the TV is blank / not blank" and which slide the TV shows.
- **Who may open one:** the front door wants the exact Origin and one of our cookies (else 403 or 404, and the school does not wake); then the app's own gate of `/stream` decides (`src/server/lineGate.js`).
- **Checked again before every message** and whenever a login or the live view is saved: signed out, removed, expired, another live word, live view off = the line is closed before the person who did it gets the answer. On the socket stand only the kind, times, the hash of the login or of the live word, the person's random id, and for a viewer a keyed hash of the address: never a cookie, a name or an address. If the check itself fails, nothing is sent.
- **Limits:** 60 pages (12 per person), 40 viewers (20 per address: a whole building usually has one), 20 TVs (2 each); the oldest line of the biggest group makes room. IPv6 counts per /48. A page that was pushed out asks once a minute and does not try to take a place back for a few minutes. A page that says anything but "ping" loses its line. An event over 64 KB becomes `changed`.
- **Clients that ignore a close** keep their connection, and so a socket at the school (the engine waits for their answer). So a group may hold at most three times its limit plus ten, closed ones included, and the same goes for all of a kind; then the answer is 429. One that talks on ten seconds after it was closed, or a full group, makes the school cut **all** its connections (`cut()` in `src/school.mjs`, `ctx.abort()`), at most every ten minutes and never during a request, a job or a save. Good pages are back in seconds. Whether Cloudflare's own edge ends such connections sooner is not known.
- **What counts as news:** every saved document except logins, history and the like (`QUIET_DOCS` in `src/school.mjs`). What a GET saves is never news: pages would wake each other for ever.
- **Countdowns and freezes** say start and end, nothing in between; the page counts by itself, with the school's clock and not its own (`x-tt-now` in `/api/state`, `src/shared/serverClock.js`): a TV with a wrong clock shows the right time, countdown and freeze. When countdowns overlap, every message is followed by the one that comes first. The alarm rings at that moment, also while a job waits for a slow website, but only while a page is open. A short "moment" (confetti, shout-out, at most a minute) does keep a timer, and the school stays awake that long.
- **"TV online"** means that it pinged in the last 90 seconds (it does every 30; the engine notes the time without waking the school), so a TV without power is not online for long. **"TV last seen"** is that ping, or one row written when a TV's line opens or closes, at most every five minutes.
- **"Is the TV painting?"** A TV says so every five minutes and a nap forgets it, so without a note the answer is "unknown", never "frozen" (`CLOUD_LIMITS` in `src/shared/kioskAlive.js`). Step 5 has to keep the last note if a frozen TV is to be noticed here.
- **In the page:** one module, `src/shared/liveLine.js`, used by the screen and the admin. `build.mjs` marks the pages with `data-live="line"`; without that mark (the Pi) it does nothing and `pollEvery` is `setInterval`. With it: ask at every news, after a reconnect, and every five minutes; a look that failed again after 2, 5, 15, 60 and 120 s; pauses of 1, 2, 4 ... 60 s between tries for the line; a hidden tab lets go after a minute.
- **Step 5 (pairing) fills in one thing:** `pairing.find` and `pairing.valid` in `src/server/lineGate.js`, plus the TV's cookie in `MAY_ASK` (`src/front.mjs`). Until then no request is a TV and it gets 404. The tests use a made-up pairing (`test/app-entry.mjs`) that is never in `out/worker.js`.

## Pictures and other files

One private R2 bucket, binding `FILES` (`tachtach-files`), for all schools: `<schoolId>/uploads|fonts|google-photos|videos/<name>`. The app never sees a key: `src/files.mjs` puts the school in front and takes only checked names.

- **Lists instead of looking.** `src/server/fileStore.js` is the one place that knows where files lie (disk on the Pi; `app/swaps/fileStore.mjs` here). What exists stands in the documents `files-uploads.json`, `files-fonts.json` and one `files-album-<album>.json` per album: name, bytes, time, width, height. The file goes in first and then the list; the list goes first when deleting. `putAll` writes the list once for many files. 5 GB per school.
- **Out:** the school only says yes (204 and `x-tt-file`), the front door streams from the bucket: `private, immutable`, ETag, 304, Range. A name is never used twice. All `x-tt-*` headers except the clock are taken off every answer.
- **Who may:** `src/server/filesGate.js`: a signed-in person or a TV everything; a visitor of the live view all fonts, and an upload only while its number stands in something the live view can show (settings, a slide that is on, a message, a shiur, an occasion). Everyone else 404. An AI key opens no file.
- **In, small things** (picture, logo, font, speaker photo, one PDF page): through the app, at most two at once per school (`app/swaps/sent.mjs`). Judged by the bytes, never by the name; what the camera wrote is cut out here once more.
- **In, big things** (GIF, MP4, WebM up to 50 MB): `POST /api/upload/begin`, then the front door streams the body into the bucket, then `/finish` looks at the first bytes. The size must be the one that was said. PDFs come as pages, six at a time (`/pages`).
- **In the browser:** `src/admin/uploads.js`; pdf.js only when somebody picks a PDF.
- **Google Photos** (`app/swaps/googlePhotos.mjs`): Google makes the sizes (1920x1080, and a tiny one that the page makes soft, `src/screen/softPhoto.js`). Up to 60 photos per alarm, shown as they come; a job that says `'more'` goes on a minute later. The names of the files say what is here, so a crash loses nothing. An error page, a login page or an empty list deletes nothing; when more than half of an album seems gone, that is believed only when it still is ten minutes later. `google-photos/<album>.json` keeps the order and what is still to be fetched. Off or removed = the files go. There is no helper browser, so of a very long album only what Google's first page shows is taken, and the admin page says how many that were.
- **Own long videos** (`src/videos.mjs`) use the same bucket and are off until the Worker has the variable `OWN_VIDEOS` = `1`.

## Rules

- The app gets a fixed environment (`envFor` in `src/copy.mjs`), never the Worker's. A new variable is a decision.
- No timer longer than a minute, no `setInterval`, and no timer that keeps setting the next one (the sixth in a row is not started): they are swallowed. Work that has to happen later is a job in `app/plan.mjs`. An endless `await sleep()` loop is NOT caught: never write one.
- The Worker's bindings (keys, databases, other schools) are given only to `src/school.mjs` and `src/front.mjs`. Keep `disallow_importable_env` in both wrangler files: without it any package could import them. Inside the app `self` and `globalThis` are its own object.
- All schools in one process share the engine's own objects. `src/lock.mjs` freezes the ones a key or a document passes through (crypto, typed arrays, promises, maps, arrays, text encoders, `JSON`, `Buffer`), the `node:` modules and the global names; `Object`, `Function`, `Error`, `Date`, `Request`, `Response`, `Headers` and `URL` only take no additions, because packages put their own version over those methods. The keys go only through functions taken before any package ran (`cloud/gateway.mjs`).
- **What is still open:** a package that is hostile on purpose can not take another school's key (tested), but it can still change a function like `Function.prototype.call` or a method of a `node:` class (`http`, `stream`, `events`), and so read or spoil what passes there for other schools awake in the same process. No request from outside can do that. Vet every new package and every update.
- Setting up a school is all or nothing (`provision`), at most 32 MB in one call; a bigger school needs the move tool of step 8.
- A document counts as saved only after `putDocument`. Files written any other way are gone after a nap, so such a route must be in `LATER` (`cloudNative.js`) until it has a home.
- Log lines leave the school as `[part]` only; the text can hold names.
- `req.socket` says nothing useful there: the address is always loopback or whatever `cf-connecting-ip` said, and `encrypted` follows `x-forwarded-proto`.
- Rebuild the pages (`npx vite build`) before testing by hand; old pages do not know the `__Host-` cookie. `test:cloud` does it for you.

## Known differences from the Pi

- Checked outside fetches (`app/swaps/safeFetch.mjs`) keep all rules on every hop, but can not be pinned to the address that was checked. A Worker has no private network to reach.
- Photo albums keep the order of the album (on the Pi new photos come last), and have no main colour per photo: the Video layout uses its calm default for the moment before a photo is there.
- There is no helper browser: Chabad.org pages that need one can not be read. Hayom Yom comes from the data pack that moved along from the Pi (`src/fetchers/index.js`); without a pack it stays empty. A pack can not be built or uploaded in the cloud yet.
- Daily study comes from Chabad.org's feeds, which change day on their own clock. Outside New York the new day's text can come up to 3 hours after theirs (30 minutes on the Pi).
- The sheet setting "look every 1, 2, 5 or 10 minutes" has no effect: it is every 30 minutes.
- Sign-in codes of AI apps are kept in the database (hashed, one minute, once). Request limiters and the list of recent connection attempts are still forgotten in a nap; login lockouts are not. Limits at the front door are open.
- Two feeds with the same id (only possible in a file edited by hand): the first counts, the other is never fetched. The move tool (step 8) should refuse such a file.
- Where something blocks WebSockets (some school filters), a page asks once a minute instead. It works, but it keeps the school awake much more.
- The number of viewers on the Live link card, and other small counters, can be up to five minutes old: a viewer who comes or goes is no news.
- A freeze that begins or ends inside the hour the clock repeats in autumn can reach an open page up to five minutes late.
- The preview in the admin and the live view follow the TV's slides only when there is a TV (step 5); its reports come at a change, not at every slide, and the preview counts on by itself. After a nap the last report is forgotten: a preview that opens asks the TV, which answers at its next slide.
- The Health page still shows Pi rows (certificate, watchdog). "Room for pictures and files" and "Uploads" are the school's own.
- Pictures are made ready by the admin's browser, not by the server, so what a script sends to `/api/upload` must already fit (`LIMITS` in `src/shared/pictureFile.js`). A video keeps what its camera wrote into it, on the Pi too.
