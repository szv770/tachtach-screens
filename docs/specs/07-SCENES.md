# Spec 07: Scenes (several things on screen at once) - DISCOVERY, nothing built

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

## More owner decisions (2026-12-24, later)
- Video size: big, but every few minutes it gives the other things some seconds; or fit them in beside it where possible.
- Shabbos / Yom Tov: no stream. The TV shows a simple signage screen like today's layout.
- **Never switch the TV over.** Classic stays the default; a button in the admin changes between Classic and the new layout.

## Open
- **NOT approved to build.** The owner had not looked at the mock-up yet when asked. Get a yes on it first.
- Whether the sound goes quiet during davening / seder: asked, not answered. Do not assume.
- JEM's written permission; whether the school already has an account. Scene list and time-of-day rules.
