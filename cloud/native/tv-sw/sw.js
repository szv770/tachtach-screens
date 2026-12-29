/**
 * The TV's own copy (cloud version only, served as /tv-sw.js, built by build.mjs): with it a paired TV goes on, and comes up after a power
 * cut, while the internet or Cloudflare is away. The page asks for it only when the school says "you are a TV" (src/screen/tvCopy.js), for
 * the two addresses a TV opens: /screen and /tv. The admin has its own worker (/admin/), the live view has none.
 *
 *   tt-tv-app-<build>   the program of ONE version, all files or none: the page never runs on a mix of two
 *   tt-tv-data          the last good answers (state, albums, feeds). Asked for again every time; the copy only when no answer comes
 *   tt-tv-media         pictures, uploaded fonts, album photos; at most LIMIT, what was not used for the longest time goes first
 *
 * Online always wins. A copy is marked (x-tt-saved), so the page knows how old it is (src/shared/serverClock.js, offlineDay.js).
 * "No answer" is: no connection, a server error, too many requests, or nothing within the time below. 401, 403 and 404 are answers and go
 * through. A /screen that sends the TV to the welcome page means its pass is gone: then every copy is wiped.
 * Never kept: the private video link, videos, anything that is not in the lists below.
 *
 * Plain service worker and Cache API, no newer features: Android WebView and Chrome have had both for many years.
 */
import { DATA, mayKeep, overLimit, LIMIT, BIGGEST, PREFETCH_TO } from './rules.js';

const APP = `tt-tv-app-${__BUILD__}`;
const FILES = __FILES__; // [address, ...] of this version
const DONE = '/__done'; const STAMP = '/__stamp'; const INDEX = '/__index';
const DATA_BOX = 'tt-tv-data'; const MEDIA_BOX = 'tt-tv-media';
const PAGE_MS = 10_000; const ANSWER_MS = 8000; const FILE_MS = 15_000; const DOWN_MS = 30_000; const SOON_MS = 3000;
const GAP_MS = 400; const TURN_MS = 2 * 60_000; // bringing things ahead
const hashed = (path) => path.startsWith('/assets/');

let downUntil = 0; // the network just failed: not every file waits for it again
let lastText = null; // the state as it lies in the box: written again only when it changed (a stick's memory wears out)

/** fetch with a time limit. */
function ask(request, ms, o) {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), ms);
  return fetch(request, { ...o, signal: c.signal }).then((r) => { downUntil = 0; return r; }, (e) => { downUntil = Date.now() + DOWN_MS; throw e; }).finally(() => clearTimeout(t));
}
const noAnswer = (r) => r.type !== 'opaqueredirect' && (r.status >= 500 || r.status === 429);
const gone = () => new Response('', { status: 504, statusText: 'No connection' });

// ── the program ─────────────────────────────────────────────────────────────
const complete = async (name) => !!(await (await caches.open(name)).match(DONE));

async function fetchProgram() {
  const box = await caches.open(APP);
  const page = await fetch('/screen', { credentials: 'same-origin', cache: 'no-store', redirect: 'manual' });
  // Another version was put online between this file and that page: the next look gets the pair that belongs together.
  if (!page.ok || !(await page.clone().text()).includes(`data-build="${__BUILD__}"`)) throw new Error('the page is not of this version');
  await box.put('/screen', page);
  for (const f of FILES) {
    if (hashed(f) && await box.match(f)) continue;
    const r = await fetch(f, { cache: hashed(f) ? 'default' : 'no-cache' }); if (!r.ok) throw new Error(`${f}: ${r.status}`);
    await box.put(f, r);
  }
  await box.put(DONE, new Response(String(Date.now())));
}
async function keepProgram() {
  if (await complete(APP)) return;
  try { await fetchProgram(); } catch (e) {
    if (e?.name === 'QuotaExceededError') { await caches.delete(MEDIA_BOX); try { return await fetchProgram(); } catch { /* it really does not fit */ } }
    await caches.delete(APP); throw e; // not installed; the version before stays as it is
  }
}
/** A file of the program from the copy. Names with a hash say what is in them; the others only from the version that runs. */
async function programCopy(path) {
  const names = (await caches.keys()).filter((n) => n.startsWith('tt-tv-app-')).sort((a) => (a === APP ? -1 : 1));
  for (const n of names) if (await complete(n)) { const r = await (await caches.open(n)).match(path); if (r) return r; }
  return null;
}

self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(keepProgram()); });
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const n of await caches.keys()) if (n.startsWith('tt-tv-app-') && n !== APP) await caches.delete(n);
  await self.clients.claim();
})()));

/** This TV was disconnected: nothing of the school stays on it. */
async function wipe() {
  lastText = null; index = null;
  for (const n of await caches.keys()) if (n.startsWith('tt-tv-')) await caches.delete(n);
  await self.registration.unregister();
}

// ── the two pages ───────────────────────────────────────────────────────────
async function screenPage(request) {
  const r = await ask(request, PAGE_MS).catch(() => null);
  if (r?.type === 'opaqueredirect') await wipe();
  if (r && !noAnswer(r)) return r;
  return (await programCopy('/screen')) ?? r ?? Response.error();
}
/** Where the stick starts. With a pass the front door sends it on; the page itself means: no pass. */
async function startPage(request) {
  const r = await ask(request, PAGE_MS).catch(() => null);
  if (r?.ok) await wipe();
  if (r && !noAnswer(r)) return r;
  return (await programCopy('/screen')) ? Response.redirect('/screen', 302) : r ?? Response.error();
}

// ── the answers ─────────────────────────────────────────────────────────────
async function keepAnswer(path, r) {
  const at = Number(r.headers.get('x-tt-now')); const zone = r.headers.get('x-tt-zone') ?? ''; const text = await r.text(); const box = await caches.open(DATA_BOX);
  const json = (t, h = {}) => new Response(t, { headers: { 'content-type': 'application/json; charset=utf-8', ...h } });
  if (path !== '/api/state') { const had = await box.match(path); if (!had || await had.text() !== text) await put(box, path, () => json(text)); return; }
  if (!(at > 0)) return;
  if (lastText === null) lastText = await box.match(path).then((x) => (x ? x.text() : null));
  if (lastText !== text || !await box.match(path)) { if (!await put(box, path, () => json(text))) return; lastText = text; } // the old one stays, with its old time
  await put(box, STAMP, () => json(JSON.stringify({ saved: at, device: Date.now(), zone })));
}
async function answerCopy(path) {
  const box = await caches.open(DATA_BOX); const r = await box.match(path); if (!r) return null;
  const s = await box.match(STAMP).then((x) => x?.json()).catch(() => null); if (!s) return null;
  return new Response(r.body, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-tt-saved': String(s.saved), 'x-tt-device': String(s.device), 'x-tt-zone': s.zone ?? '' } });
}
/** The admin's preview is the same page in a frame: it never gets the copy. */
const forPreview = async (e) => { const c = e.clientId ? await self.clients.get(e.clientId).catch(() => null) : null; return !!c && /[?&]preview/.test(new URL(c.url).search); };
async function answer(e, path) {
  const r = await ask(e.request, Date.now() < downUntil ? SOON_MS : ANSWER_MS).catch(() => null);
  if (!r || noAnswer(r)) return (!await forPreview(e) && await answerCopy(path)) || r || gone();
  // Only what a TV is given: the same browser signed in as a person gets another state.
  if (r.ok && (path !== '/api/state' || r.headers.get('x-tt-tv') === '1')) e.waitUntil(keepAnswer(path, r.clone()).catch(() => {}));
  else if (r.status === 404 && path !== '/api/state') e.waitUntil(caches.open(DATA_BOX).then((b) => b.delete(path)));
  return r;
}

// ── pictures and fonts ──────────────────────────────────────────────────────
let index = null; // address -> [bytes, day of last use]
let chain = Promise.resolve();
const inTurn = (fn) => (chain = chain.then(fn, fn));
const today = () => Math.floor(Date.now() / 864e5);
const media = () => caches.open(MEDIA_BOX);
async function readIndex() {
  if (index) return index;
  const r = await (await media()).match(INDEX); index = (r && await r.json().catch(() => null)) || {};
  return index;
}
const writeIndex = async () => (await media()).put(INDEX, new Response(JSON.stringify(index)));
async function drop(urls) { const box = await media(); for (const u of urls) { await box.delete(u); delete index[u]; } }

/** Puts it in the box; when the stick is full, old pictures make room, and at last all of them. False: it does not fit. */
async function put(box, key, make) {
  for (let turn = 0; ; turn++) {
    try { await box.put(key, make()); return true; } catch (e) {
      if (e?.name !== 'QuotaExceededError' || turn > 3) return false;
      await readIndex(); const all = Object.values(index).reduce((n, [b]) => n + b, 0);
      if (!all) return false;
      await drop(turn < 3 ? overLimit(index, all * 0.6, today()) : Object.keys(index)); await writeIndex().catch(() => {});
    }
  }
}
const keepFile = (url, r) => inTurn(async () => {
  const blob = await r.blob(); if (!blob.size || blob.size > BIGGEST) return;
  await readIndex(); const headers = {}; for (const h of ['content-type', 'content-security-policy', 'x-content-type-options', 'access-control-allow-origin']) if (r.headers.has(h)) headers[h] = r.headers.get(h);
  if (!await put(await media(), url, () => new Response(blob, { headers }))) return;
  index[url] = [blob.size, today()];
  await drop(overLimit(index, LIMIT, today())); await writeIndex();
});
const used = (url) => inTurn(async () => { await readIndex(); if (index[url] && index[url][1] !== today()) { index[url][1] = today(); await writeIndex(); } });
const fileCopy = async (url) => { const r = await (await media()).match(url); return r ?? null; };

async function file(e, url, outside) {
  const known = (await readIndex())[url];
  if (known && Date.now() < downUntil) { const c = await fileCopy(url); if (c) { e.waitUntil(used(url)); return c; } }
  const r = await ask(outside ? url : e.request, FILE_MS, outside ? { mode: 'cors', credentials: 'omit' } : undefined).catch(() => null);
  if (r && !noAnswer(r)) {
    if (r.status === 200) e.waitUntil(known ? used(url) : keepFile(url, r.clone()).catch(() => {}));
    else if (r.status === 404) e.waitUntil(inTurn(async () => { await readIndex(); if (index[url]) { await drop([url]); await writeIndex(); } }));
    return r;
  }
  const c = await fileCopy(url); if (c) e.waitUntil(used(url));
  return c ?? r ?? gone();
}

/**
 * Brings what the page will show later today or tomorrow, slowly, one after the other, and stops at the first sign of trouble. A browser
 * ends a worker that is busy for five minutes, so it works in turns: the answer is after how many ms the page should send the list again
 * (src/screen/lib/tvCopy.js), null = done, or trouble. "Too many requests" is no trouble: go on when the door says so.
 */
let bringing = false; let again = false;
const tried = new Set(); // in this round: what did not get into the box is not fetched again at every turn
async function bring(list) {
  if (bringing) { again = true; return null; } // a newer list: the page sends it once more after this turn
  bringing = true; again = false; let wait = null;
  try { wait = await bringSome(list); } catch { /* the next time */ } finally { bringing = false; }
  if (again) wait ??= 0;
  if (wait === null) tried.clear();
  return wait;
}
const waitFor = (r) => (r.status === 429 ? Math.min(300, Math.max(1, Number(r.headers.get('retry-after')) || 60)) * 1000 : null);
async function bringSome({ answers = [], files = [] }) {
  const end = performance.now() + TURN_MS;
  if (!await (await caches.open(DATA_BOX)).match(STAMP)) { // the page asked for its state before this worker was there, and does so again only in minutes
    const r = await ask('/api/state', ANSWER_MS); if (r.ok && r.headers.get('x-tt-tv') === '1') await keepAnswer('/api/state', r);
  }
  const want = new Set(files.filter((u) => typeof u === 'string' && mayKeep(u)));
  for (const path of answers) {
    if (typeof path !== 'string' || !DATA.test(path)) continue;
    const r = await ask(path, ANSWER_MS); if (noAnswer(r)) return waitFor(r); if (!r.ok) continue;
    const list = await r.clone().json().catch(() => null); await keepAnswer(path, r);
    if (Array.isArray(list)) for (const p of list) for (const u of [p?.url, p?.blurUrl]) if (typeof u === 'string' && mayKeep(u)) want.add(u);
  }
  await readIndex();
  for (const u of want) {
    if (index[u]) { await used(u); continue; }
    if (tried.has(u)) continue;
    if (performance.now() > end) return 0;
    if (Object.values(index).reduce((n, [b]) => n + b, 0) > LIMIT * PREFETCH_TO) return null;
    const q = await self.navigator.storage?.estimate?.().catch(() => null); if (q?.quota && q.usage > q.quota * PREFETCH_TO) return null;
    const r = await ask(u, FILE_MS * 4); if (noAnswer(r)) return waitFor(r);
    tried.add(u); if (r.status === 200) await keepFile(u, r);
    await new Promise((f) => setTimeout(f, GAP_MS));
  }
  return null;
}
self.addEventListener('message', (e) => {
  if (!e.source?.url || new URL(e.source.url).pathname !== '/screen') return;
  if (e.data?.tachtach === 'wipe') e.waitUntil(wipe());
  // The program first: the browser may have thrown it away, or the stick was full when this worker came.
  if (e.data?.tachtach === 'keep') e.waitUntil(keepProgram().catch(() => {}).then(() => bring(e.data)).then((wait) => { if (wait !== null) e.source.postMessage({ tachtach: 'more', wait }); }));
});

// ── which is which ──────────────────────────────────────────────────────────
const FONTS_OUTSIDE = ['https://fonts.googleapis.com', 'https://fonts.gstatic.com'];
const program = new Set(FILES);
self.addEventListener('fetch', (e) => {
  const r = e.request; if (r.method !== 'GET' || r.headers.has('range') || r.destination === 'video' || r.destination === 'audio') return;
  const url = new URL(r.url);
  if (FONTS_OUTSIDE.includes(url.origin)) { e.respondWith(file(e, r.url, true)); return; }
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;
  if (r.mode === 'navigate') {
    if (r.destination === 'iframe') return;
    if (path === '/screen' && !/[?&]preview/.test(url.search)) e.respondWith(screenPage(r));
    else if (path === '/tv') e.respondWith(startPage(r));
    return;
  }
  if (program.has(path)) e.respondWith(programFile(r, path));
  else if (DATA.test(path) || path === '/api/state') { if (!url.search) e.respondWith(answer(e, path)); }
  else if (mayKeep(path)) e.respondWith(file(e, r.url.replace(self.location.origin, '')));
});
async function programFile(request, path) {
  if (hashed(path) || Date.now() < downUntil) { const c = await programCopy(path); if (c) return c; }
  if (hashed(path)) return fetch(request);
  const r = await ask(request, FILE_MS).catch(() => null);
  return r && !noAnswer(r) ? r : (await programCopy(path)) ?? r ?? gone();
}
