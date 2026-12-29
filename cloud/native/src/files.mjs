/**
 * The files of all schools in one private R2 bucket: <school>/<area>/<name>. No public address. A school's app can only name its own
 * files (it never gets the bucket), and the bytes of a file somebody asks for never pass through it: the app says yes with headers
 * (`x-tt-file` ...), and the front door does the rest here and takes those headers off again.
 */
import { VIDEO, takePart } from './videos.mjs';

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const SEG = '[A-Za-z0-9_-][A-Za-z0-9._-]{0,199}';
const NAMES = { uploads: new RegExp(`^${SEG}$`), fonts: new RegExp(`^${SEG}$`), 'google-photos': new RegExp(`^${SEG}/${SEG}$`) };
const goodName = (area, name) => Object.hasOwn(NAMES, area) && NAMES[area].test(name) && !name.includes('..');
const keyOf = (school, area, name) => { if (!goodName(area, String(name))) throw new Error('not a file name'); return `${school}/${area}/${name}`; };
const no = (status, error, more) => Response.json({ error }, { status, headers: { 'cache-control': 'no-store', ...more } });

/** What the school's app may do with files (school.mjs hands it in). */
export const schoolBucket = (bucket, school) => ({
  put: async (area, name, bytes) => { await bucket.put(keyOf(school, area, name), bytes); },
  remove: async (area, names) => { const keys = names.map((n) => keyOf(school, area, n)); for (let i = 0; i < keys.length; i += 1000) await bucket.delete(keys.slice(i, i + 1000)); },
  /** How big it is and how it begins; null when it is not there. */
  look: async (area, name) => { const f = await bucket.get(keyOf(school, area, name), { range: { offset: 0, length: 64 } }).catch(async (e) => { if ((await bucket.head(keyOf(school, area, name)))?.size === 0) return null; throw e; }); return f && { size: f.size, first: new Uint8Array(await f.arrayBuffer()) }; },
  /** Up to 1000 at a time: { files: [{ name, at }], next }. */
  list: async (area, cursor) => {
    if (!Object.hasOwn(NAMES, area)) throw new Error('not a file area');
    const start = `${school}/${area}/`; const r = await bucket.list({ prefix: start, cursor });
    return { files: r.objects.map((o) => ({ name: o.key.slice(start.length), at: o.uploaded.getTime() })), next: r.truncated ? r.cursor : null };
  },
});

/** A GIF or a short video on its way in: the school only says whether it may come. */
export const FILE_IN = new RegExp(`^/api/upload/${UUID}/file$`);

const TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml', mp4: 'video/mp4', webm: 'video/webm', ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2' };
const DAY = 86_400;
// A file never changes, so a browser may keep it; `private`: nothing between us and that browser may. Our own videos are not kept at all.
const AREAS = {
  uploads: { 'cache-control': `private, max-age=${7 * DAY}, immutable`, 'content-security-policy': "default-src 'none'; img-src 'self'; media-src 'self'" },
  fonts: { 'cache-control': `private, max-age=${30 * DAY}, immutable`, 'content-security-policy': "default-src 'none'" },
  'google-photos': { 'cache-control': `private, max-age=${7 * DAY}, immutable`, 'content-security-policy': "default-src 'none'; img-src 'self'" },
  videos: { 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; media-src 'self'" },
};

/** One range of a file of `size` bytes: [first, last], null for the whole file, or false when there is nothing there. */
export function rangeOf(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header ?? ''); if (!m || (!m[1] && !m[2])) return null;
  const from = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2])); const to = m[1] && m[2] ? Math.min(size - 1, Number(m[2])) : size - 1;
  return from <= to && from < size ? [from, to] : false;
}

async function sendFile(request, file, bytes, bucket, school) {
  const [area, name] = [file.slice(0, file.indexOf('/')), file.slice(file.indexOf('/') + 1)];
  if (!Object.hasOwn(AREAS, area) || !(area === 'videos' ? VIDEO.test(name) : goodName(area, name))) throw new Error('not a file name');
  const etag = `"${name}"`;
  const headers = { ...AREAS[area], etag, 'content-type': TYPES[name.slice(name.lastIndexOf('.') + 1).toLowerCase()] ?? 'application/octet-stream', 'accept-ranges': 'bytes', 'x-content-type-options': 'nosniff', 'strict-transport-security': 'max-age=15552000' };
  const have = request.headers.get('if-none-match');
  if (have && area !== 'videos' && have.split(',').some((t) => [etag, '*'].includes(t.trim().replace(/^W\//, '')))) return new Response(null, { status: 304, headers });
  const range = rangeOf(request.headers.get('range'), bytes);
  if (range === false) return no(416, 'Nothing there.', { 'content-range': `bytes */${bytes}` });
  const [from, to] = range ?? [0, bytes - 1];
  const more = { 'content-length': String(to - from + 1), ...(range ? { 'content-range': `bytes ${from}-${to}/${bytes}` } : {}) };
  if (request.method === 'HEAD') return new Response(null, { status: range ? 206 : 200, headers: { ...headers, ...more } });
  const got = await bucket.get(`${school}/${file}`, range ? { range: { offset: from, length: to - from + 1 } } : {});
  if (!got) return no(404, 'Not found');
  if (got.size !== bytes) { await got.body.cancel(); console.error(`[files] ${area}: not the size the school knows`); return no(404, 'Not found'); }
  return new Response(got.body, { status: range ? 206 : 200, headers: { ...headers, ...more } });
}

/** `came(file)`: the school says whether it still wants it (somebody may have cancelled meanwhile), and throws it away when not. Only once per name: what was looked at can not be swapped for something else afterwards. */
async function takeFile(request, file, bytes, bucket, school, came) {
  const at = file.indexOf('/'); const key = keyOf(school, file.slice(0, at), file.slice(at + 1));
  if (Number(request.headers.get('content-length')) !== bytes || !request.body) return no(400, 'The file has the wrong size.');
  try {
    const made = await bucket.put(key, request.body, { onlyIf: { etagDoesNotMatch: '*' } });
    const size = made ? made.size : (await bucket.head(key))?.size; // it is there already: the answer to the first try got lost
    if (size !== bytes) { if (made) await bucket.delete(key); return no(400, 'The file has the wrong size.'); }
    if (!(await came(file))) return no(404, 'That upload is not known any more. Start again.');
    return Response.json({ success: true }, { headers: { 'cache-control': 'no-store' } });
  } catch (e) { console.error(`[files] in: ${e.name}`); return no(502, 'The file could not be saved. Please try again.'); }
}

/** For the page: the school's clock and zone (its own may be wrong), and "you are a TV, keep a copy". Every other x-tt- header is between the school and this door. */
const FOR_PAGES = new Set(['x-tt-now', 'x-tt-zone', 'x-tt-tv']);
function withoutOurs(said) {
  const ours = [...said.headers.keys()].filter((k) => k.startsWith('x-tt-') && !FOR_PAGES.has(k));
  if (!ours.length) return said;
  const out = new Response(said.body, said); for (const k of ours) out.headers.delete(k);
  return out;
}
/** `said` = the school's answer. When it is a yes to a file, do what it allows; every other answer goes back as it is. */
export async function withFile(request, said, bucket, school, came = async () => true) {
  const h = (k) => said.headers.get(`x-tt-${k}`); const bytes = Number(h('bytes'));
  if (said.status !== 204) return withoutOurs(said);
  if (h('file')) return sendFile(request, h('file'), bytes, bucket, school);
  if (request.method === 'PUT' && h('in')) return takeFile(request, h('in'), bytes, bucket, school, came);
  if (request.method === 'PUT' && h('part')) return takePart(request, { part: h('part'), upload: h('upload'), bytes }, bucket, school);
  return withoutOurs(said);
}
