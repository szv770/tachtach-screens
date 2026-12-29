import { photoIds, photoUrl } from '../../shared/shiurim.js';

/**
 * The page's side of a TV's own copy (cloud version only; the worker: cloud/native/tv-sw/sw.js, its rules are there).
 * Asked for only when the school's answer says that this is a TV with a good pass, so never by the admin, its preview or the live view.
 */
const SCOPES = ['/screen', '/tv']; // the two addresses a TV opens
const EVERY_MS = 60 * 60_000; // when nothing changed
const AGAIN_MS = 5 * 60_000; // at most this often

const works = () => typeof navigator !== 'undefined' && 'serviceWorker' in navigator && 'caches' in window;

/** What the state says the screen will show: { answers, files }. Pictures that stand in it as an address, pages of a PDF among them, speakers' photos, uploaded fonts. */
export function whatToKeep(state) {
  const files = new Set(); const answers = new Set(['/api/kiddush-levana/shown']);
  const walk = (v, key) => {
    if (typeof v === 'string') { if (v.startsWith('/uploads/')) files.add(v); return; }
    if (Array.isArray(v)) { for (const x of v) walk(x, key); return; }
    if (!v || typeof v !== 'object' || v.archivedAt || (key === 'slides' && v.enabled === false)) return; // not on the screen
    if (v.type === 'GOOGLE_PHOTOS_SLIDE' && v.googleAlbumId) answers.add(`/api/google-album/${v.googleAlbumId}/photos`);
    if (v.type === 'RSS_SLIDE' && v.rssFeedId) answers.add(`/api/rss/cache/${v.rssFeedId}`);
    for (const [k, x] of Object.entries(v)) if (k !== 'videoUrl') walk(x, k);
  };
  for (const k of ['slides', 'announcements', 'settings', 'menu', 'occasions', 'dailyWords', 'dailyStories', 'dailyLetters', 'customDays']) walk(state?.[k], k);
  for (const id of photoIds(state?.shiurim)) files.add(photoUrl(id));
  for (const f of state?.fonts || []) if (f?.filename) files.add(`/fonts/${encodeURIComponent(f.filename)}`);
  return { answers: [...answers], files: [...files] };
}

let last = { key: '', at: -Infinity }; let sent = null; let running = false; let off = false;
/** Called with every live answer of /api/state. */
export async function keepCopy(r, state) {
  if (off || running || r.headers.get('x-tt-tv') !== '1' || !works()) return;
  const list = whatToKeep(state); const key = JSON.stringify(list); const ago = performance.now() - last.at;
  if (ago < AGAIN_MS || (key === last.key && ago < EVERY_MS)) return;
  running = true; last = { key, at: performance.now() };
  try {
    navigator.storage?.persist?.().catch(() => {}); // "do not throw this away when the stick gets full"; Android may say no
    for (const scope of SCOPES) { // one after the other: the second finds the files the first one brought
      const reg = await navigator.serviceWorker.register('/tv-sw.js', { scope, updateViaCache: 'none' });
      if (reg.active) reg.update().catch(() => {}); // a new version of the program, when there is one
      await settled(reg.installing || reg.waiting);
      if (scope === '/screen') { if (!sent) navigator.serviceWorker.addEventListener('message', more); sent = list; reg.active?.postMessage({ tachtach: 'keep', ...list }); }
    }
  } catch (e) { console.warn('[copy]', e?.message); last.at = performance.now() - EVERY_MS + AGAIN_MS; } finally { running = false; }
}
/** The worker copies in turns, slowly; it says when it wants to go on (cloud/native/tv-sw/sw.js). */
function more(e) { if (e.data?.tachtach === 'more') setTimeout(() => { if (!off) e.source?.postMessage({ tachtach: 'keep', ...sent }); }, e.data.wait); }
const settled = (w) => (!w || ['activated', 'redundant'].includes(w.state) ? null : new Promise((f) => { w.addEventListener('statechange', () => { if (['activated', 'redundant'].includes(w.state)) f(); }); setTimeout(f, 120_000); }));

/** This TV was disconnected in the admin: nothing of the school stays on it. */
export async function wipeCopy() {
  off = true;
  if (!works()) return;
  try {
    for (const reg of await navigator.serviceWorker.getRegistrations()) {
      if (!SCOPES.includes(new URL(reg.scope).pathname)) continue;
      reg.active?.postMessage({ tachtach: 'wipe' }); await reg.unregister();
    }
    for (const n of await caches.keys()) if (n.startsWith('tt-tv-')) await caches.delete(n);
  } catch (e) { console.warn('[copy]', e?.message); }
}
