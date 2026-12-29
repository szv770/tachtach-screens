/**
 * Our own videos (data/videos.json): the ONLY module that reads or writes the list. Scope org, class org: names of files.
 * The files themselves: videoFiles.js (this machine's disk; in the cloud version a private R2 bucket). Never in /api/state, the live view
 * or an AI's answers: the TV asks for its playlist (routes in app.js), the admin for the whole list (routes/videos.js).
 *
 * An upload comes in pieces of 32 MB, because a request may not be bigger: begin -> part 1..n -> finish. Only then is it in the list.
 */
import crypto from 'node:crypto';
import { readJSON, updateJSON, SKIP } from './storage.js';
import { broadcast } from './sse.js';
import * as disk from './videoFiles.js';
import { VIDEO_ID, MAX_FILE_BYTES, MAX_VIDEOS, MAX_UPLOADS, partCount, partBytes, cleanVideoName, showBytes } from '../shared/ownVideos.js';

export const FILE = 'videos.json';
export const UPLOAD_MS = 48 * 3600_000; // an upload nobody finished
const refuse = (message, status = 400) => Object.assign(new Error(message), { status, clientSafe: true });
const GONE = 'That video is not in the list any more.';
const LOST = 'This upload is not known any more. Add the file again.';
const num = (v, max) => (Number.isFinite(v) && v > 0 && v <= max ? Math.round(v * 1000) / 1000 : 0);

export function createVideoStore({ read = () => readJSON(FILE), update = (fn) => updateJSON(FILE, fn, () => ({ version: 1, videos: [], uploads: [] })), files = disk, now = Date.now, emit = () => broadcast('video-link-update', {}) } = {}) {
  const arr = (v) => (Array.isArray(v) ? v : []);
  const docOf = (d) => ({ version: 1, videos: arr(d?.videos), uploads: arr(d?.uploads) });
  const change = (fn) => update((d) => { const out = fn(docOf(d)); return out === SKIP ? SKIP : { version: 1, ...out }; });
  const sum = (d) => [...d.videos, ...d.uploads].reduce((n, x) => n + (x.bytes || 0), 0);
  const drop = (what) => Promise.resolve().then(what).catch((e) => console.error('[videos] a file could not be removed:', e.message));
  const upload = async (id) => { const u = docOf(await read()).uploads.find((x) => x.id === id); if (!u) throw refuse(LOST, 404); return u; };

  return {
    async list() {
      const d = docOf(await read());
      return { videos: d.videos, used: d.videos.reduce((n, x) => n + x.bytes, 0), ...(await files.space(d.videos.reduce((n, x) => n + x.bytes, 0))) };
    },
    /** For the TV: what is switched on, in order. No names. */
    async playlist() { return docOf(await read()).videos.filter((v) => v.on !== false).map((v) => ({ id: v.id, shape: v.shape || 0 })); },
    async get(id) { return VIDEO_ID.test(String(id)) ? docOf(await read()).videos.find((v) => v.id === id) ?? null : null; },

    async begin({ name, bytes, seconds, shape, height } = {}) {
      if (!files.ready()) throw refuse('There is no place for videos yet. Ask the person who runs your TachTach.', 501);
      if (!Number.isSafeInteger(bytes) || bytes < 1000) throw refuse('That file is empty.');
      if (bytes > MAX_FILE_BYTES) throw refuse(`That file is too big (${showBytes(bytes)}). The most is ${showBytes(MAX_FILE_BYTES)}.`);
      const id = crypto.randomBytes(8).toString('hex');
      const before = docOf(await read()); const old = before.uploads.filter((u) => now() - u.startedAt > UPLOAD_MS);
      const { free } = await files.space(sum({ videos: before.videos, uploads: [] }));
      const open = before.uploads.filter((u) => !old.includes(u));
      if (bytes + open.reduce((n, u) => n + u.bytes, 0) > free) throw refuse(`Not enough room: this video is ${showBytes(bytes)} and ${showBytes(Math.max(0, free))} is free. Delete videos you do not need.`);
      const ref = await files.start(id);
      try {
        await change((d) => {
          const uploads = d.uploads.filter((u) => !old.some((o) => o.id === u.id));
          if (d.videos.length + uploads.length >= MAX_VIDEOS) throw refuse(`The list can hold ${MAX_VIDEOS} videos. Delete some first.`);
          if (uploads.length >= MAX_UPLOADS) throw refuse('Too many uploads are open. Wait until one is done.', 429);
          return { videos: d.videos, uploads: [...uploads, { id, ref, name: cleanVideoName(name) || 'Video', bytes, seconds: num(seconds, 86_400), shape: num(shape, 10), height: num(height, 5000), startedAt: now() }] };
        });
      } catch (e) { await drop(() => files.abort(id, ref)); throw e; }
      for (const o of old) await drop(() => files.abort(o.id, o.ref));
      return { id, parts: partCount(bytes) };
    },
    /** Which bytes belong in part n of this upload? Throws when there is no such part. */
    async part(id, n) {
      const u = await upload(id);
      if (!Number.isInteger(n) || n < 1 || n > partCount(u.bytes)) throw refuse('There is no such part.');
      return { id: u.id, ref: u.ref, n, bytes: partBytes(u.bytes, n) };
    },
    async finish(id, tags) {
      const u = await upload(id); const count = partCount(u.bytes);
      if (!Array.isArray(tags) || tags.length !== count || !tags.every((t) => typeof t === 'string' && t.length > 0 && t.length <= 200)) throw refuse('Some parts are missing. Add the file again.');
      const bad = await files.finish(id, u.ref, tags, u.bytes); // null = it is there, whole, and an MP4
      const { ref: _r, startedAt: _s, ...video } = u; let here = false;
      await change((d) => {
        here = d.uploads.some((x) => x.id === id); if (!here) return SKIP; // cancelled, or finished by another try, in the meantime
        const uploads = d.uploads.filter((x) => x.id !== id);
        return { uploads, videos: bad ? d.videos : [...d.videos, { ...video, on: true, addedAt: new Date(now()).toISOString() }] };
      });
      if (!here && await this.get(id)) return { id };
      if (bad || !here) { await drop(() => files.remove(id)); throw refuse(bad === 'kind' ? 'That is not an MP4 video.' : bad ? 'The file did not arrive whole. Add it again.' : LOST, bad ? 400 : 404); }
      emit(); return { id };
    },
    async cancel(id) {
      const u = await upload(id);
      await change((d) => ({ videos: d.videos, uploads: d.uploads.filter((x) => x.id !== id) }));
      await drop(() => files.abort(id, u.ref));
    },
    async edit(id, { name, on } = {}) {
      const clean = name === undefined ? undefined : cleanVideoName(name);
      if (clean === '') throw refuse('Give the video a name.');
      if (on !== undefined && typeof on !== 'boolean') throw refuse('On or off is missing.');
      await change((d) => {
        if (!d.videos.some((v) => v.id === id)) throw refuse(GONE, 404);
        return { uploads: d.uploads, videos: d.videos.map((v) => (v.id === id ? { ...v, ...(clean ? { name: clean } : {}), ...(on === undefined ? {} : { on }) } : v)) };
      });
      if (on !== undefined) emit();
    },
    /** `ids` in the new order. A video that is not named (added a moment ago by somebody else) stays, at the end. */
    async order(ids) {
      if (!Array.isArray(ids) || ids.length > MAX_VIDEOS || !ids.every((x) => VIDEO_ID.test(String(x))) || new Set(ids).size !== ids.length) throw refuse('That order is not clear.');
      const place = new Map(ids.map((x, i) => [x, i]));
      await change((d) => ({ uploads: d.uploads, videos: [...d.videos].sort((a, b) => (place.get(a.id) ?? 1e6) - (place.get(b.id) ?? 1e6)) }));
      emit();
    },
    async remove(id) {
      let name = null;
      await change((d) => { name = d.videos.find((v) => v.id === id)?.name ?? null; return name === null ? SKIP : { uploads: d.uploads, videos: d.videos.filter((v) => v.id !== id) }; });
      if (name === null) throw refuse(GONE, 404);
      await drop(() => files.remove(id));
      emit();
    },
  };
}
export const videoStore = createVideoStore();
