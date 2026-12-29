# Backlog — owner requests to fold into upcoming work

Not urgent individually; pick these up when touching the area (next redesign/upgrade pass). Newest first. Move to the CLAUDE.md changelog when shipped.

## Added 2026-12-29 (owner)

- **Go over the Video layout again.** Owner: "even with the new version that you did, I'm still not fully happy." Later, with choices to look at first.

- **Cloud test that depends on the hour (small).** `cloud/native/test/alarm.test.mjs` "half an answer is not a success" jumps 20 minutes ahead and fails when that crosses a 3-hour mark (seen 20:49 New York time). Not a fault of the app: give the test a fixed hour.

## Added 2026-12-20 (owner) — PARKED, do not build yet

- **Multi-panel layout ("Scenes")**: discovery under way with the owner since 2026-12-24, decisions in `docs/specs/07-SCENES.md`. Nothing built. Photos of screens he likes are still welcome.
- **Fast days, Local source**: Live (Chabad.org) gives tagged Fast Begins/Ends; the calculated source falls back to alos / shkia / candle lighting to nightfall (`src/shared/fastDays.js`). Confirm with the rav which nightfall the school uses for a fast's end.

## Added 2026-11-13 (owner) — NOT started, remember these

- **Countdown, later passes (owner 2026-11-13):** more hype and graphics for MAJOR milestone years (the 40th of Hey Teves, the 50th year of Rosh Chodesh Kislev, 100 / 125 / 200 years), using the focus-view ideas of berel.me/ourdays (nine ways to show the same countdown, shuffled) in our own flat style; the Rebbe's own words per milestone number (the owner pastes real, sourced text into 'Vorts for milestone years'); more Dor Hashvii days (the seforim case dates, the wedding, arrival) once their years are confirmed.

- **Slide frequency ("how often").** Let the owner say how often each slide comes around: every round, every 2nd round, every 3rd round... So the short, useful daily slides (times / zmanim, learning, schedule) can play MORE often and heavier or less important slides LESS often. Today every slide plays once per round at its own seconds. Needs a per-slide "every N rounds" (and maybe a "twice per round") rule in `useSlideRotation` + `slides.json` + the Slides admin, plus a clear preview of one round. Think about how it mixes with Automatic length (seconds 0) and with takeovers/banners. (2026-11-16: still OPEN. The Spotlight only got a narrow rule: the Countdown slide comes up twice per round on the last evening / last hour, `withRepeat` in `src/screen/spotlight/rounds.js`; the general per-slide 'every N rounds' is not built.)
- *(partly done 2026-11-29: Home jobs first, phone page picker, plain words, Messages-and-schedule role; see CLAUDE.md)* **Make the whole admin simple for a layman, from a phone.** The admin has grown too big and is hard to navigate: too many sections, tabs and options at once, even for someone who knows it. Goal: someone with no idea how the system works can do the common things (post a message, change today's schedule, add a letter, turn a slide on) from a phone in a few taps. Plan: list the 10 most common jobs, make each one a short guided flow from Home, hide everything else behind an 'Advanced' area, fewer top-level sections, plain words, bigger tap targets. Do this as its own design pass with the owner, section by section (see the Polish queue below).

## Added 2026-11-06 (owner) — customizable layouts, for EVERY screen type

- **Layout customization everywhere.** Admins on desktop should be able to choose which parts of a page show, their order, which side the big element sits on and the overall size; phones get a simplified version (switches + a size slider, no drag). First version is built for the Countdown (Occasions) page as a small reusable shape (`layout: { show, order, side, scale }`, defaults under settings, per-item override). Next: look at the same controls for Schedule, Zmanim, Birthdays, Shiurim, Shabbos, Daily Word, announcements. Reuse the Countdown's admin editor + the kiosk `useLayout` helper instead of re-inventing.
- **Look reference (owner photo, 2026-11-06):** a building projection with a calm dark slate background, small light Hebrew heading, small-caps grey labels, very large bold CONDENSED numerals, a real photographic object (candlesticks) beside them, thin vertical edge ticks. Wanted: more real / sleek / modern, less 'AI 3D' fakery. Uploaded Hebrew fonts must work everywhere (font roles).

## Polish queue (owner 2026-10-20: "go over a section at a time, a small area, see what can be fixed, cleaned up, better features/design, smoother — slowly")

Process per slice: (1) seed realistic sample data on a throwaway copy, (2) screenshot the slice on 390 px and 1440 px, light + dark, in empty / normal / busy states, (3) write a short critique + proposed fixes/features, (4) owner picks (multi-choice), (5) one small agent implements, (6) tests + build, fast-forward `main`, tell the owner what changed. One slice at a time; skip a slice the owner says is fine.
Suggested order (most-used first): 1 Home (dashboard cards, quick actions) · 2 ＋ sheet / Quick message flow · 3 Announcements list + composer · 4 Schedule week view + block sheet + wizard polish · 5 Slides list + New slide · 6 Media Library · 7 Freeze card · 8 Live Preview + TV status · 9 Daily Word · 10 Look > Themes / Fonts / Layout · 11 Team + permissions sheet · 12 History + Health + update card · 13 Search results · 14 empty states + microcopy everywhere (Help text, toasts) · 15 kiosk pages one by one (Zmanim, Limudim, Weather, Daily Word, Photos, announcements styles) with photos of the real TV.
Also: collect the owner's real-use annoyances in `docs/BACKLOG.md` as they come.

## DONE 2026-10-20 — Live Preview that really follows the TV (shipped; see CLAUDE.md changelog)

- **Follow the TV (default on)**: the kiosk already reports slide changes (`/api/screen/report`: slideIndex, slideId, isPaused); extend with `startedAt` + the ordered enabled slide list with durations; the server rebroadcasts a `screen-slide` SSE event to preview clients; the preview jumps to that slide at the right elapsed offset and re-syncs on every report (no drift). Toggle 'Follow the TV' off = today's free-running preview (Prev/Pause/Next/jump).
- **TV status line** ('TV is on: Zmanim, slide 4 of 11 · online / offline since 10:42'). When the TV is OFFLINE/unreachable: **estimate where it is holding** — pure function in src/shared simulating the rotation from the last report + durations (marked 'estimated'); also show freeze/takeover/hold state.
- **Real-screen Previous/Next/Pause** (today the TV only skips forward): add `screen-command` actions `previous` (kiosk side) with the same capability (`screen.control`).
- Clear labels: 'Preview — not the TV' vs 'Following the TV'.

## Added 2026-10-19 (owner, after phases 5-6 reports) — next pass

- [x] *(done 2026-10-19)* **Kiddush Levana: upcoming-months view** — show many months ahead (12-24) in a clean sleek list (molad, can start, cutoff, last night) in Announce > Kiddush Levana, with a printable/shareable view for the rabbi, and let the admin EDIT a month (override start/end, or skip/hide a month). Rail note: English by default, Hebrew as an optional extra (not forced). Confirm cutoff/customs with the rabbi (see docs/kiddush-levana-next-14-months.md). Window that opens in the small hours counts from that moment; first real evening is the next night (owner OK'd by not objecting; explain plainly).
- [x] *(done 2026-10-19)* **Seder stages by category kind** — each schedule category gets a kind (Seder / Davening / Break / Meal / Other); Seder-kind gets the full 'Get moving' urgency + 'just started' + in-session badge; Break/Meal get no urgency (or a soft one). Defaults per kind, per-entry override stays. End times matter: owner will enter end times for everything.
- [x] *(done 2026-10-19 for Sicha, Letter and Hayom Yom; Tanya/long Daily Quote not done: they are `Fit` one-pagers, no pagination to replace)* **Long text = sleek auto-scroll instead of pages** for Sicha, Letter and Hayom Yom (and Tanya/long quotes): one slide, smooth slow vertical scroll (transform only, finite per slide, fade-edge overlays, no blur), speed by length; keep pagination as a fallback when motion is Minimal. Upgrade both layouts together.
- [x] *(done 2026-10-19: `כעת: X` just-started, `בעיצומו של` kicker, one table `src/shared/stageStrings.js`; native speaker to confirm)* **Better Hebrew wording for the in-session badge** (currently 'עכשיו: X') — find a natural, gender-neutral line (e.g. 'כעת בסדר: X' / 'בעיצומו: X' — check with a native speaker).
- Banner row holds one strip: the 'just started' banner replacing other banners for a few minutes is accepted.

## Added 2026-10-14 (owner, after seeing the new screen + admin)

### Google Photos
- [x] **"Only doing 200 photos max" (code done 2026-10-15, NOT yet verified against real Google).** Root cause was the one-shot HTML fetch (Google lazy-loads the rest) plus a hard 200 cap. Now browser-scroll fallback + per-album `maxPhotos`. Owner: run `npm run test:google-album -- <album-url>` on the Pi and confirm the browser count exceeds the plain count; if real Google's grid doesn't yield the full album, tell us the output.

### Admin
- [x] **Slide on/off toggles (done 2026-10-14) look stretched** ("nasty"). Fix the shared `ToggleSwitch` (admin `ui.jsx`) so the track/knob keep a fixed aspect ratio (e.g. 44×26 track, 20 knob) at every width and inside flex rows (`flex: none`, no `width: 100%` inheritance). Check mobile.
- [x] **Claude hand-off prompt (done 2026-10-14: prompt menu, category default alerts, optional English name; announcements/quotes prompt types still to add via `PROMPT_TYPES`) (Schedule → Paste/Import) needs rework.**
  - It reads as if the schedule is the ONLY thing Claude should produce. Make it one of several **prompt types** ("Copy Claude prompt for…": a day/Shabbos schedule, announcements, a batch of quotes/sichos/letters, …) so the same button pattern serves each kind of content.
  - **Sensible defaults baked into the prompt:** learning (Seder/Shiur) and davening items get a **5-minute reminder** (`alert 5`) by default; **meals get none**. Owner can still override per line.
  - **English name is optional** — don't force "give every item an English and a Hebrew name". Try Hebrew-only and see whether the screen looks good; add the English line only if it looks nice on the screens.
- [x] **Easy way to make and save a WEEKLY (done 2026-10-14) schedule.** Today: the old Weekly form (one entry at a time) + whole-schedule templates (load = replace everything). Wanted: build/paste a whole week in one go, name it, save it, and swap between saved weeks. Idea: extend the paste format with `@ every Sun-Thu` / `@ weekdays` / `@ Fri` headers (weekly rules instead of dates) + a "Save as weekly template" and a clear "Active weekly schedule" picker; per-date overrides still win.

### Kiosk look (fold into the next screen polish pass)
- [x] *(done 2026-10-14: Sefer → Halachos → perakim cards, `src/shared/limudim.js`)* **Rambam (daily study) page hierarchy.** Today it dumps a lot at once. Make the **Sefer** the most prominent line, then the **Halachos**, then the **perakim** numbers presented cleanly ("Perek 1" / "1 perek" wording; multiple perakim as a range). Rambam 1-perek vs 3-perakim tracks need consistent wording.
- [x] *(done 2026-10-14: daily-quote page + Tanya excerpt on the learning page)* **Tanya page:** the excerpt text is liked, but needs to look sleeker (typography/size/measure/spacing, source line style).
- [x] *(done 2026-10-14: S/M/L/XL, new "Rail — middle" spot, mask-based recolour)* **Logo:** bigger and more prominent (currently an OK spot, too small). Add a size choice (S/M/L/XL) and a better position option, keeping the rail balanced.
- [x] *(done 2026-10-14)* **Rail clock typography:** nicer, bolder, greater presence (weight/size/tabular numerals; AM/PM treatment).
- [x] *(done 2026-10-14: parsha chip)* **Parsha + day/date composition in the rail:** Hebrew date, English date and parsha should read as one cohesive unit that complement each other (shared alignment, rhythm and sizes), not three separate styles.
- [x] **Weather tab (admin) clarity (done 2026-10-14).** Think through what each control does and what the screen will show; rename/regroup so it's obvious (units, location source = zip, rail readout vs Weather page, test button showing the fetched result). Hebrew label: **מזג אוויר** is the correct term for "weather" (definite form on a page title: **מזג האוויר**).

### Done / decided
- Takeover designs approved (26 styles, animated) — being built (phase 5).
- Deferred: Davening takeover + schedule-triggered auto-announcements (Phase 2c in the announcements spec).

## 2026-11-17 (owner)
- **Desktop click-to-edit**: on a computer, let the owner click a thing on the preview (a letter's line, a Spotlight text, a day's name) and edit that exact piece in place, instead of hunting through the forms. Start with letters (Daily Letter + posts) and the Spotlight story.
- **A letter that stays up after its day**: a letter from a few days ago was still on the screen. Cause to confirm on the Pi (the Daily Letter rotation repeats the same letter when the pool has only one; or a posted letter without an end date). Idea: a letter can have 'show until' / 'only on its day', and the Daily Letter slide skips itself when nothing is planned for today (owner to confirm).

## 2026-12-29 (owner, not now: usage)
- **Video layout, English and Hebrew together:** the choice "both" shows only one language in the layout with video. Wanted: (1) the setting says what really happens, or a popup tells it; (2) both languages at once if the owner really wants it.
- **Preview of posts and messages in the layout that is on:** the preview shows how it looks in the video layout too, not only in Classic.
- **A rail that moves:** the rail can scroll or change by itself and show several things in turn (fits the settled "three-row carousel"; one moving element only, see GOTCHAS).
