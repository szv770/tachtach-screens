# Our own videos instead of the JEM stream (plan 2026-12-29; HALF BUILT, not usable, not online)

Owner: "using videos of the Rebbe that I have downloaded on my own ... on a Google Drive somewhere ... instead of the JEM stream, or until we get that set up".

## The best way
**Google Drive is where the videos come from, not where the TV plays them from.** Drive limits how often a file may be played, shows a warning page before big files, and a link that everybody can open is not ours to control. So: copy them once to our own storage at Cloudflare (R2), and play from there.

1. **Storage:** one private R2 bucket. No public link. A video goes only to a TV with a pass of that school (`__Host-tt_screen`), never to the live link, an AI or the logs.
2. **Playlist:** Admin > Video: a list with names, on/off, order or shuffle; "play these" or "play the stream". Two sources for the same Video layout, so switching to JEM later is one tap and the layout does not change. All binding rules stay: no video on Shabbos/Yom Tov, "Quiet during seder", a slide without the video stops the sound.
3. **One format:** MP4, H.264, 1080p at most, about 3 Mbit/s, sound AAC, "fast start". Every stick plays that in hardware. Files in another shape are converted once on a computer before uploading (a small kit like the stick's).
4. **No internet for a while:** the current and the next video could be kept on the stick later (step 7 of the no-server plan). First version: no.

## Cost (Cloudflare's own price page, read 2026-12-29)
10 GB free, playing is free however often; above that $0.0185 per GB a month (price from January 2027). At 3 Mbit/s an hour is about 1.35 GB: **about 7 hours are free, 50 hours are about $1.10 a month.** R2 has to be switched on once with a payment card, even for the free part: the owner's click, ask first.

## First the question that decides it
**Whose videos are they?** Most film of the Rebbe belongs to JEM or to the person who filmed it, also when it can be downloaded. Showing it all day in a school, and later in other schools through a product we run, needs their yes. The same letter to JEM can ask for both: the stream on our sticks, or a set of files we may show.

## Order of work
1. Owner: how many videos, how long, whose, and may we show them. 2. Test with two files we may use, on the made-up school: jumping, a night of playing, sound, heat of the stick. 3. Bucket + playlist + Admin page. 4. Upload kit. 5. Real school.

## State (2026-12-29)
- **Owner: do NOT put the videos of the Drive folder into the storage; not sure they will be used. Asked only how much room they take: 177 MP4 files, 120 GB** (10 GB free, so about $2 a month at $0.0185 per GB; other projects in the same account share the free 10 GB). Only names, sizes and types were read. R2 is already switched on in the account; the bucket `tachtach-videos` does NOT exist, nothing was uploaded.
- Written, not finished: rules (`src/shared/ownVideos.js`), list (`src/server/videoStore.js`), files on disk (`videoFiles.js`) and in R2 (`cloud/native/src/videos.mjs`), routes, settings `videoLayout.source/shuffle/fit`.
- Missing: the player on the TV, the page Screen > Videos, tests, break-in check, the convert kit.
- The bucket line in `cloud/native/wrangler.jsonc` is switched off (a comment) until the owner says yes and the bucket is made.
- **2026-12-29: the owner now leans to the real JEMStream (somebody pays), so this waits.** See `docs/specs/07-SCENES.md`, JEMStream.
