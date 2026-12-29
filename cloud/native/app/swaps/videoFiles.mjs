/**
 * Instead of src/server/videoFiles.js: the bytes of a video never come into the app. It only says yes, with headers that the front door
 * understands (src/files.mjs) and takes off again; the front door moves the bytes between the browser or TV and the bucket.
 */
const files = __host.videos;
export const LIMIT = 150e9; // per school; past the free 10 GB of the account each GB costs money every month
export const ready = () => files.ready();
export const space = async (used) => ({ free: Math.max(0, LIMIT - used), limit: LIMIT });
export const start = (id) => files.start(id);
export const putPart = (_req, res, { id, ref, n, bytes }) => res.set({ 'x-tt-part': `${id}/${n}`, 'x-tt-upload': ref, 'x-tt-bytes': String(bytes) }).status(204).end();
export const finish = (id, ref, tags, bytes) => files.finish(id, ref, tags, bytes);
export const abort = (id, ref) => files.abort(id, ref);
export const remove = (id) => files.remove(id);
export const send = (_req, res, { id, bytes }) => res.set({ 'x-tt-file': `videos/${id}.mp4`, 'x-tt-bytes': String(bytes) }).status(204).end();
