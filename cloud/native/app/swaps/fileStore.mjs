/**
 * Instead of src/server/fileStore.js: the bytes lie in a private bucket (src/files.mjs), and a small document per area, or per Google
 * album, says what there is: { "<name>": [bytes, written at, width, height] }. So a list costs nothing, and a nap forgets nothing.
 * Order: a file is in the bucket before the list knows it, and leaves the bucket before the list forgets it. What a crash in between
 * leaves behind is found by sweep(), once a day.
 */
import fs from 'node:fs';
import { dataDir, dataPath } from '../../../../src/server/dataDir.js';
import { readJSON, updateJSON, SKIP } from '../../../../src/server/storage.js';
import { forgetDocument } from '../../../../src/server/cloudStore.js';

const bucket = __host.files;
/** Room per school, own videos not counted. The first 10 GB of the whole account cost nothing, every GB after that does. */
export const LIMIT = 5e9;
const DAY = 86_400_000;
export const AREAS = Object.freeze(['uploads', 'fonts', 'google-photos']);

const known = (area) => { if (!AREAS.includes(area)) throw new Error('not a file area'); };
/** "google-photos", "<album>/<file>" -> the document of that album and the name in it. */
const place = (area, name) => {
  known(area);
  if (area !== 'google-photos') return { doc: `files-${area}.json`, folder: '', key: String(name) };
  const [folder, key, more] = String(name).split('/');
  if (!folder || !key || more !== undefined) throw new Error('not a file name');
  return { doc: albumDoc(folder), folder, key };
};
const albumDoc = (folder) => { if (!/^[A-Za-z0-9_-][A-Za-z0-9._-]{0,150}$/.test(folder) || folder.includes('..')) throw new Error('not a folder name'); return `files-album-${folder}.json`; };
const ALBUM = /^files-album-(.+)\.json$/;
const read = async (doc) => (await readJSON(doc)) ?? {};
const has1 = (index, key) => Object.hasOwn(index, key);

let used = null; // bytes of all areas together
const sum = (index) => Object.values(index).reduce((n, f) => n + f[0], 0);
async function usedBytes() {
  if (used === null) { let n = 0; for (const a of AREAS) n += (await usage(a)).bytes; used ??= n; }
  return used;
}
/** Throws what the person reads when `bytes` more do not fit. */
export async function mustFit(bytes) {
  if (await usedBytes() + bytes > LIMIT) throw Object.assign(new Error('There is no room for more pictures and videos. Delete what you no longer show under Media.'), { clientSafe: true, status: 507 });
}
async function change(doc, fn) {
  await usedBytes(); let diff = 0;
  await updateJSON(doc, (index) => { const was = sum(index); const next = fn(index); if (next === SKIP) return SKIP; diff = sum(next) - was; return next; }, () => ({}));
  used += diff;
}

/** Writes down files that are in the bucket already (cloudUploads.mjs: the big ones pass this app by). */
export async function note(area, files) {
  const docs = new Map(); const at = Date.now();
  for (const f of files) { const { doc, key } = place(area, f.name); if (!docs.has(doc)) docs.set(doc, []); docs.get(doc).push([key, [f.bytes, at, ...(f.width ? [f.width, f.height] : [])]]); }
  for (const [doc, rows] of docs) await change(doc, (index) => ({ ...index, ...Object.fromEntries(rows) }));
}
export async function putAll(area, files) {
  await mustFit(files.reduce((n, f) => n + f.bytes.length, 0));
  const waiting = files.map((f) => { place(area, f.name); return f; });
  try {
    await Promise.all([1, 2, 3].map(async () => { for (let f = waiting.shift(); f; f = waiting.shift()) await bucket.put(area, f.name, f.bytes); }));
    await note(area, files.map((f) => ({ ...f, bytes: f.bytes.length })));
  } catch (e) { await bucket.remove(area, files.map((f) => f.name)).catch(() => {}); throw e; }
}
export const put = (area, name, bytes, size = {}) => putAll(area, [{ name, bytes, ...size }]);

export async function remove(area, names) {
  const all = [].concat(names); if (!all.length) return;
  const docs = new Map();
  for (const n of all) { const { doc, key } = place(area, n); if (!docs.has(doc)) docs.set(doc, []); docs.get(doc).push(key); }
  await bucket.remove(area, all);
  for (const [doc, keys] of docs) await change(doc, (index) => { if (!keys.some((k) => has1(index, k))) return SKIP; const next = { ...index }; for (const k of keys) delete next[k]; return next; });
}

export async function folders(area) {
  if (area !== 'google-photos') return [];
  return (await fs.promises.readdir(dataDir())).map((f) => ALBUM.exec(f)?.[1]).filter(Boolean); // every document is in this folder since the wake
}
async function indexes(area) {
  known(area);
  if (area !== 'google-photos') return [['', await read(`files-${area}.json`)]];
  return Promise.all((await folders(area)).map(async (f) => [`${f}/`, await read(albumDoc(f))]));
}
/** `folder`: only that album. */
export async function list(area, folder) {
  return (folder ? [[`${folder}/`, await read(albumDoc(folder))]] : await indexes(area)).flatMap(([base, index]) => Object.entries(index).map(([name, [bytes, at, width, height]]) => ({ name: base + name, bytes, at, ...(width ? { width, height } : {}) })));
}
export const names = async (area) => (await list(area)).map((f) => f.name);
export const has = async (area, name) => { const { doc, key } = place(area, name); return has1(await read(doc), key); };
export async function removeFolder(area, folder) {
  const doc = albumDoc(folder); const index = await read(doc); const freed = sum(index);
  await remove(area, Object.keys(index).map((n) => `${folder}/${n}`));
  await fs.promises.rm(dataPath(doc), { force: true }); await fs.promises.rm(`${dataPath(doc)}.bak`, { force: true });
  await forgetDocument(doc);
  return freed;
}

/** Says yes; the front door sends the file (src/files.mjs). Who may have it was decided before. */
export const serve = (area) => async (req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  let name; let file;
  try { name = decodeURIComponent(req.path.slice(1)); const { doc, key } = place(area, name); const index = await read(doc); file = has1(index, key) ? index[key] : null; } catch { return res.status(404).end(); }
  if (!file) return res.status(404).end();
  return res.set({ 'x-tt-file': `${area}/${name}`, 'x-tt-bytes': String(file[0]) }).status(204).end();
};

export async function usage(area = 'uploads') { const all = (await indexes(area)).map(([, i]) => i); return { bytes: all.reduce((n, i) => n + sum(i), 0), count: all.reduce((n, i) => n + Object.keys(i).length, 0) }; }
export async function space() { return { freeBytes: Math.max(0, LIMIT - await usedBytes()), totalBytes: LIMIT }; }

/** Before the first big file of a new school: an empty list, so that sweep() knows what nobody finished. Not when there are files already: then a list is missing. */
export async function firstList(area) {
  const doc = `files-${area}.json`;
  if (!fs.existsSync(dataPath(doc)) && !(await bucket.list(area)).files.length) await updateJSON(doc, (index) => index, () => ({}));
}
/** Files in the bucket that no list knows: an upload that was never finished, or a crash between two steps. Two days old at least. */
export async function sweep() {
  for (const area of AREAS) {
    const there = new Set(await names(area)); const lost = [];
    // No list at all although there are files: something is wrong with the list, not with the files. Photos of an album can be fetched again.
    const unsure = area !== 'google-photos' && !fs.existsSync(dataPath(`files-${area}.json`));
    for (let next; next !== null;) {
      const page = await bucket.list(area, next);
      for (const f of page.files) if (!there.has(f.name) && Date.now() - f.at > 2 * DAY) lost.push(f.name);
      next = page.next;
    }
    if (lost.length && unsure) console.error('[files] files without a list: nothing deleted');
    else if (lost.length) await bucket.remove(area, lost);
  }
}
