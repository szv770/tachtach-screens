/**
 * Our own videos in a private R2 bucket: <school>/videos/<id>.mp4. No public address: every request first goes to the school (without its
 * body), and only when the app says yes (app/swaps/videoFiles.mjs) do the bytes flow here, past the school and its memory.
 */
const ID = /^[0-9a-f]{16}$/;
const keyOf = (school, id) => { if (!ID.test(String(id))) throw new Error('not a video id'); return `${school}/videos/${id}.mp4`; };
const isMp4 = (b) => b.length >= 12 && b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70;
const no = (status, error, more) => Response.json({ error }, { status, headers: { 'cache-control': 'no-store', ...more } });

/** What the school's app may do with files (school.mjs hands it in): only its own, by id. */
export const schoolFiles = (bucket, school) => ({
  ready: () => !!bucket,
  start: async (id) => (await bucket.createMultipartUpload(keyOf(school, id), { httpMetadata: { contentType: 'video/mp4' } })).uploadId,
  /** null = whole and an MP4; 'size' or 'kind' when not. */
  finish: async (id, ref, tags, bytes) => {
    const key = keyOf(school, id); let made;
    try { made = await bucket.resumeMultipartUpload(key, ref).complete([...tags].map((etag, i) => ({ partNumber: i + 1, etag: String(etag) }))); } catch { made = await bucket.head(key).catch(() => null); } // the answer to the first try got lost
    if (made?.size !== bytes) return 'size';
    const first = await bucket.get(key, { range: { offset: 0, length: 16 } });
    return first && isMp4(new Uint8Array(await first.arrayBuffer())) ? null : 'kind';
  },
  abort: async (id, ref) => { await bucket.resumeMultipartUpload(keyOf(school, id), String(ref)).abort(); },
  remove: async (id) => { await bucket.delete(keyOf(school, id)); },
});

export const PART = /^\/api\/videos\/uploads\/[0-9a-f]{16}\/parts\/\d{1,4}$/;

/** One range of a file of `size` bytes: [first, last], null for the whole file, or false when there is nothing there. */
export function rangeOf(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header ?? ''); if (!m || (!m[1] && !m[2])) return null;
  const from = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2])); const to = m[1] && m[2] ? Math.min(size - 1, Number(m[2])) : size - 1;
  return from <= to && from < size ? [from, to] : false;
}

/** `said` = the school's answer. When it is one of ours, do what it allows; every other answer goes back as it is. */
export async function withVideo(request, said, bucket, school) {
  const id = said.headers.get('x-tt-file'); const part = said.headers.get('x-tt-part');
  if (!id && !part) return said;
  const bytes = Number(said.headers.get('x-tt-bytes'));
  if (part) {
    const [upload, n] = part.split('/');
    if (Number(request.headers.get('content-length')) !== bytes) return no(400, 'That part has the wrong size.');
    try { return Response.json({ tag: (await bucket.resumeMultipartUpload(keyOf(school, upload), said.headers.get('x-tt-upload')).uploadPart(Number(n), request.body)).etag }, { headers: { 'cache-control': 'no-store' } }); } catch (e) { console.error(`[videos] part: ${e.name}`); return no(502, 'That part could not be saved.'); }
  }
  const headers = { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'strict-transport-security': 'max-age=15552000', 'content-security-policy': "default-src 'none'; media-src 'self'" };
  const range = rangeOf(request.headers.get('range'), bytes);
  if (range === false) return no(416, 'Nothing there.', { 'content-range': `bytes */${bytes}` });
  const [from, to] = range ?? [0, bytes - 1];
  const more = { 'content-length': String(to - from + 1), ...(range ? { 'content-range': `bytes ${from}-${to}/${bytes}` } : {}) };
  if (request.method === 'HEAD') return new Response(null, { status: range ? 206 : 200, headers: { ...headers, ...more } });
  const got = await bucket.get(keyOf(school, id), { range: { offset: from, length: to - from + 1 } });
  if (!got) return no(404, 'Not found');
  return new Response(got.body, { status: range ? 206 : 200, headers: { ...headers, ...more } });
}
