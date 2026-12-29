/**
 * Permanent storage for the cloud copy (docs/saas/CLOUDFLARE-PLAN.md CF2, first step).
 *
 * A Cloudflare Container has a disk that is EMPTY again after every restart. So in the cloud the data folder is only a
 * working copy: everything is restored from the store before the app starts, and every save goes to the store FIRST.
 * On the Pi / Windows none of this runs (TACHTACH_CLOUD_STORE is unset): cloudEnabled() is false and every call is a no-op.
 *
 * Rules:
 *  - A document (data/*.json) is in the store before the local file changes. If the store refuses, the save FAILS and the
 *    person sees an error: never "saved" for something a restart would lose.
 *  - Uploads and fonts are pushed before the document that points at them.
 *  - Caches (photos, feeds, data pack) are swept every 30 s and on shutdown.
 *  - restore() either brings everything back or throws; the app must not start on half its data (cloud/start.mjs).
 * The address is a private hostname only the container can reach (cloud/worker.mjs); it also picks the organisation.
 */
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { dataDir } from './dataDir.js';
import { SECRET_FILES, SECRET_FILE_MODE } from './dataPerms.js';

const EAGER = ['uploads', 'fonts'];
const LAZY = ['google-photos', 'rss-cache', 'legacy', 'pack'];
const SWEEP_MS = 30_000;
const TRIES = 4;

const base = () => (process.env.TACHTACH_CLOUD_STORE || '').replace(/\/$/, '');
export const cloudEnabled = () => base() !== '';

const urlOf = (key) => `${base()}/v1/o/${key.split('/').map(encodeURIComponent).join('/')}`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(url, opts = {}, { okMissing = false } = {}) {
  let last;
  for (let i = 0; i < TRIES; i += 1) {
    if (i) await wait(150 * 2 ** i);
    try {
      const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(30_000) });
      if (res.ok) return res;
      if (okMissing && res.status === 404) return null;
      last = new Error(`cloud store answered ${res.status}`);
      if (res.status >= 400 && res.status < 500 && res.status !== 429) break; // our mistake: trying again will not help
    } catch (e) { last = e; }
  }
  throw new Error(`Could not reach permanent storage: ${last?.message || 'unknown error'}`);
}

const put = (key, body) => call(urlOf(key), { method: 'PUT', body });
const del = (key) => call(urlOf(key), { method: 'DELETE' }, { okMissing: true });

const known = new Map(); // blob key -> "mtime:size" as last stored
const tag = (st) => `${st.mtimeMs}:${st.size}`;

async function walk(rel, out) {
  let list;
  try { list = await readdir(path.join(dataDir(), rel), { withFileTypes: true }); } catch (e) { if (e.code === 'ENOENT') return; throw e; }
  for (const d of list) {
    const key = `${rel}/${d.name}`;
    if (d.isDirectory()) await walk(key, out);
    else if (d.isFile() && !/\.(tmp|bak)$/.test(d.name) && !d.name.startsWith('.')) out.add(key);
  }
}

let chain = Promise.resolve();
function serial(fn) { const p = chain.then(fn, fn); chain = p.catch(() => {}); return p; }

async function sync(areas, { deletes }) {
  const found = new Set();
  for (const a of areas) await walk(a, found);
  for (const key of found) {
    const file = path.join(dataDir(), key);
    let st; let body;
    try { st = await stat(file); if (known.get(key) === tag(st)) continue; body = await readFile(file); } catch (e) { if (e.code === 'ENOENT') continue; throw e; }
    await put(key, body);
    known.set(key, tag(st)); // the stat from BEFORE the read: a file still being written is sent again next time
  }
  if (!deletes) return;
  for (const key of [...known.keys()]) {
    if (areas.includes(key.split('/')[0]) && !found.has(key)) { await del(key); known.delete(key); }
  }
}

/** Called by storage.js inside the file's lock, before the local file is replaced. */
export async function storeDocument(filename, json) {
  if (!cloudEnabled()) return;
  await serial(() => sync(EAGER, { deletes: false }));
  await put(filename, json);
}

/** Push every changed picture / font / cache file and forget the removed ones. */
export const sweep = () => (cloudEnabled() ? serial(() => sync([...EAGER, ...LAZY], { deletes: true })) : Promise.resolve());

/** Documents near the size limit, for the Health page: only the Cloudflare Worker version has one (cloud/native swaps this file). */
export const largeDocuments = () => [];
export const storageUsed = () => null;
export const timedWork = async () => null;

/** Forget one deleted file at once: only the Cloudflare Worker version needs it (the container's sweep does it). */
export const forgetDocument = async () => {};
/** True only there: the file next to the app is a copy in memory, so it needs no .bak and no fsync (storage.js). */
export const storeIsTheOnlyCopy = () => false;

export function startSweeping() {
  const t = setInterval(() => sweep().catch((e) => console.error('[cloud-store] sweep failed:', e.message)), SWEEP_MS);
  t.unref?.();
  return () => clearInterval(t);
}

const safeKey = (k) => typeof k === 'string' && k.length < 400 && k.split('/').every((s) => s && s !== '.' && s !== '..' && !/[\\\0]/.test(s));

/** Bring everything back. Returns the number of files; throws when anything is missing. */
export async function restore() {
  const { objects } = await (await call(`${base()}/v1/list`)).json();
  if (!Array.isArray(objects)) throw new Error('cloud store sent no list');
  const queue = [...objects];
  const worker = async () => {
    for (let o = queue.shift(); o; o = queue.shift()) {
      if (!safeKey(o.key)) throw new Error('cloud store sent a bad name');
      const body = Buffer.from(await (await call(urlOf(o.key))).arrayBuffer());
      if (/^[^/]+\.json$/.test(o.key)) JSON.parse(body.toString('utf-8')); // a damaged document must stop the start, not surface later
      const file = path.join(dataDir(), o.key);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, body, SECRET_FILES.includes(o.key) ? { mode: SECRET_FILE_MODE } : undefined);
      if (o.key.includes('/')) known.set(o.key, tag(await stat(file)));
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  return objects.length;
}
