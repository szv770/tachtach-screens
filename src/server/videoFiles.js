/**
 * Where our own videos lie: data/videos/<id>.mp4 on this machine (<id>.part while one is coming in). The cloud version replaces this module
 * (cloud/native/app/swaps/videoFiles.mjs): there the front door moves the bytes between the browser and a private R2 bucket.
 * The id is made by the server (videoStore.js); a path never comes from a request.
 */
import fs from 'node:fs';
import path from 'node:path';
import { dataPath } from './dataDir.js';
import { VIDEO_ID, PART_BYTES, isMp4 } from '../shared/ownVideos.js';

const KEEP_FREE = 3e9; // the machine needs room for itself
const dir = () => dataPath('videos');
const file = (id, ext) => { if (!VIDEO_ID.test(String(id))) throw new Error('not a video id'); return path.join(dir(), `${id}.${ext}`); };

export const ready = () => true;
/** { free, limit }: how much more fits, and the whole room for videos. */
export async function space(used) {
  await fs.promises.mkdir(dir(), { recursive: true });
  const s = await fs.promises.statfs(dir()); const free = Math.max(0, s.bavail * s.bsize - KEEP_FREE);
  return { free, limit: used + free };
}
export async function start(id) { await fs.promises.mkdir(dir(), { recursive: true }); await fs.promises.writeFile(file(id, 'part'), '', { flag: 'wx' }); return null; }

/** PUT of one part: straight to its place in the file, never whole in memory. A part that is sent again overwrites itself. */
export function putPart(req, res, { id, n, bytes }) {
  const no = (status, error) => { if (!res.headersSent) res.status(status).set('Connection', 'close').json({ error }); };
  if (Number(req.headers['content-length']) !== bytes) return no(400, 'That part has the wrong size.');
  const out = fs.createWriteStream(file(id, 'part'), { flags: 'r+', start: (n - 1) * PART_BYTES }); let got = 0;
  req.on('data', (c) => { got += c.length; });
  req.on('aborted', () => out.destroy());
  out.on('error', () => no(500, 'That part could not be saved.'));
  out.on('finish', () => (got === bytes ? res.json({ tag: 'ok' }) : no(400, 'That part has the wrong size.')));
  return req.pipe(out);
}
/** null when the file is there and whole; 'size' or 'kind' when not. */
export async function finish(id, _ref, _tags, bytes) {
  const f = await fs.promises.open(file(id, 'part'), 'r');
  try {
    if ((await f.stat()).size !== bytes) return 'size';
    const first = Buffer.alloc(16); await f.read(first, 0, 16, 0);
    if (!isMp4(first)) return 'kind';
  } finally { await f.close(); }
  await fs.promises.rename(file(id, 'part'), file(id, 'mp4'));
  return null;
}
export const abort = (id) => fs.promises.rm(file(id, 'part'), { force: true });
export const remove = async (id) => { await fs.promises.rm(file(id, 'mp4'), { force: true }); await abort(id); };

/** Hands out a video, also from the middle (Range). Who may have it was decided before. */
export function send(req, res, { id }) {
  res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; media-src 'self'" });
  res.sendFile(`${path.basename(file(id, 'mp4'))}`, { root: dir(), cacheControl: false, lastModified: false }, (e) => { if (e && !res.headersSent) res.status(404).end(); });
}
