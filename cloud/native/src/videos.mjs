/**
 * Our own videos for the Video layout, in the bucket of files.mjs: <school>/videos/<id>.mp4. They come in pieces of up to 32 MB: every
 * request first goes to the school (without its body), and only when the app says yes (app/swaps/videoFiles.mjs) do the bytes flow here,
 * past the school and its memory. SWITCHED OFF until the owner decides (each GB costs money every month): the Worker's variable
 * OWN_VIDEOS=1 switches it on.
 */
const ID = /^[0-9a-f]{16}$/;
export const VIDEO = /^[0-9a-f]{16}\.mp4$/;
const keyOf = (school, id) => { if (!ID.test(String(id))) throw new Error('not a video id'); return `${school}/videos/${id}.mp4`; };
const isMp4 = (b) => b.length >= 12 && b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70;
const no = (status, error) => Response.json({ error }, { status, headers: { 'cache-control': 'no-store' } });

/** What the school's app may do with its videos (school.mjs hands it in): only its own, by id. */
export const schoolVideos = (bucket, school, on) => ({
  ready: () => on === true && !!bucket,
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

export const PART_IN = /^\/api\/videos\/uploads\/[0-9a-f]{16}\/parts\/\d{1,4}$/;
/** `part` = "<id>/<number>", said by the school. */
export async function takePart(request, { part, upload, bytes }, bucket, school) {
  const [id, n] = part.split('/');
  if (Number(request.headers.get('content-length')) !== bytes) return no(400, 'That part has the wrong size.');
  try { return Response.json({ tag: (await bucket.resumeMultipartUpload(keyOf(school, id), upload).uploadPart(Number(n), request.body)).etag }, { headers: { 'cache-control': 'no-store' } }); } catch (e) { console.error(`[videos] part: ${e.name}`); return no(502, 'That part could not be saved.'); }
}
