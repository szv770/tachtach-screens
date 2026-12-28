# TachTach inside a Cloudflare Worker (no server)

Step 1 of `docs/saas/NO-SERVER-PLAN.md`: the real app from `src/server`, one Durable Object with its own database per school.
**Runs on this computer only. Nothing here deploys, and no Cloudflare account is needed.** What is and is not proven: section 7 of the plan.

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
| `app/jobs.mjs` | The Pi's start-up job in named pieces: `runLocalSetup` (once per app version), `everyWake`, `refreshOutside` (for step 2's alarm; nothing calls it yet) |
| `app/swaps/` | What replaces a file or package that can not run there. Each says why in its first line |
| `src/schoolTime.mjs` | `Date` and `Intl` in the school's own time zone |
| `test/` | Made-up schools only. `lib.mjs` starts the engine; `harness-worker.mjs` and `app-entry.mjs` are test-only doors and are never in `out/worker.js` |

In `src/server` everything cloud-only hangs on `TACHTACH_CLOUD_NATIVE=1` (`src/server/cloudNative.js`). It is never set on a Pi or on Windows.

## Rules

- The app gets a fixed environment (`envFor` in `src/copy.mjs`), never the Worker's. A new variable is a decision.
- No timer longer than a minute, no `setInterval`, and no timer that keeps setting the next one (the sixth in a row is not started): they are swallowed. Work that has to happen later belongs in step 2's alarm. An endless `await sleep()` loop is NOT caught: never write one.
- The Worker's bindings (keys, databases, other schools) are given only to `src/school.mjs` and `src/front.mjs`. Keep `disallow_importable_env` in both wrangler files: without it any package could import them. Inside the app `self` and `globalThis` are its own object.
- All schools in one process share the built-in objects. Nothing can be added to `Object.prototype` and the like, but a package that is hostile on purpose could still change what is already there: vet every new package.
- Setting up a school is all or nothing (`provision`), at most 32 MB in one call; a bigger school needs the move tool of step 8.
- A document counts as saved only after `putDocument`. Files written any other way are gone after a nap, so such a route must be in `LATER` (`cloudNative.js`) until it has a home.
- Log lines leave the school as `[part]` only; the text can hold names.
- `req.socket` says nothing useful there: the address is always loopback or whatever `cf-connecting-ip` said, and `encrypted` follows `x-forwarded-proto`.
- Rebuild the pages (`npx vite build`) before testing by hand; old pages do not know the `__Host-` cookie. `test:cloud` does it for you.

## Known differences from the Pi

- Checked outside fetches (`app/swaps/safeFetch.mjs`) keep all rules on every hop, but can not be pinned to the address that was checked. A Worker has no private network to reach.
- There is no helper browser: sites that need one (some Chabad.org pages) must work with a plain fetch. To be looked at in step 2.
- The Health page still shows Pi rows (disk, certificate, watchdog).
