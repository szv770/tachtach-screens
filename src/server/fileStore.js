/**
 * Where uploaded files lie: pictures, logo, speaker photos, GIFs and small videos (`uploads`), fonts (`fonts`), the photos of Google
 * albums (`google-photos`, names "<album>/<file>"). On this machine they are plain files in the data folder. The cloud version replaces
 * this module (cloud/native/app/swaps/fileStore.mjs): there they are in a private bucket, and a small document says what there is.
 * A file never changes once it is written: a new picture gets a new name.
 *
 *   put(area, name, bytes, { width, height })     one file          putAll(area, [{ name, bytes, width, height }])   many, in one go
 *   remove(area, names)                           a name or a list; what is not there is fine
 *   list(area, folder?)  [{ name, bytes, at, width?, height? }], at = when it was written (ms); names(area), has(area, name)
 *   folders(area), removeFolder(area, folder)     for google-photos
 *   serve(area)    the middleware that hands them out (who may have them is decided before it: app.js)
 *   usage(area)    { bytes, count };  space()  { freeBytes, totalBytes } or null;  sweep()  only the cloud needs it
 */
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { dataDir, dataPath } from './dataDir.js';

export const AREAS = Object.freeze(['uploads', 'fonts', 'google-photos']);
/** Names are made by the server; this is the second lock on the door. A name somebody gave a file by hand may be odd, but it never leaves the folder. */
const plain = (p) => p !== '' && p !== '.' && p !== '..' && !/[\\/\0]/.test(p);
const dir = (area) => { if (!AREAS.includes(area)) throw new Error('not a file area'); return dataPath(area); };
const file = (area, name) => { const parts = String(name).split('/'); if (parts.length !== (area === 'google-photos' ? 2 : 1) || !parts.every(plain)) throw new Error('not a file name'); return path.join(dir(area), ...parts); };
const { mkdir, readdir, rmdir, stat, statfs, unlink, writeFile } = fs.promises;

export async function putAll(area, files) {
  for (const f of files) { const to = file(area, f.name); await mkdir(path.dirname(to), { recursive: true }); await writeFile(to, f.bytes); }
}
export const put = (area, name, bytes, size = {}) => putAll(area, [{ name, bytes, ...size }]);

const gone = (e) => { if (e.code !== 'ENOENT') throw e; };
/** Tries them all; then says so when one could not be deleted. */
export async function remove(area, names) {
  let bad = null;
  for (const n of [].concat(names)) { try { await unlink(file(area, n)).catch(gone); } catch (e) { bad ??= e; } }
  if (bad) throw bad;
}

export async function names(area) {
  const inside = async (d, base) => (await readdir(d, { withFileTypes: true }).catch((e) => { gone(e); return []; })).flatMap((e) => (e.isFile() ? [`${base}${e.name}`] : []));
  if (area !== 'google-photos') return inside(dir(area), '');
  return (await Promise.all((await folders(area)).map((f) => inside(path.join(dir(area), f), `${f}/`)))).flat();
}
export async function list(area, folder) {
  const out = [];
  for (const name of (await names(area)).filter((n) => !folder || n.startsWith(`${folder}/`))) {
    try { const s = await stat(path.join(dir(area), name)); out.push({ name, bytes: s.size, at: s.mtimeMs }); } catch { /* gone meanwhile */ }
  }
  return out;
}
export const has = async (area, name) => fs.existsSync(file(area, name));

export async function folders(area) { return (await readdir(dir(area), { withFileTypes: true }).catch((e) => { gone(e); return []; })).filter((e) => e.isDirectory()).map((e) => e.name); }
/** Returns how many bytes that freed. */
export async function removeFolder(area, folder) {
  if (!plain(folder)) throw new Error('not a folder name');
  const d = path.join(dir(area), folder); let freed = 0;
  for (const f of await readdir(d)) { const p = path.join(d, f); freed += (await stat(p)).size; await unlink(p); }
  await rmdir(d);
  return freed;
}

const OPTIONS = {
  fonts: { maxAge: '30d', setHeaders: (res) => { res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Access-Control-Allow-Origin', '*'); } },
  // safe content-type restrictions
  uploads: { maxAge: '7d', setHeaders: (res) => { res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; media-src 'self'"); } },
  'google-photos': { maxAge: '1d', setHeaders: (res) => { res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'"); } },
};
export const serve = (area) => express.static(dir(area), OPTIONS[area]);

const memo = new Map();
/** Files are written once, so the folder's own modified time says when to look again (a Fix that clears files shows at once). */
export async function usage(area = 'uploads') {
  let mtime = null;
  try { mtime = (await stat(dir(area))).mtimeMs; } catch { /* no folder yet */ }
  const known = area === 'google-photos' ? null : memo.get(area);
  if (known && mtime !== null && known.mtime === mtime) return known.v;
  const v = { bytes: 0, count: 0 };
  for (const f of await list(area).catch(() => [])) { v.bytes += f.bytes; v.count++; }
  memo.set(area, { mtime, v });
  return v;
}
/** The room on this machine's disk. */
export async function space() {
  try { const s = await statfs(dataDir()); return { freeBytes: Number(s.bavail) * Number(s.bsize), totalBytes: Number(s.blocks) * Number(s.bsize) }; } catch { return null; }
}
export const sweep = async () => {};
