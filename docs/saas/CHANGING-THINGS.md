# How the owner changes the website and the app later (2026-12-29)

**The stick app only opens our website.** So almost every change (new page, video, look, wording) is a change of the website, and every connected TV takes it by itself: it notices the new version and loads itself again within about half a minute. Nobody walks to a TV.

| What | How | Reaches the TVs |
|---|---|---|
| Content, looks, settings | Admin, from a phone | in about a second |
| The website itself (this repository) | Ask Claude, or edit on GitHub; then put it online (below) | by itself |
| The stick app (`tv/`): lock, remote, power-up | New kit, stick on the computer, choice 1. The lock and the connection stay | once per stick; updating by itself is not built yet |

## Putting a change online
- **Now:** `npm run cloud:deploy` with a Cloudflare key of the owner (the key in this session ends 2026-12-30 04:59 UTC). It changes the test copy with the made-up school. Always run `npm test` and `npm run test:cloud` first.
- **Better, no keys to paste:** Cloudflare can watch the GitHub repository itself and build at every push (Workers & Pages > `tachtach` > Settings > Builds > Connect; free: 3,000 build minutes a month). Root directory `/`, build command `npm ci && npm ci --prefix cloud/native && npm run build && npm run build --prefix cloud/native`, deploy command `npx wrangler@4.177.0 deploy -c cloud/native/wrangler.jsonc`. Needs the owner's click and the choice of the branch. Not tried yet.
- **Before a real school is on it:** two copies, a test one that follows every push, and the real one that only moves after somebody looked at the test. Going back = Cloudflare's own list of versions, one click (not across a change of the storage classes in `wrangler.jsonc`).

The owner owns everything it needs: the repository, the Cloudflare account, the master key (`TachTach` > keep it safe: without it the stored school data can not be read), and the key that signs the stick app. **That app key is a throwaway test key today; the real app gets one that the owner keeps.** Another key means removing the app from a stick and setting it up again.
