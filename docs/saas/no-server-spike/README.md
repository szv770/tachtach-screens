# No-server spike: the tested pieces (2026-12-28)

Throwaway experiment code kept because it proves the plan in `../NO-SERVER-PLAN.md`. **Not used by the app, not built, not deployed.** All data in it is made up.
The scripts have this machine's scratch paths written in (`S=...`): change them before running again (needs esbuild and wrangler, run locally only).

| File | What it proves / is a starting point for |
|---|---|
| `tzdate.mjs`, `tzcheck.mjs` | A `Date` that follows the school's time zone on a UTC machine; compared with real Node in 5 zones, 0 differences |
| `nodefetch.mjs`, `safeFetch.mjs` | Outside fetches that work in Workers (compressed feeds; private addresses still refused on every redirect hop) |
| `executor.mjs` | The AI connector calling the app inside the same process instead of over 127.0.0.1 |
| `build-inst.mjs`, `inst-entry.mjs`, `cloudStore2.mjs` | The whole real app bundled as a function, so every school and every wake gets its own copy |
| `inst.mjs`, `inst-worker.mjs`, `wrangler.inst.jsonc` | Six schools in one process: time zones right, no message or login crosses over, naps keep data |
| `nap1.mjs`, `nap-worker.mjs`, `wrangler.nap1.jsonc` | Eight schools, three naps: memory flat when the old copy is closed on wake; video upload and seek through R2 |
| `probe2*.mjs`, `build-probe2.mjs` | First probe: fetches, AI tool call, document size limit, WebSocket push, alarm |
