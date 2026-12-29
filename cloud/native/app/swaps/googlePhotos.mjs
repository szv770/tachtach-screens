/**
 * Instead of src/server/google-photos.js. Google itself makes the sizes (a photo's address ends in the size one wants), so no picture
 * program is needed; and instead of a timer there is one job per album in the alarm plan (../plan.mjs), which does a slice at a time.
 *
 * Kept per album, google-photos/<album>.json: the order of the photos, what is still to be fetched, how it went. A photo is an "entry":
 * the hash of its address, and when the page says it, the hash of Google's own number of the photo: "<20 hex>_<10 hex>". The files are
 * called after it (<entry>.jpg, <entry>-tiny.jpg), so the list of files alone says what is here: a slice that dies half way loses nothing.
 * Google sometimes gives a photo a new address, also after it was edited: the old file is shown until the new one has come.
 * Photos that came with a move (`old`) can not be fetched again when Google's page does not show them, so they only go when it is sure
 * that they left the album and everything that replaces them is here.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { baseUrl, fetchAlbumPlain, extractAlbumId, isProfilePicUrl, BROWSER_THRESHOLD } from '../../../../src/fetchers/google-photos.js';
import { safeFetch, resolvePublic } from './safeFetch.mjs';
import { isGooglePhotoHost } from '../../../../src/server/urlRules.js';
import { readPicture } from '../../../../src/shared/pictureFile.js';
import * as files from '../../../../src/server/fileStore.js';
import { readJSON, writeFileAtomic } from '../../../../src/server/storage.js';
import { forgetDocument } from '../../../../src/server/cloudStore.js';
import { broadcast } from '../../../../src/server/sse.js';
import { dataPath } from '../../../../src/server/dataDir.js';
import { clientError } from '../../../../src/server/safeError.js';
import { albumKey } from '../plan.mjs';
import { timeLeft } from '../outsideTime.mjs';

export { viewerAlbumDirs, viewerAlbumDirsCached, forgetViewerAlbumDirs, isUnsafeAlbumPath, VIEWER_DIRS_TTL_MS } from '../../../../src/server/google-photos.js?real';

const AREA = 'google-photos';
const MIN = 60_000;
/** Of one slice: photos, and photos held in memory together (at most 4 MB each). Each photo is two questions to Google and two files. */
const SLICE = 60; const GROUP = 6; const AT_ONCE = 3; const MOST_BYTES = 4_000_000;
const ENOUGH_MS = 10_000; // with less time than this left, no new group is started
const TRIES = 3; // a photo Google does not hand out is left for the next sync
const DOUBT_MS = 10 * MIN; // most of the album gone: believed when it still is after this long
const LIST_AGE = 60 * MIN; // addresses older than this are asked for again
const PAGE_BYTES = 8_000_000; // the page of an album; the Worker has 128 MB for everything
const DEFAULT_MOST = 1000;

const hash = (s, n) => crypto.createHash('sha256').update(s).digest('hex').slice(0, n);
const doc = (folder) => `${AREA}/${folder}.json`;
async function stateOf(folder) {
  let was = [];
  try { const st = JSON.parse(await fs.promises.readFile(dataPath(doc(folder)), 'utf8')); if (st.v === 1) return st; if (Array.isArray(st.photos)) was = st.photos.filter((p) => typeof p?.sourceUrl === 'string' && typeof p.filename === 'string' && !isProfilePicUrl(p.sourceUrl)); } catch { /* none yet */ }
  // `old`: photos that came with a move from the school's own computer, where they had other names: the hash of the address -> [file, width, height, and Google's number once the page told it].
  const old = Object.fromEntries(was.map((p) => [hash(baseUrl(p.sourceUrl), 20), [p.filename, p.width, p.height]]));
  return { v: 1, ...(was.length ? { old } : {}), key: null, status: 'new', photos: Object.keys(old), todo: null, found: 0, missed: 0, lastSync: null, listedAt: 0, doubt: null, error: null };
}
const most = (album) => { const n = Number(album.maxPhotos ?? DEFAULT_MOST); return n === 0 ? Infinity : n > 0 ? Math.floor(n) : DEFAULT_MOST; };

// ── What is here ────────────────────────────────────────────────────────────
const NAME = /^([0-9a-f]{20})(?:_([0-9a-f]{10}))?\.(?:jpg|png|webp)$/;
/** The files of an album: found by the photo's address, by Google's number, and the small ones by the name of the big one. */
async function filesOf(folder, st) {
  const byId = new Map(); const byNumber = new Map(); const tiny = new Map(); const all = [];
  for (const f of await files.list(AREA, folder)) {
    const name = f.name.slice(folder.length + 1); all.push(name);
    const small = /^(.+)-(?:tiny|blur)\.\w+$/.exec(name); if (small) { tiny.set(small[1], name); continue; }
    const [, id, number] = NAME.exec(name) ?? []; if (!id) continue;
    const base = name.slice(0, name.lastIndexOf('.')); const photo = { id: base, base, name, width: f.width, height: f.height };
    byId.set(id, photo); if (number) byNumber.set(number, photo);
  }
  const there = new Set(all);
  for (const [id, [name, width, height, number]] of Object.entries(st.old ?? {})) {
    if (!there.has(name) || byId.has(id)) continue;
    const photo = { id, base: name.slice(0, name.lastIndexOf('.')), name, width, height, moved: true, number };
    byId.set(id, photo); if (number && !byNumber.has(number)) byNumber.set(number, photo);
  }
  return { byId, byNumber, tiny, all };
}
/** The photos that can be shown now, in the order of the album. */
function shown(st, here) {
  const out = new Set();
  for (const e of st.photos) { const [id, number] = e.split('_'); const f = here.byId.get(id) ?? here.byNumber.get(number); if (f) out.add(f); }
  return [...out];
}
/** Deletes what the album does not show (any more). */
async function tidy(folder, st) {
  const here = await filesOf(folder, st); const keep = new Set(shown(st, here).flatMap((f) => [f.name, here.tiny.get(f.base)]));
  const old = here.all.filter((n) => !keep.has(n));
  if (old.length) await files.remove(AREA, old.map((n) => `${folder}/${n}`));
  return old.length;
}

// ── One slice of the work ───────────────────────────────────────────────────
class Gone extends Error {} // removed or switched off while we were at work
const albumNow = async (id) => ((await readJSON('google-albums.json')) ?? []).find((a) => a.id === id && a.enabled !== false);

/** Asks for the page of the album and works out what is new. Everything odd is an error, and then nothing is deleted. */
async function look(album, folder, st) {
  const { urls: seen, keys, finalUrl } = await fetchAlbumPlain(album.url, { maxBytes: PAGE_BYTES, withKeys: true });
  if (new URL(finalUrl).hostname !== 'photos.google.com') throw clientError('Google asked for a login. Make sure link sharing is enabled for this album.');
  const urls = seen.filter((u) => !isProfilePicUrl(u)); // the page also shows the faces of who shares it
  if (!urls.length) throw clientError('No photos found. The album may be empty, private, or the page format may have changed.');
  const all = urls.map((url) => ({ url, e: hash(url, 20) + (keys.has(url) ? `_${hash(keys.get(url), 10)}` : '') }));
  for (const { e } of all) { const [id, number] = e.split('_'); if (number && st.old?.[id]) st.old[id][3] = number; } // so it is known again when its address changes
  const here = await filesOf(folder, st); const have = shown(st, here);
  const there = new Set(all.flatMap(({ e }) => e.split('_')));
  const missing = have.filter((f) => ![...f.id.split('_'), f.number].some((part) => there.has(part)));
  const kept = all.slice(0, most(album)); const moved = missing.filter((f) => f.moved).map((f) => f.id);
  // Of a long album the page shows only the first part: a moved photo that is not on it may still be in the album, so it stays, after the others.
  const stay = urls.length >= BROWSER_THRESHOLD ? moved.slice(0, most(album) - kept.length) : [];
  const leaving = moved.slice(stay.length); // shown until all new ones are here
  const calm = new Set([...stay, ...(st.leaving ?? [])]); const lost = missing.filter((f) => !calm.has(f.id)).length;
  if (lost > 5 && lost > have.length / 2) {
    st.doubt ??= Date.now();
    if (Date.now() - st.doubt < DOUBT_MS) throw clientError(`Google shows ${all.length} photos now, and ${lost} of ours are not among them. Nothing is removed before this was checked again in a few minutes.`);
  }
  Object.assign(st, { doubt: null, listedAt: Date.now(), found: all.length, missed: 0, stay: stay.length, leaving, photos: [...kept.map((p) => p.e), ...stay, ...leaving], todo: kept.filter((p) => !here.byId.has(p.e.split('_')[0])).map((p) => [p.e, p.url, 0]) });
}

/** One size of a photo. `own` on the error: it is this photo's fault, not Google's or the network's. */
async function ask(url, resolve) {
  let r;
  try { r = await safeFetch(url, { timeoutMs: 10_000, maxBytes: MOST_BYTES, httpsOnly: true, allowHost: isGooglePhotoHost, resolve }); } catch (e) { if (/too large/.test(e.message)) return null; throw e; }
  if (!r.ok) throw Object.assign(new Error(`Google answered ${r.status}`), { own: r.status >= 400 && r.status < 500 && ![408, 429].includes(r.status) });
  const p = readPicture(r.body); // and without what the camera wrote into it
  return p && Math.max(p.width, p.height) <= 3840 ? p : null;
}
const EXT = { jpeg: 'jpg', png: 'png', webp: 'webp' };
async function photo(folder, [e, url], resolve) {
  // -rj asks for a JPEG: only for a moving picture, or one that is too heavy as it is
  const big = await ask(`${url}=w1920-h1080`, resolve) ?? await ask(`${url}=w1920-h1080-rj`, resolve);
  if (!big) throw Object.assign(new Error('not a picture'), { own: true });
  const small = await ask(`${url}=w64-h64`, resolve).catch(() => null); // without it the photo itself is the background
  const file = (p, more) => ({ name: `${folder}/${e}${more}.${EXT[p.type]}`, bytes: Buffer.from(p.clean), width: p.width, height: p.height }); // a copy: `clean` can hold on to more
  return [file(big, ''), ...(small ? [file(small, '-tiny')] : [])];
}

/** true = the album is up to date; 'more' = go on in a minute; false = it did not work, try again later (what is here stays). */
export async function syncSlice(album) {
  const folder = extractAlbumId(album.url); const st = await stateOf(folder); const key = albumKey(album);
  const save = async (more) => { if (!await albumNow(album.id)) throw new Gone(); Object.assign(st, more); await writeFileAtomic(dataPath(doc(folder)), JSON.stringify(st)); };
  let news = 0;
  try {
    const listed = st.todo && st.key === key && Date.now() - st.listedAt < LIST_AGE;
    await save({ status: 'syncing', key, error: null });
    if (!listed) { await look(album, folder, st); await save(); news += await tidy(folder, st); }

    const found = new Map(); // where Google's picture machine is: asked once per slice, not four times per photo
    const resolve = (host) => { if (!found.has(host)) found.set(host, resolvePublic(host).catch((e) => { found.delete(host); throw e; })); return found.get(host); };
    const { byId } = await filesOf(folder, st);
    let queue = st.todo.filter(([e]) => !byId.has(e.split('_')[0])); const again = []; let asked = 0; let trouble = null;
    do {
      const group = queue.slice(0, Math.min(GROUP, SLICE - asked)); queue = queue.slice(group.length); asked += group.length;
      const waiting = [...group]; const got = [];
      await Promise.all(Array.from({ length: AT_ONCE }, async () => {
        for (let p = waiting.shift(); p; p = waiting.shift()) {
          if (trouble) { again.push(p); continue; }
          try { got.push(...await photo(folder, p, resolve)); } catch (e) { if (!e.own) trouble = e; again.push([p[0], p[1], p[2] + (e.own ? 1 : 0)]); }
        }
      }));
      if (!await albumNow(album.id)) throw new Gone();
      if (got.length) { await files.putAll(AREA, got); news += got.length; }
    } while (queue.length && asked < SLICE && !trouble && timeLeft() > ENOUGH_MS);

    const todo = [...queue, ...again.filter((p) => p[2] < TRIES)];
    const missed = st.missed + again.length - again.filter((p) => p[2] < TRIES).length;
    if (st.leaving?.length && !todo.length && !missed) { const gone = new Set(st.leaving); st.photos = st.photos.filter((e) => !gone.has(e)); st.leaving = []; }
    news += await tidy(folder, st);
    if (trouble) { console.warn('[google-photos] fetching photos:', trouble.message); await save({ todo, missed, status: 'error', error: 'Google did not hand out all photos just now. The rest is fetched later, by itself.' }); return false; }
    if (todo.length) { await save({ todo, missed }); return 'more'; }
    if (!shown(st, await filesOf(folder, st)).length) throw clientError('Google did not hand out any photo of this album.');
    await save({ todo: null, missed, status: 'ready', lastSync: new Date().toISOString() });
    return true;
  } catch (e) {
    if (e instanceof Gone) return true;
    console.error('[google-photos] sync failed:', e.message);
    await save({ status: 'error', error: e.clientSafe || /^Album /.test(e.message) ? e.message : 'The album could not be fetched. It is tried again later, by itself.' }).catch(() => {});
    return false;
  } finally {
    if (!await albumNow(album.id)) await deleteAlbumCache(album.url);
    else if (news) broadcast('google-photos-update', { configId: album.id });
  }
}

// ── For the routes, as on the Pi ────────────────────────────────────────────
export async function deleteAlbumCache(albumUrl) {
  const folder = extractAlbumId(albumUrl);
  await files.removeFolder(AREA, folder);
  const file = dataPath(doc(folder));
  await fs.promises.mkdir(path.dirname(file), { recursive: true }); await fs.promises.rm(file, { force: true });
  await forgetDocument(doc(folder));
}

/** `note` is for the admin page: what a person should know that is no error. */
export async function getAlbumStatus(albumUrl) {
  const albumId = extractAlbumId(albumUrl); const st = await stateOf(albumId);
  const album = ((await readJSON('google-albums.json')) ?? []).find((a) => a.url && a.enabled !== false && extractAlbumId(a.url) === albumId);
  const photoCount = shown(st, await filesOf(albumId, st)).length;
  if (!album) return { status: 'not_synced', photoCount, albumId };
  const waiting = st.key !== albumKey(album); // new, or somebody pressed Sync: the alarm is about to ring
  const status = waiting ? 'syncing' : st.status; const note = [];
  if (status === 'syncing') note.push(st.todo && !waiting ? `${photoCount} of ${st.photos.length} photos are here. The rest comes by itself.` : 'Asking Google for the photos.');
  else {
    if (st.error && photoCount) note.push(`The ${photoCount} photos that are here stay on the screen.`);
    if (st.photos.length < st.found) note.push(`The album has ${st.found} photos; the first ${st.photos.length} are kept (Max photos to keep).`);
    if (st.missed) note.push(`${st.missed} ${st.missed === 1 ? 'photo' : 'photos'} could not be fetched. The next sync tries again.`);
    if (st.stay) note.push(`${st.stay} ${st.stay === 1 ? 'photo' : 'photos'} from before the move ${st.stay === 1 ? 'is' : 'are'} not on Google's page now. Of a long album it shows only the first part, so they are kept and come after the others. To take them away, remove the album here and add it again.`);
    if (st.found >= BROWSER_THRESHOLD) note.push(`Google's page showed ${st.found} photos. Of a very long album it shows only the first part here: if photos are missing, split it into two albums.`);
  }
  return { status, photoCount, lastSync: st.lastSync, error: waiting ? null : st.error, progress: st.todo ? { phase: 'downloading', done: photoCount, total: st.photos.length } : null, note: note.join(' ') || null, albumId };
}

/** No dominantColor: nobody here can look at pixels, and the screen has a calm colour of its own for the moment before a photo is there. */
export async function getAlbumPhotos(albumUrl) {
  const folder = extractAlbumId(albumUrl); const st = await stateOf(folder); const here = await filesOf(folder, st);
  return shown(st, here).map((f) => ({ id: f.id, url: `/${AREA}/${folder}/${f.name}`, blurUrl: here.tiny.has(f.base) ? `/${AREA}/${folder}/${here.tiny.get(f.base)}` : undefined, width: f.width, height: f.height }));
}

/** Nothing to start: a new or changed album is due by itself (albumKey in ../plan.mjs), and there are no timers. */
export const syncAlbum = async () => null;
export const startSyncTimer = () => {};
export const stopSyncTimer = () => {};
export const initGooglePhotosSync = async () => {};
