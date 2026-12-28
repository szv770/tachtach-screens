/**
 * The store the cloud app saves into (R2). Pure request handler, no Cloudflare imports, so test/cloudStore.test.js runs it.
 * Reached only through the container's private hostname; `org` comes from the worker, never from the request.
 *
 *   GET /v1/list            -> { objects: [{ key, size }] }   (always the complete list)
 *   GET|PUT|DELETE /v1/o/<key>
 *
 * Documents (json: logins, names, settings) are encrypted with DATA_KEY before they reach R2, bound to their org and name so
 * one school's file can not be swapped in for another's. Pictures and fonts are stored as they are.
 * The first change of each day keeps the document's previous version under history/ (30-day lifecycle rule on the bucket).
 */
const AREAS = ['uploads', 'fonts', 'google-photos', 'rss-cache', 'legacy', 'pack'];
const ORG_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const SEG_RE = /^[A-Za-z0-9_][A-Za-z0-9 ._()-]{0,199}$/;
const MAGIC = [0x54, 0x54, 0x31]; // "TT1"

export function validKey(key) {
  const parts = key.split('/');
  if (parts.length > 5 || !parts.every((p) => SEG_RE.test(p) && !p.includes('..'))) return false;
  return parts.length === 1 ? /\.json$/.test(key) : AREAS.includes(parts[0]);
}
// Taken once, when this file loads: whatever is done to `crypto` later (cloud/native runs packages in the same process), a key never passes through it.
const { subtle } = crypto;
const [importRaw, encrypt, decrypt] = ['importKey', 'encrypt', 'decrypt'].map((m) => subtle[m].bind(subtle));
const random = crypto.getRandomValues.bind(crypto);
/** 32 raw bytes -> a key that can be used but not read. */
export const keyFrom = (raw) => importRaw('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

const isDocument = (key) => /\.json$/.test(key);

export async function importKey(b64) {
  const raw = Uint8Array.from(atob(b64 || ''), (c) => c.charCodeAt(0));
  if (raw.length !== 32) throw new Error('DATA_KEY must be 32 bytes, base64');
  return keyFrom(raw);
}
const aad = (org, key) => new TextEncoder().encode(`${org}/${key}`);

export async function seal(k, org, key, plain) {
  const iv = random(new Uint8Array(12));
  const ct = new Uint8Array(await encrypt({ name: 'AES-GCM', iv, additionalData: aad(org, key) }, k, plain));
  const out = new Uint8Array(15 + ct.length);
  out.set(MAGIC); out.set(iv, 3); out.set(ct, 15);
  return out;
}
export async function unseal(k, org, key, buf) {
  const b = new Uint8Array(buf);
  if (!MAGIC.every((m, i) => b[i] === m)) throw new Error('not an encrypted document');
  return decrypt({ name: 'AES-GCM', iv: b.slice(3, 15), additionalData: aad(org, key) }, k, b.slice(15));
}

export async function handleStore(request, { bucket, org, cryptoKey, now = () => new Date() }) {
  if (!ORG_RE.test(org || '')) return new Response('no organisation', { status: 500 });
  const prefix = `orgs/${org}/`;
  const { pathname } = new URL(request.url);
  if (pathname === '/v1/list' && request.method === 'GET') {
    const objects = []; let cursor;
    do {
      const page = await bucket.list({ prefix, cursor });
      for (const o of page.objects) objects.push({ key: o.key.slice(prefix.length), size: o.size });
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
    return Response.json({ objects });
  }
  if (!pathname.startsWith('/v1/o/')) return new Response('not found', { status: 404 });
  let key;
  try { key = decodeURIComponent(pathname.slice(6)); } catch { return new Response('bad name', { status: 400 }); }
  if (!validKey(key)) return new Response('bad name', { status: 400 });
  const at = prefix + key;

  if (request.method === 'GET') {
    const o = await bucket.get(at);
    if (!o) return new Response('not found', { status: 404 });
    return new Response(isDocument(key) ? await unseal(cryptoKey, org, key, await o.arrayBuffer()) : o.body);
  }
  if (request.method === 'PUT') {
    const body = await request.arrayBuffer();
    if (!isDocument(key)) { await bucket.put(at, body); return new Response(null, { status: 204 }); }
    if (!key.includes('/')) {
      const old = `history/${now().toISOString().slice(0, 10)}/${prefix}${key}`;
      if (!(await bucket.head(old))) { const prev = await bucket.get(at); if (prev) await bucket.put(old, await prev.arrayBuffer()); }
    }
    await bucket.put(at, await seal(cryptoKey, org, key, body));
    return new Response(null, { status: 204 });
  }
  if (request.method === 'DELETE') { await bucket.delete(at); return new Response(null, { status: 204 }); }
  return new Response('method not allowed', { status: 405 });
}
