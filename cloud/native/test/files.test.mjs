/** Pictures, logo, fonts, speaker photos, GIFs, videos and PDF pages in the bucket: each kind there and back after a nap, and who gets nothing. */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import tls from 'node:tls';
import { randomBytes, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { startCloud, madeUpSchool, tick } from './lib.mjs';

const WORD = 'made-up-stream-3391'; const SECRET = 'Made-Up Phone 9';
let cloud; let bucket; let n = 0;
before(async () => { cloud = await startCloud({ extraEnv: {} }); bucket = await cloud.mf.getR2Bucket('FILES', 'tachtach'); });
after(async () => { await cloud.stop(); cloud.remove(); });

async function school(docs = {}) {
  const token = randomBytes(32).toString('hex'); const base = await madeUpSchool({ adminToken: token });
  const s = await cloud.addSchool({ host: `files${++n}.test`, docs: { ...base, 'live.json': { enabled: true, word: WORD, secret: randomBytes(32).toString('hex'), touchScreen: true, touchLive: true }, ...docs } });
  s.admin = s.browser({ jar: new Map([['__Host-tachtach_session', token]]) }); await s.admin.get('/api/state');
  s.viewer = async () => { const v = s.browser(); await v.get(`/live/${WORD}`); assert.ok(v.jar.has('__Host-tt_live')); return v; };
  s.keys = async () => (await bucket.list({ prefix: `${s.id}/` })).objects.map((o) => o.key.slice(s.id.length + 1)).sort();
  return s;
}
const flat = (w, h, c = '#c84060') => sharp({ create: { width: w, height: h, channels: 3, background: c } });
const jpeg = (w = 640, h = 360, c) => flat(w, h, c).withExif({ IFD0: { Make: SECRET } }).jpeg().toBuffer();
const form = (parts) => { const f = new FormData(); for (const [k, v, name = 'x.jpg', type = 'image/jpeg'] of parts) { if (typeof v === 'string') f.append(k, v); else f.append(k, new Blob([v], { type }), name); } return f; };
/** A form as bytes with its content type, so that it is the same in this process and in the engine. */
const sendForm = async (b, url, parts) => { const r = new Response(form(parts)); return b.go('POST', url, { body: Buffer.from(await r.arrayBuffer()), headers: { 'content-type': r.headers.get('content-type') } }); };
const picture = async (b, w, h, c) => sendForm(b, '/api/upload', [['media', await jpeg(w, h, c)], ['blur', await flat(64, 36).jpeg().toBuffer()], ['color', 'rgb(200,72,104)']]);
const file = async (b, url, o) => { const r = await b.get(url, { raw: true, ...o }); return { status: r.status, headers: r.headers, bytes: Buffer.from(await r.arrayBuffer()) }; };
const slide = (m, more = {}) => ({ id: randomUUID(), type: 'IMAGE_SLIDE', mediaId: m.id, mediaType: m.mediaType, imageUrl: `/uploads/${m.filename}`, blurUrl: m.blurFilename ? `/uploads/${m.blurFilename}` : undefined, enabled: true, duration: 10, ...more });
const nothingInside = (r) => { for (const k of r.headers.keys()) assert.ok(!k.startsWith('x-tt-') || k === 'x-tt-now', `${k} got out`); };

test('a picture: there and back after a nap, without what the phone wrote, kept by the browser, gone when deleted', async () => {
  const s = await school(); const r = await picture(s.admin);
  assert.equal(r.status, 201, r.text);
  assert.deepEqual([r.body.width, r.body.height, r.body.dominantColor, r.body.mediaType], [640, 360, 'rgb(200,72,104)', 'image']);
  assert.deepEqual(await s.keys(), [`uploads/${r.body.id}-blur.jpg`, `uploads/${r.body.id}.jpg`]);
  await s.nap();
  const url = `/uploads/${r.body.filename}`; const got = await file(s.admin, url);
  assert.equal(got.status, 200); nothingInside(got);
  assert.equal(got.headers.get('content-type'), 'image/jpeg'); assert.equal(got.headers.get('x-content-type-options'), 'nosniff');
  assert.match(got.headers.get('cache-control'), /^private, max-age=\d+, immutable$/); assert.match(got.headers.get('content-security-policy'), /default-src 'none'/);
  assert.equal(got.bytes.includes(SECRET), false, 'the phone is not named'); assert.equal((await sharp(got.bytes).metadata()).width, 640);
  const again = await file(s.admin, url, { headers: { 'if-none-match': got.headers.get('etag') } }); assert.deepEqual([again.status, again.bytes.length], [304, 0]);
  const part = await file(s.admin, url, { headers: { range: 'bytes=10-19' } }); assert.equal(part.status, 206); assert.deepEqual(part.bytes, got.bytes.subarray(10, 20));
  assert.equal((await file(s.admin, url, { headers: { range: 'bytes=99999999-' } })).status, 416);
  const head = await s.admin.go('HEAD', url); assert.equal(head.headers.get('content-length'), String(got.bytes.length));
  const [row] = (await s.admin.get('/api/media')).body; assert.deepEqual([row.id, row.width, row.bytes, row.blurFilename], [r.body.id, 640, got.bytes.length, r.body.blurFilename]);
  const health = (await s.admin.get('/api/health')).body.checks; assert.match(health.find((c) => c.id === 'uploads').summary, /\(2 files\)/); assert.match(health.find((c) => c.id === 'disk').summary, /free of/);
  assert.equal((await s.admin.del(`/api/media/${r.body.id}`)).status, 200);
  assert.deepEqual(await s.keys(), []); assert.equal((await file(s.admin, url)).status, 404); await s.nap(); assert.deepEqual((await s.admin.get('/api/media')).body, []);
});

test('who gets a picture: staff, a TV, and a visitor of the live view only what is on; nobody else', async () => {
  const s = await school(); const other = await school();
  const [on, off, loose] = [(await picture(s.admin)).body, (await picture(s.admin)).body, (await picture(s.admin)).body];
  const pages = await pdf(s.admin, 2);
  assert.equal((await s.admin.put('/api/slides', [slide(on), slide(off, { enabled: false }), { ...slide(pages), type: 'PDF_SLIDE', pdfPages: pages.pageFilenames.map((f) => `/uploads/${f}`) }])).status, 200);
  const url = (m) => `/uploads/${m.filename}`; const status = async (b, u, headers = {}) => { const r = await file(b, u, { headers }); nothingInside(r); return r.status; };
  const v = await s.viewer(); const foreign = await other.viewer();
  assert.equal(await status(v, url(on)), 200); assert.equal(await status(v, `/uploads/${on.blurFilename}`), 200); assert.equal(await status(v, `/uploads/${pages.pageFilenames[1]}`), 200, 'page 2 of a PDF');
  assert.equal(await status(v, url(off)), 404, 'a slide that is off'); assert.equal(await status(v, url(loose)), 404, 'only in the library');
  for (const [who, b, h] of [['a stranger', s.browser()], ['a visitor of another school', foreign], ['a made-up cookie', s.browser({ jar: new Map([['__Host-tt_live', 'f'.repeat(64)], ['__Host-tt_screen', 'x:y'], ['__Host-tachtach_session', 'a'.repeat(64)]]) })], ['an AI key', s.browser(), { authorization: 'Bearer ttk_made_up_key_made_up_key_made_up' }], ['our own headers', s.browser(), { 'x-tt-file': `uploads/${on.filename}`, 'x-tt-internal': 'x', 'x-forwarded-for': '127.0.0.1' }]]) {
    assert.equal(await status(b, url(on), h), 404, who); assert.equal(await status(b, `/fonts/${randomUUID()}.ttf`, h), 404, who); assert.equal(await status(b, '/google-photos/a/b.jpg', h), 404, who);
  }
  assert.equal(await status(other.admin, url(on)), 404, 'the admin of another school');
  assert.equal(await status(s.browser(), url(loose), { 'x-made-up-tv': 'tv1' }), 200, 'a TV');
  const both = s.browser({ jar: new Map([...s.admin.jar, ...v.jar]) }); assert.equal(await status(both, url(loose)), 200, 'an admin who also opened the live link');
  for (const bad of ['/uploads/', '/uploads/..%2f..%2fx.jpg', `/uploads/%2e%2e/${other.id}/uploads/x.jpg`, '/uploads/a%00.jpg', '/uploads/%E0%A4%A', '/uploads/__proto__', '/uploads/constructor', '/google-photos/__proto__/toString', `/google-photos/x/../../uploads/${on.filename}`.replace('../../', '..%2f..%2f')]) assert.equal((await file(s.admin, bad)).status, 404, bad);
  // Now it is switched off: gone for the visitor too.
  await s.admin.put('/api/slides', []); await tick(1200 + 5000 - 1200); assert.equal(await status(v, url(on)), 404);
});

const PNG = [Buffer.from('<!doctype html><script>alert(1)</script>'), 'x.jpg'];
test('what is not a picture, too big, animated or made to look like one is refused, and nothing stays behind', async () => {
  const s = await school(); const small = await flat(64, 36).jpeg().toBuffer(); const up = (parts) => sendForm(s.admin, '/api/upload', parts);
  const refused = async (parts, status, words) => { const r = await up(parts); assert.equal(r.status, status, r.text); if (words) assert.match(r.body.error, words); };
  await refused([['media', PNG[0]], ['blur', small]], 400, /JPEG/); await refused([['media', PNG[0]]], 400, /JPEG, PNG or WebP/);
  await refused([['blur', small]], 400, /No file/); await refused([['media', (await jpeg()).subarray(0, 900)], ['blur', small]], 400, /could not be read/);
  await refused([['media', await flat(30, 30).png().toBuffer()], ['blur', small]], 400, /JPEG/);
  await refused([['media', await flat(3900, 20).jpeg().toBuffer()], ['blur', small]], 400, /too large/); await refused([['media', await flat(2100, 20).jpeg().toBuffer()]], 400, /Send a smaller copy/);
  await refused([['media', await jpeg()], ['blur', await flat(200, 200).jpeg().toBuffer()]], 400); await refused([['media', randomBytes(9e6)], ['blur', small]], 413, /too big/);
  await refused([['media', await flat(20, 20).gif().toBuffer()]], 400, /Media page/); await refused([['other', small]], 400);
  assert.deepEqual(await s.keys(), []);
  assert.equal((await sendForm(s.browser(), '/api/upload', [['media', small]])).status, 401);
  const cross = await s.admin.post('/api/upload/begin', { kind: 'gif', bytes: 10 }, { headers: { 'x-csrf-token': 'wrong' } }); assert.equal(cross.status, 403);
  const plain = await up([['media', await jpeg(300, 200)]]); assert.equal(plain.status, 201); assert.equal(plain.body.blurFilename, undefined); assert.equal((await file(s.admin, `/uploads/${plain.body.filename}`)).bytes.includes(SECRET), false);
});

async function pdf(b, pages) {
  const { body } = await b.post('/api/upload/begin', { kind: 'pages', pages }); assert.ok(body.id, JSON.stringify(body));
  for (let i = 1; i <= pages; i += 6) { const list = []; for (let p = i; p < Math.min(i + 6, pages + 1); p++) list.push(['page', await jpeg(300, 400 + p)]); const r = await sendForm(b, `/api/upload/${body.id}/pages?from=${i}`, list); assert.equal(r.status, 200, r.text); }
  const done = await sendForm(b, `/api/upload/${body.id}/finish`, [['none', 'x']]); assert.equal(done.status, 201, done.text); return done.body;
}
test('a PDF comes as pages', async () => {
  const s = await school(); const m = await pdf(s.admin, 8);
  assert.deepEqual([m.pages, m.mediaType, m.filename, m.pageFilenames.length, m.height], [8, 'pdf', `${m.id}.jpg`, 8, 401]);
  await s.nap(); const [row] = (await s.admin.get('/api/media')).body; assert.deepEqual([row.mediaType, row.pages], ['pdf', 8]);
  assert.equal((await sharp((await file(s.admin, `/uploads/${m.pageFilenames[7]}`)).bytes).metadata()).height, 408);
  assert.equal((await s.admin.post('/api/upload/begin', { kind: 'pages', pages: 31 })).status, 400);
  const { id } = (await s.admin.post('/api/upload/begin', { kind: 'pages', pages: 3 })).body;
  assert.equal((await sendForm(s.admin, `/api/upload/${id}/pages?from=3`, [['page', await jpeg()], ['page', await jpeg()]])).status, 400, 'more than it said');
  assert.equal((await sendForm(s.admin, `/api/upload/${id}/pages?from=1`, [['page', PNG[0]]])).status, 400);
  assert.equal((await sendForm(s.admin, `/api/upload/${id}/pages?from=1`, [['page', await jpeg()]])).status, 200);
  const early = await sendForm(s.admin, `/api/upload/${id}/finish`, [['none', 'x']]); assert.match(early.body.error, /did not arrive/); assert.equal((await s.admin.get('/api/media')).body.length, 1, 'not in the library');
  await s.nap(); assert.equal((await s.admin.post(`/api/upload/${id}/cancel`, {})).status, 200); assert.equal((await s.keys()).filter((k) => k.includes(id)).length, 0);
});

const mp4 = (size) => { const b = Buffer.alloc(size, 7); b.writeUInt32BE(24, 0); b.write('ftypisom', 4, 'latin1'); return b; };
test('a GIF and a video: past the school into the bucket, looked at, then in the library', async () => {
  const s = await school(); const gif = await flat(90, 60).gif().toBuffer(); const small = await flat(64, 36).jpeg().toBuffer();
  const bring = async (kind, bytes, { said = bytes.length, blur } = {}) => {
    const b = await s.admin.post('/api/upload/begin', { kind, bytes: said }); assert.equal(b.status, 201, b.text); const { id } = b.body;
    const put = await s.admin.put(`/api/upload/${id}/file`, bytes, { headers: { 'content-length': String(bytes.length), 'content-type': 'application/octet-stream' } }); nothingInside(put);
    return { id, put, done: await sendForm(s.admin, `/api/upload/${id}/finish`, blur ? [['blur', blur]] : [['none', 'x']]) };
  };
  const g = await bring('gif', gif, { blur: small }); assert.equal(g.put.status, 200, g.put.text); assert.deepEqual([g.done.status, g.done.body.width, g.done.body.blurFilename], [201, 90, `${g.id}-blur.jpg`], g.done.text);
  const film = mp4(20_000_000); const f = await bring('mp4', film); assert.equal(f.done.status, 201, f.done.text); assert.equal(f.done.body.mediaType, 'video');
  await s.nap(); const got = await file(s.admin, `/uploads/${f.id}.mp4`); assert.equal(got.headers.get('content-type'), 'video/mp4'); assert.ok(got.bytes.equals(film));
  const middle = await file(s.admin, `/uploads/${f.id}.mp4`, { headers: { range: 'bytes=19999990-' } }); assert.deepEqual([middle.status, middle.bytes.length, middle.headers.get('content-range')], [206, 10, 'bytes 19999990-19999999/20000000']);
  assert.deepEqual((await s.admin.get('/api/media')).body.map((m) => m.mediaType).sort(), ['gif', 'video']);
  const swap = await s.admin.put(`/api/upload/${f.id}/file`, mp4(20_000_000), { headers: { 'content-type': 'application/octet-stream' } }); assert.equal(swap.status, 404, 'after the finish nobody can change it');
  const before = await s.keys();
  const page = await bring('gif', PNG[0]); assert.equal(page.done.status, 400); const other = await bring('webm', film.subarray(0, 100)); assert.equal(other.done.status, 400);
  const lie = await bring('mp4', film.subarray(0, 100), { said: 50 }); assert.equal(lie.put.status, 400); assert.match(lie.done.body.error, /did not arrive/); await s.admin.post(`/api/upload/${lie.id}/cancel`, {});
  assert.deepEqual(await s.keys(), before, 'what was refused is not kept');
  assert.equal((await s.admin.post('/api/upload/begin', { kind: 'mp4', bytes: 60e6 })).status, 413); for (const bad of [{ kind: 'exe', bytes: 5 }, { kind: 'constructor', bytes: 5 }, { kind: 'gif', bytes: -1 }, { kind: 'gif', bytes: '5' }, {}]) assert.equal((await s.admin.post('/api/upload/begin', bad)).status, 400);
  const { id } = (await s.admin.post('/api/upload/begin', { kind: 'gif', bytes: gif.length })).body; const other2 = await school();
  for (const b of [s.browser(), other2.admin]) assert.ok([401, 404].includes((await b.put(`/api/upload/${id}/file`, gif, { headers: { 'content-type': 'application/octet-stream' } })).status));
  assert.deepEqual(await s.keys(), before);
});

test('what an iPhone makes and a TV can not show is refused with what to do about it, and does not stay', async () => {
  const s = await school(); const like = (brand) => { const b = mp4(5000); b.write(brand, 8, 'latin1'); return b; };
  for (const [brand, words] of [['heic', /HEIC.*JPEG/], ['mif1', /HEIC/], ['avif', /AVIF/], ['qt  ', /Save it as MP4 first/]]) {
    const { id } = (await s.admin.post('/api/upload/begin', { kind: 'mp4', bytes: 5000 })).body;
    assert.equal((await s.admin.put(`/api/upload/${id}/file`, like(brand), { headers: { 'content-type': 'application/octet-stream' } })).status, 200);
    const done = await sendForm(s.admin, `/api/upload/${id}/finish`, [['none', 'x']]); assert.equal(done.status, 400, brand); assert.match(done.body.error, words);
    const small = await sendForm(s.admin, '/api/upload', [['media', like(brand)]]); assert.equal(small.status, 400); assert.match(small.body.error, words);
  }
  assert.deepEqual(await s.keys(), []);
});

test('cancelled while the file is on its way: it does not stay', async () => {
  const s = await school(); const film = mp4(20_000_000); const { id } = (await s.admin.post('/api/upload/begin', { kind: 'mp4', bytes: film.length })).body;
  const put = s.admin.put(`/api/upload/${id}/file`, film, { headers: { 'content-type': 'application/octet-stream' } });
  for (let i = 0; i < 200 && !(await s.app({ what: 'read', name: 'files-coming.json' }))[id]?.sending; i++) await tick(5);
  assert.equal((await s.admin.post(`/api/upload/${id}/cancel`, {})).status, 200); await put; assert.deepEqual(await s.keys(), []);
  // The same for sure, without the race: the file is there, and nobody knows its number any more.
  const late = `${randomUUID()}.mp4`; await bucket.put(`${s.id}/uploads/${late}`, 'x'); assert.equal(await s.probe('fileCame', `uploads/${late}`), false); assert.deepEqual(await s.keys(), []);
  const kept = await picture(s.admin); assert.equal(await s.probe('fileCame', `uploads/${kept.body.filename}`), true); assert.equal((await s.keys()).length, 2, 'what is in the library stays');
});

test('begun uploads: three per person, that person\'s oldest makes room, and nobody stands in the way of another', async () => {
  const s = await school(); const editor = s.browser(); await editor.login(); const begin = async (b) => { const r = await b.post('/api/upload/begin', { kind: 'pages', pages: 1 }); assert.equal(r.status, 201, r.text); return r.body.id; };
  const coming = async () => Object.keys(await s.app({ what: 'read', name: 'files-coming.json' })); const boss = await begin(s.admin);
  const ids = []; for (let i = 0; i < 7; i++) { ids.push(await begin(editor)); await tick(5); }
  assert.deepEqual((await coming()).sort(), [boss, ...ids.slice(-3)].sort()); assert.equal((await sendForm(editor, `/api/upload/${ids[0]}/pages?from=1`, [['page', await jpeg()]])).status, 404);
  assert.equal((await sendForm(editor, `/api/upload/${ids[6]}/pages?from=1`, [['page', await jpeg()]])).status, 200); assert.equal((await s.keys()).length, 1);
  const all = await s.app({ what: 'read', name: 'files-coming.json' }); all[ids[6]].at -= 16 * 60_000; all[ids[5]].at -= 14 * 60_000; await s.app({ what: 'write', name: 'files-coming.json', value: all });
  const last = await begin(s.admin); assert.deepEqual((await coming()).sort(), [boss, ids[4], ids[5], last].sort(), 'a quarter of an hour without news'); assert.deepEqual(await s.keys(), [], 'with what had come of it');
});

test('a new school without any picture: what was lost on the way is cleaned there too; a list that is missing deletes nothing', async () => {
  const s = await school(); await s.admin.post('/api/upload/begin', { kind: 'gif', bytes: 9 }); await bucket.put(`${s.id}/uploads/${randomUUID()}.gif`, 'lost');
  await s.app({ what: 'later', ms: 864e5 }); assert.equal((await s.keys()).length, 1, 'young'); await s.app({ what: 'later', ms: 3 * 864e5 }); assert.deepEqual(await s.keys(), []);
  const odd = await school(); await bucket.put(`${odd.id}/uploads/${randomUUID()}.gif`, 'whose?'); await odd.admin.post('/api/upload/begin', { kind: 'gif', bytes: 9 }); await odd.app({ what: 'later', ms: 3 * 864e5 }); assert.equal((await odd.keys()).length, 1);
});

test('a Content-Length that lies: less comes than was said, and nothing is kept', async () => {
  const c = await startCloud({ https: true });
  try {
    const token = randomBytes(32).toString('hex'); const s = await c.addSchool({ host: 'lie.test', docs: await madeUpSchool({ adminToken: token }) });
    const b = s.browser({ jar: new Map([['__Host-tachtach_session', token]]) }); await b.get('/api/state');
    const { id } = (await b.post('/api/upload/begin', { kind: 'mp4', bytes: 100_000 })).body; const { port } = await c.mf.ready;
    const csrf = b.jar.get('__Host-_csrf');
    const raw = (length, body) => new Promise((ok) => {
      const sock = tls.connect({ port: Number(port), host: '127.0.0.1', servername: 'lie.test', rejectUnauthorized: false }, () => {
        sock.write(`PUT /api/upload/${id}/file HTTP/1.1\r\nHost: lie.test\r\nOrigin: https://lie.test\r\nCookie: __Host-tachtach_session=${token}; __Host-_csrf=${csrf}\r\nX-CSRF-Token: ${decodeURIComponent(csrf)}\r\nContent-Length: ${length}\r\nConnection: close\r\n\r\n`); sock.write(body);
        setTimeout(() => sock.end(), 500);
      });
      let got = ''; sock.on('data', (d) => { got += d; }); sock.on('error', () => {}); sock.on('close', () => ok(got)); setTimeout(() => sock.destroy(), 5000);
    });
    const short = await raw(100_000, mp4(60_000)); assert.doesNotMatch(short, /^HTTP\/1.1 200/);
    const b2 = await c.mf.getR2Bucket('FILES', 'tachtach'); assert.deepEqual((await b2.list()).objects, []);
    assert.match(await raw(60_000, mp4(60_000)), /^HTTP\/1.1 400/, 'another size than the school was told');
    assert.deepEqual((await b2.list()).objects, []);
    assert.match(await raw(100_000, mp4(100_000)), /^HTTP\/1.1 200/, 'the honest one still can');
    assert.equal((await s.probe('born')).awake, true);
  } finally { await c.stop(); c.remove(); }
});

test('logo, font and speaker photo', async () => {
  const s = await school(); const sendOne = (url, k, v, name, type) => sendForm(s.admin, url, [[k, v, name, type]]);
  const seeThrough = await sharp({ create: { width: 50, height: 40, channels: 4, background: { r: 1, g: 2, b: 3, alpha: 0.4 } } }).withExif({ IFD0: { Make: SECRET } }).png().toBuffer(); assert.ok(seeThrough.includes(SECRET));
  const one = await sendOne('/api/logo', 'logo', seeThrough, 'l.png', 'image/png'); assert.equal(one.status, 201, one.text);
  const png = await file(s.admin, one.body.url); assert.equal(png.bytes.includes(SECRET), false); assert.equal((await sharp(png.bytes).metadata()).hasAlpha, true);
  const svg = await sendOne('/api/logo', 'logo', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h9v9z"/></svg>'), 'l.svg', 'image/svg+xml'); assert.equal(svg.status, 201, svg.text);
  assert.equal((await file(s.admin, one.body.url)).status, 404, 'the one before is gone'); await s.nap(); assert.equal((await file(s.admin, svg.body.url)).headers.get('content-type'), 'image/svg+xml');
  assert.equal((await sendOne('/api/logo', 'logo', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="x()"></svg>'), 'l.svg', 'image/svg+xml')).status, 400);
  const v = await s.viewer(); assert.equal((await file(v, svg.body.url)).status, 404, 'not saved as the logo yet'); await s.admin.put('/api/settings', { credit: { enabled: true, logo: { url: svg.body.url } } }); await tick(1100); assert.equal((await file(v, svg.body.url)).status, 200);
  assert.equal((await s.admin.del('/api/logo')).status, 200); assert.deepEqual(await s.keys(), []);

  const ttf = Buffer.concat([Buffer.from([0, 1, 0, 0]), randomBytes(3000)]); const font = await sendOne('/api/fonts', 'font', ttf, 'Made Up.ttf', 'font/ttf'); assert.equal(font.status, 201, font.text);
  await s.nap(); const got = await file(v, `/fonts/${font.body.filename}`); assert.equal(got.status, 200, 'the look of the live view needs it'); assert.deepEqual(got.bytes, ttf);
  assert.equal((await s.admin.del(`/api/fonts/${font.body.id}`)).status, 200); assert.equal((await file(s.admin, `/fonts/${font.body.filename}`)).status, 404);

  const [full, thumb] = [await jpeg(800, 600), await jpeg(160, 160)];
  const p = await sendForm(s.admin, '/api/shiurim/photo', [['photo', full], ['thumb', thumb]]); assert.equal(p.status, 201, p.text);
  await s.nap(); for (const t of ['', '-t']) { const r = await file(s.admin, `/uploads/spk-${p.body.id}${t}.jpg`); assert.equal(r.status, 200); assert.equal(r.bytes.includes(SECRET), false); }
  assert.equal((await file(v, `/uploads/spk-${p.body.id}.jpg`)).status, 404, 'nobody points at it yet');
  assert.equal((await sendForm(s.admin, '/api/shiurim/photo', [['photo', await jpeg(900, 600)], ['thumb', thumb]])).status, 400); assert.equal((await sendForm(s.admin, '/api/shiurim/photo', [['photo', full]])).status, 400);
  const person = await s.admin.post('/api/shiurim/people', { name: 'Made-Up Speaker', photo: { id: p.body.id, focus: 'top' } }); assert.ok(person.status < 300, person.text);
  assert.equal((await s.admin.post('/api/shiurim/people', { name: 'Another', photo: { id: randomUUID(), focus: 'top' } })).status, 400, 'a photo that is not there');
});

test('own long videos stay off', async () => {
  const s = await school(); assert.equal((await s.admin.get('/api/videos')).body.canAdd, false);
  assert.equal((await s.admin.post('/api/videos/uploads', { name: 'x', bytes: 100, seconds: 5 })).status, 501);
});

test('own long videos, once the owner switches them on, lie in the same bucket', async () => {
  const c = await startCloud({ extraEnv: { OWN_VIDEOS: '1' } });
  try {
    const token = randomBytes(32).toString('hex'); const s = await c.addSchool({ host: 'own.test', docs: await madeUpSchool({ adminToken: token }) }); const b = s.browser({ jar: new Map([['__Host-tachtach_session', token]]) }); await b.get('/api/state');
    const film = mp4(33 * 1024 * 1024); const { id, parts } = (await b.post('/api/videos/uploads', { name: 'Made up', bytes: film.length, seconds: 5 })).body; assert.equal(parts, 2); const tags = [];
    for (let i = 0; i < parts; i++) { const r = await b.put(`/api/videos/uploads/${id}/parts/${i + 1}`, film.subarray(i * 32 * 1024 * 1024, (i + 1) * 32 * 1024 * 1024), { headers: { 'content-type': 'application/octet-stream' } }); assert.equal(r.status, 200, r.text); tags.push(r.body.tag); }
    assert.equal((await b.post(`/api/videos/uploads/${id}/finish`, { tags })).status, 201); await s.nap();
    const got = await file(b, `/api/videos/${id}/file`, { headers: { range: 'bytes=4-7' } }); assert.deepEqual([got.status, got.bytes.toString(), got.headers.get('cache-control')], [206, 'ftyp', 'no-store']); nothingInside(got);
    assert.deepEqual((await (await c.mf.getR2Bucket('FILES', 'tachtach')).list()).objects.map((o) => o.key), [`${s.id}/videos/${id}.mp4`]);
    assert.equal((await s.browser().get(`/api/screen/videos/${id}`)).status, 404); assert.equal((await b.del(`/api/videos/${id}`)).status, 200);
  } finally { await c.stop(); c.remove(); }
});

test('the daily clean-up: what nothing shows goes after a day, what was lost on the way after two', async () => {
  const s = await school(); const [keep, loose] = [(await picture(s.admin)).body, (await picture(s.admin)).body]; await s.admin.put('/api/slides', [slide(keep)]);
  await bucket.put(`${s.id}/uploads/${randomUUID()}.mp4`, 'never finished'); await bucket.put(`${s.id}/videos/${'a'.repeat(16)}.mp4`, 'not ours to clean');
  const clean = async () => s.app({ what: 'cleanFiles' });
  await clean(); assert.equal((await s.keys()).length, 6, 'all young');
  const list = await s.app({ what: 'read', name: 'files-uploads.json' }); for (const row of Object.values(list)) row[1] -= 2 * 864e5; await s.app({ what: 'write', name: 'files-uploads.json', value: list }); await clean();
  assert.deepEqual((await s.keys()).filter((k) => k.includes(loose.id)), []); assert.equal((await s.keys()).filter((k) => k.includes(keep.id)).length, 2);
  await s.app({ what: 'later', ms: 3 * 864e5 }); const left = await s.keys(); assert.deepEqual(left, [`uploads/${keep.id}-blur.jpg`, `uploads/${keep.id}.jpg`, `videos/${'a'.repeat(16)}.mp4`]);
});

test('google-photos: hundreds of files per album, one list each, and an album goes in one piece', async () => {
  const s = await school({ 'google-albums.json': [{ id: 'g1', albumId: 'AF1Qip_made-up', title: 'Made up', enabled: true }] }); const many = 260;
  const r = await s.app({ what: 'files', do: 'album', album: 'AF1Qip_made-up', many }); assert.equal(r.count, many); assert.deepEqual(r.folders, ['AF1Qip_made-up']);
  await s.nap(); assert.equal((await file(s.admin, `/google-photos/AF1Qip_made-up/${r.first}`)).status, 200); assert.equal((await file(s.browser(), `/google-photos/AF1Qip_made-up/${r.first}`)).status, 404);
  assert.equal(await s.app({ what: 'files', do: 'gone', album: 'AF1Qip_made-up' }), 0); assert.deepEqual(await s.keys(), []);
  for (const bad of ['../x/y.jpg', 'x', 'a/b/c.jpg', 'a/../b.jpg', '/a.jpg']) assert.match(await s.app({ what: 'files', do: 'bad', name: bad }), /not a (file|folder) name/, bad);
});

test('an AI app adds a small picture, and is told why a big one can not be', async () => {
  const s = await school({ 'settings.json': { location: { timezone: 'America/New_York' }, aiAccess: { enabled: true } } });
  const made = await s.admin.post('/api/ai/connections', { label: 'Made-up helper', mode: 'change' }); const key = made.body.key; assert.ok(key, made.text); const ai = s.browser();
  const call = async (name, args = {}) => { const r = await ai.post('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, { headers: { authorization: `Bearer ${key}`, accept: 'application/json, text/event-stream', origin: null } }); const msg = r.body ?? JSON.parse(/^data: (.*)$/m.exec(r.text)[1]); const { text } = msg.result.content[0]; try { return JSON.parse(text); } catch { return { text }; } };
  const args = { imageBase64: (await jpeg(800, 500)).toString('base64'), label: 'Made-up picture' };
  const p = await call('preview_change', { tool: 'add_picture', args }); assert.ok(p.previewId, JSON.stringify(p)); assert.match(JSON.stringify(p), /800x500/);
  const done = await call('add_picture', { ...args, previewId: p.previewId }); assert.equal(done.done, true, JSON.stringify(done));
  const [row] = (await s.admin.get('/api/slides')).body; assert.equal((await file(s.admin, row.imageUrl)).bytes.includes(SECRET), false);
  assert.equal((await file(ai, row.imageUrl, { headers: { authorization: `Bearer ${key}` } })).status, 404, 'the key opens no file'); assert.equal((await ai.post('/api/upload/begin', { kind: 'gif', bytes: 9 }, { headers: { authorization: `Bearer ${key}` } })).status, 401);
  const big = await call('preview_change', { tool: 'add_picture', args: { imageBase64: (await jpeg(2600, 1200)).toString('base64') } }); assert.match(JSON.stringify(big), /too large.*Media page/);
});
