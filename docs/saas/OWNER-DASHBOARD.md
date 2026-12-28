# The developer dashboard ("All schools"): plan (2026-12-28)

Status: **plan.** Made from three independent designs and two critics; contradictions settled here. Hosting: `NO-SERVER-PLAN.md`. This file replaces `CLOUD-PLAN.md` sections 15, 16 and 18 where they differ.

## 1. Who is who (owner, 2026-12-28)

```
 Developer (the owner)          adds schools, sets them up, keeps everything running
   └─ School / organization     its own data, people, look and web address
        ├─ Screens              one or several TVs, each with a name ("Lobby", "Dining room")
        └─ People               each may work on all screens, or only on certain ones
```

- The owner has **two hats**: developer of all schools, and admin of one of them. Two sign-ins on purpose: a stolen school password must never open every school.
- Per-screen access for people is already designed: `SCREENS-GROUPS.md` 3.6 and section 6.
- **Later, not now:** sections, grades and divisions inside a school. Nothing here blocks it: ids are permanent and a person's access is a list.

## 2. Version 1: two pages

**All schools** answers one question in five seconds: *is every TV on?* One line ("All good" / "1 TV needs you"), the problems, then each school with its TVs drawn as little screens, lit or dark. Opening it wakes no school.

**One school:** its TVs (reload, replace, add), **Open their admin**, contact with WhatsApp and Call, "Closed until", payment (price, paid until, note), last backup, awake minutes today, and under More: locked out / new admin, pause, leaving.

No tabs, charts, or separate payment, update and backup pages until about 8 schools. Student names never appear.

### Adding a school (target 10 minutes, not timed yet)
1. Name, zip code (time zone, zmanim, weather), contact name and phone.
2. Start from: Yeshiva, School, Shul, or copy my school's **look and slide list only**. It lists exactly what is copied, and never names, people, messages or keys.
3. Create. The school page opens with its checklist: logo and look, schedule, first TV, invite their person. Any step can wait.
4. TV: the stick shows a code, you type it, the little screen lights up.
5. Their invite goes out as a ready WhatsApp message.

A school made by mistake that nobody has entered can be deleted at once.

## 3. One set of numbers

| Thing | Value |
|---|---|
| TV says "I'm here and painting" | every 60 s, answered without waking the school |
| School looks at its TVs | every 10 min in its hours, hourly otherwise |
| Silent | 15 min without a sign. **The school decides**, the dashboard never works it out from an old time |
| School reports to the dashboard | on every change, and with every look |
| Dashboard hears nothing | 15 min past the expected report → grey "No word since 10:40", **never green** |
| Support visit | 60 min, can be extended |
| Awake too long | warn over 60 min a day in one school |

## 4. Alerts
- To the phone: a TV silent in its school's hours, a school with no word, two failed backups, a new dashboard sign-in. One per problem, and one "back on". Many TVs at once = one alert.
- **Nothing on Shabbos and Yom Tov.** They are held, then one summary. Missing times: hold only inside a wide fixed window, alert normally otherwise, show "Location missing".
- **The morning before every Shabbos and Yom Tov: one message even when all is well** ("9 of 9 TVs on"). It also proves alerts still work: today a phone that stops receiving pushes says nothing (`src/server/push.js:98-106`).
- Nobody received an alert → email, and red on the dashboard.
- **Closed until <date>** per school (summer, bein hazmanim, snow day): silences TV alerts and ends by itself.
- An outside checker emails if the whole service is down. Cloudflare's own bill alerts come by email.
- Today's app has the same gap (no Shabbos check, a push may arrive an hour late, `push.js:96`, `shabbosMode.js:13`). Worth fixing there too.

## 5. Support visits
- Pick a reason, confirm with Face ID / passkey, 60 minutes. The **school** writes the log line first; if it cannot, there is no visit. The school makes a one-time ticket (60 s, one use), so no password is shared.
- A gold strip on every page shows whose admin it is and the time left. The school sees who, why, how long and what changed. No silent mode.
- Names show as "Name hidden" (done on the server) until "Show names" is tapped, which is logged. Names typed inside messages cannot be hidden.
- During a visit you can add a person or pair a TV (extra confirm, listed as "left behind"). Never: read or set passwords, create AI keys, subscribe a phone, switch on AI access or the live view, see or change the video link. **Allow-list:** a route not marked for support is refused.
- Opening your own school is normal use, not a visit.
- **Locked out / new admin** is its own action: a sign-in link alone does not help, because it still asks for the 2-step code (`auth.js:64`). It invites, clears 2-step and ends old sessions, after a call to a number already on file.

## 6. How it is built

| Part | Choice | Why |
|---|---|---|
| Schools | **One Worker, one Durable Object with its own database per school** (changes the earlier "one Worker per school") | Adding a school is one row and one call. Otherwise the dashboard would need a Cloudflare key that can replace every school's code |
| Dashboard | A second Worker, `platform`, with its own D1 database, address and sign-in | Updating it never touches a school; reading it wakes nobody |
| Between them | A short list of actions down; one `report()` up with a fixed list of fields | Unknown fields refused; no text typed by people except TV names, always escaped |
| Keys | A random key per school, wrapped by a master key that lives in a tiny third Worker with one action | The app code never sees the master key |
| Which school | From the web address only, using a permanent id; never a header or the page | |
| Updates | Demo school, then ours, then everyone; not Thursday night to after Shabbos | Two versions side by side only when a second school joins |

**Lost by sharing one Worker:** schools may share memory and time on one machine. Local test: eight awake, 69-88 MB of 128. To measure online.

Dashboard tables: `schools`, `tvs` (id, school, name, state, since, page version), `school_status`, `alerts`, `visits`, `audit`. **Never stored there:** student names, posts, schedules, passwords, TV passes, the JEM link, keys.

Sign-in: Cloudflare Access in front of the dashboard only (never "all Workers": that would put a sign-in page on every TV), plus our own passkey for every action. Looking keeps a long session on a known phone; **acting always asks**. To test on a real phone first.

## 7. When things go wrong

| Case | Answer |
|---|---|
| TV broken or swapped | **Replace this TV**: the new one takes over name and place, the old pass stops at once and its saved content is cleared |
| Late payment | Reminds the developer only (14 days before, when late, 30 days late). Never switches a school off |
| Pause | Admin becomes look-only, TVs keep running. Undo at once |
| School switched off | Not only `off` in the registry: also tell the school's object to close its open live lines and drop its alarm (`NO-SERVER-PLAN.md` step 3) |
| School leaves | One guided page: last day, their export, neutral page on the TV, 30-day wait **kept by the school** and cancellable by its admin, then wiped; gone from backups within 30 days after |
| Something was deleted | Undo, or bring back one thing from the nightly copy. A full rewind is for disasters: it also brings back removed logins, so sessions end and removals are applied again |
| Developer ill or away | One backup person with their own sign-in, sealed envelope with the codes, "Away until" sends alerts to them |
| Cloudflare card expires | Can stop **every** school: second card, reminders 60 and 14 days before; same for the domain |
| Dashboard stolen | No names in it, visits are visible, "visits off" switch outside it, deletions wait 30 days |

## 8. Order

| Version | With hosting step | What |
|---|---|---|
| **V1** | 4-5 | Look only: schools, TVs, since when, backup, awake minutes; silent-TV alert, pre-Shabbos message, "Closed until" |
| **V2** | before school 2 | Add a school, invite, add/replace a TV, support visits, locked out, pause, price, way back after a bad update, tested export and delete, domain, one-page agreement |
| **V3** | when asked | One login for several schools (small separate accounts Worker), notes to schools, helpers, search and tabs, new-school-year checklist |

**Not building:** posting from here straight onto schools' TVs, bulk delete or restart, online payments, public sign-up, live pictures of every TV, AI access to All schools.

## 9. Has to be proven before outside schools
School A's login, TV pass, ticket and file addresses fail at school B, also with both awake · a school login gets 404 on every dashboard address · nothing trusts "local" · a visit leaves nothing hidden behind · unique fake names never appear before "Show names" · each alert failure case on purpose (school alarm dead, dashboard job dead, no phone subscribed, no location, clock change, 3-day Yom Tov) · export, restore and delete each done once for real.

## 10. Decisions
- **Backup person: none for now** (owner, 2026-12-28). Keep room for a second sign-in; do not ask again until an outside school joins.
- **A school's own admins also get TV-off alerts: yes**, those who switch it on (owner, 2026-12-28).
- Still open: names hidden during a visit until tapped (recommended; narrows C9); when to buy the domain (recommended: before our own school moves, so links and phones change once).
