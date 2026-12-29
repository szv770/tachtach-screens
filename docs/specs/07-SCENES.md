# Spec 07: Scenes (several things on screen at once) - video layout BUILT 2026-12-25 (off by default); the free builder is not

Started 2026-12-24 with the owner. Mock-ups (private to the owner): https://claude.ai/artifact/NUxUBP1FZN5u6NGCPqpWi8
Replaces the parked "Multi-panel layout" backlog note; the owner may still send photos of screens he likes.

## Why
The live loop is about 166 s of set times (Test averages picks its own length): schedule up 20 s of it (12%), zmanim 10 s (6%).

## Facts found
- **Today's slides cannot be shrunk into boxes.** Tried on a throwaway copy, 2 and 4 real slides in the page area: rows
  overprint and Hebrew leaves the box (4-up: 12 / 19 / 92 / 23 text elements outside their panel). They are tuned in px for one
  1080x820 panel. Each kind needs its own small **tile** version, reused by every scene.
- The rail has an empty gap between the parsha and the weather whenever no card or note is showing.
- The canvas is 1600x900 and the design floor is about 26 px, so about four tiles is the limit.
- CLAUDE.md bans infinite animation on the kiosk (Pi 5 at 4K); "gentle background motion" needs an owner exception and a real-Pi
  measurement (`?perf=1`), and must also hold on a TV stick (`docs/saas/CLOUDFLARE-PLAN.md`).

## Owner decisions (2026-12-24)
1. Split pages, but scenes must NOT all share one split; each scene has its own shape, and the parts feel alive.
2. Viewing distance: 15 ft at most.
3. Alive = tiles change one at a time, live numbers, constant gentle background motion. Not chosen: tiles that grow/shrink.
4. Now + next always visible (rail gap); the full schedule gets a big tile in some scenes.
5. Full size: takeovers, photos some of the time, countdown on its last day, birthdays. Long reading was NOT chosen, so
   Hayom Yom / letters live in a large tile (paged at reading size, never shrunk below the floor).
6. Control: designed scenes picked for the owner + a full builder. Phone = pick a scene shape and swap tiles;
   computer = drag and resize.
7. Wants JEMStream (videos of the Rebbe) as one of the parts.

8. It is a whole new layout for the screens, not extra slides in the old one. (Proposed, not confirmed: a switch back to Classic.)
9. JEM video: always in a box, WITH sound, and at a nice big size. It is a 16:9 picture, so the layout is built around it: about
   1096x616 beside the rail with a 190 px strip of two short tiles above or below it.
   Consequence: photos, Hayom Yom and the full schedule do not fit beside it at that size. Proposal shown to the owner: the
   video steps back to 640x360 for a while so they get a turn (it keeps playing: move the same frame, never reload it).
10. What ships first: left to us.

## JEMStream (jemstream.jem.tv, read 2026-12-24)
- Made for institutions. Listed $100/month (an offer showed 50% off the first 6 months), multi-screen, "24/6", subtitles.
- **No device login**: each venue gets a private streaming link to open in Chrome. So a stick can use it as well as a Pi.
- Their page lists "Yeshiva LEC, Florida" and quotes "LEC School, Miami": check whether the school already has an account.
- **Blocker: written permission.** Their terms forbid frames, webviews or other embedding without "prior approval and express
  written permission". Do not build the tile before it is granted. No frame-blocking headers were seen on the public home page
  only; the private player page is untested.
- The private link is a secret: store like the Mivtzah credentials, never in `/api/state` for the live view, never to the AI.
  The public live link must not show the stream.

### Read again 2026-12-29 (owner: somebody here is ready to pay; how would it work on the stick?)
- Same as before: a "unique streaming URL", "Open the link in a Chrome Browser", "Multi-Screen Access", $100 a month, 50% off the first 6 months. The sign-up form is an application; they get in touch. It asks about languages, not about the number of screens.
- **By link: our side is there** (Layout > Video layout, `videoLinkStore.js`, one link for the whole school). Never tried with a real JEM link. A link per screen would be a small addition.
- **By login: not possible on the stick today.** Our app keeps the remote's keys from the page, and Android's web view refuses cookies of a framed site unless the app allows it (it does not). Needs an app change: a sign-in window, plus cookies allowed for JEM's site only.
- To ask JEM: written permission to show the link inside our screen, on our own app; one link for several screens at once; does it work in a frame with no login; pause/mute; may a school try it a few days first.

## More owner decisions (2026-12-24, later)
- Video size: big, but every few minutes it gives the other things some seconds; or fit them in beside it where possible.
- Shabbos / Yom Tov: no stream. The TV shows a simple signage screen like today's layout.
- **Never switch the TV over.** Classic stays the default; a button in the admin changes between Classic and the new layout.

## Video-first layout (owner, 2026-12-24, supersedes "video steps back to 640x360")
- The video is the main thing: one big box, playing almost always, never the small sizes. Info lives around it: rail + a strip of
  two small boxes (or one wide / three small), above or below. Longer content scrolls sleekly in its box.
- **A box never changes before its content has scrolled all the way through** (hold, glide, hold; time follows length).
- Takeover, or any full-size slide without the video: its sound stops too. Sound plays during seder by default; a toggle can
  quiet it for chosen schedule kinds. The owner will buy the subscription for this branch.

### Proposed behaviour (shown to the owner, not confirmed)
| Moment | Video | Sound |
|---|---|---|
| Normal | big, in the layout | on |
| Banner / side note | keeps playing; the banner uses the strip's place | on |
| Full-screen takeover, emergency, Freeze | removed | off at once |
| Full-size photos / birthday / last-day countdown | removed for that moment; grouped and rare so the sound is not chopped up | off |
| Stream down or internet lost | its space goes back to normal boxes; retried quietly | - |
| Shabbos / Yom Tov | never loaded; Classic screen | off |

### Technical notes
- The player is another site's page, so we cannot pause or mute inside it unless JEM offers a control (ask them). Fallback that
  always works: remove the frame (sound stops), load it again when the takeover ends. A continuous stream loses nothing, but
  it needs a few seconds to come back. On the Pi a system-volume mute is possible too, but would also mute our own chime.
- Never move the frame in the DOM or change its React key between scenes: that reloads it.
- **Pi 5 risk, measure FIRST:** the Pi 5 has no H.264 hardware decoder (HEVC only), so web video is decoded by the CPU, all day,
  next to a 4K page, on a box that already had one unexplained freeze. The format JEM sends is unknown. Test a long video on the
  real Pi (`?perf=1`, `vitals.jsonl`) before building; a TV stick decodes video in hardware.

## Design round 2 (2026-12-24): every slide type placed
Owner: likes the video-big idea (video top right, most of the screen, changing things under it) and the photo carousel; wants the
rail reworked so it and the strip never say the same thing; wants to go deeper on mock-ups before any code. Later it ships as a
SECOND option on the Pi that can be swapped; today's screen stays untouched.

- **Canvas 1600x900:** rail 400 wide; video flush to the top right, 1200x675 (exact 16:9, 56 % of the screen); strip under it
  1178x189 = two small boxes (580) or one wide.
- **Rail owns time:** clock, date, parsha, now + progress, next items and next zmanim on ONE "day line", weather now. Three rail
  styles drawn (Day line, Big ring, Quiet). **Strip owns the rest** and never repeats the rail (its zmanim start after the rail's).
- **Small boxes:** learning, later zmanim, chazan, birthdays, countdown, next hours weather, Daily Word, menu, shiurim, guest
  speaker, news, omer / fast / custom days, side notes. **Wide:** Google Photos carousel, Hayom Yom, Daily Story, Daily Quote,
  Parsha Tidbits, Pirkei Avos, averages row, Mivtzah points, whole day in one line, messages, banner.
- **Big space (video and sound off, rail stays, 1200x900):** pictures, own videos, PDF, web page / Mivtzah live, Daily Letter, and
  moments: birthday, countdown last day, averages podium. Today's pages are 1080x820, so they fit here nearly as they are: any
  type without a box yet, and the whole screen when there is no stream, can use them. No slide is ever lost.
- **Everything:** takeovers (26 styles unchanged), Shabbos / Yom Tov = Classic.

### Owner feedback on round 2
- Averages: more names at once. Drawn: leader big in gold, everyone else in a three-row carousel (10 names visible, was 5). Mivtzah same.
- Rail: he likes "rest of the day" and "quiet". Drawn: **Quiet day** (calm type + the rest of the day), beside Day line and Quiet.
- Big moments: about every 5 minutes, really short (about 10 s), one thing at a time.
  Technical consequence: reloading the player frame 12 times an hour would chop the stream, so for a SHORT moment keep the frame
  loaded under the moment and mute instead: the Pi's system volume, or JEM's own mute if they give one. Remove the frame only for
  long things (own video, web page, takeover). On a stick this needs JEM's mute or our own app. Untested.

## Round 3: the video moves (owner, 2026-12-29) - NOT DECIDED, mock-up shown
Owner: "every couple of minutes the video gets paused for a minute maybe, or minimized at some points, at some points bigger, and different sections could change shapes or movements, so people should be able to read those also." This replaces "never the small sizes" above.
- Moving mock-up: `docs/design/2026-12-29-video-rhythm/index.html`. Five shapes: video big (today), reading with the video small bottom left, the same with the video paused, side by side (2/3 video, a tall column, a wide box), full screen. Three rhythms: **Step aside**, **Pause and read**, **Changing shapes**.
- Proposed: the rhythm follows the schedule (before davening mostly reading, meals and breaks changing shapes, seder calm, night step aside).
- Rules: the clock never leaves its corner; nothing moves while it is read (time follows length, 20 s at least); one movement at a time; the player is only moved with `transform` from its fixed 1200x675 place, never loaded again or resized (that would reload a frame).
- A strange site's player can not be paused: there "paused" = taken away. Small and still talking works for every kind.
- **Owner 2026-12-29: likes a few of them; the small video in the corner (348x196) was too small.** Now 640x360 (3.4 times the area), the page beside it 888 wide. Never smaller than that.
- To measure on the real stick before building: a playing video that is scaled, in the stick's web view.

## Open
- Owner approved building 2026-12-25. Built: Video layout + sign-in on the TV. Not built: phone swap / drag builder, JEM device codes.
- The table above. JEM's written permission, player link, and a pause/mute control.
- Scene list and time-of-day rules.
