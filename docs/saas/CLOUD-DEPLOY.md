# The cloud copy on Cloudflare: what is built and how to deploy it (CF2, first step, 2026-12-28)

**Plan B since 2026-12-28.** The owner does not want the always-on cost; the first choice is now `NO-SERVER-PLAN.md`.

Status: **built and tested locally in Docker, never deployed.** The Pi does not use any of it (`TACHTACH_CLOUD_STORE` is unset there).

| Piece | File | Job |
|---|---|---|
| Store client | `src/server/cloudStore.js` | Every `writeJSON`/`updateJSON` goes to the store BEFORE the local file; uploads and fonts first; caches swept every 30 s and on SIGTERM; `restore()` at start |
| Start | `cloud/start.mjs` | Restore everything, then run `server.js`. Refuses to start on an empty / unreachable / damaged store |
| Store handler | `cloud/gateway.mjs` | R2 behind a private hostname; documents AES-GCM encrypted with `DATA_KEY`, bound to org + name; previous version of each document once a day under `history/` |
| Front door | `cloud/worker.mjs` | One Durable Object + one container per school (never two writers); replaces forwarded headers; checks the app every minute |
| Package | `cloud/Dockerfile`, `.dockerignore` (allow-list: `data/` can not get in), `cloud/wrangler.jsonc` | `basic` instance: 1/4 CPU, 1 GiB |

Measured with those limits: up in 7 s, 80-90 MB in use, chazan PDF fine. `kill -9` right after posting: message, login and picture all came back. Store down: the save fails with an error.
Not encrypted by us: pictures, fonts and photo caches (R2's own at-rest encryption only). An upload alone still answers 201 while the store is down; the slide that would use it then fails to save.

## Deploy (needs the owner's OK: it creates billable things)
1. `wrangler r2 bucket create tachtach-cloud-test`, plus a 30-day expiry lifecycle rule on the prefix `history/`.
2. `wrangler secret put DATA_KEY` = `openssl rand -base64 32`. **Keep a copy in a password manager: without it the saved documents are unreadable.**
3. Put a school's files in the store (made-up data first; the seeding script is not written yet).
4. `wrangler deploy -c cloud/wrangler.jsonc`.

Cost, always on (prices read 2026-12-28): about $6.35 memory + $0.70 disk + $1-2 CPU a month per school on `basic`, on top of the $5 Workers Paid plan.

## Next
1. Seeding script + test deploy with made-up data.
2. TV pairing: `/play` shows a code, an admin types it, the TV gets its own revocable token (`/screen`, `/stream`, `kioskGate`, video link are loopback-only today, so NO TV can open the cloud screen yet).
3. Offline copy on the TV (service worker), then the Pi's Chromium pointed at the cloud with the old local server kept as the fallback.
4. Move the real data (names included: owner OK needed first), Pi copy kept for 2 weeks.
