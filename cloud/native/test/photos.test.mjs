/** Google Photos albums with a made-up Google: slices over several alarms, error pages, photos that leave, naps, crashes, other schools, visitors. */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import sharp from 'sharp';
import { startCloud, madeUpSchool, tick } from './lib.mjs';

const MIN = 60_000; const WORD = 'made-up-stream-3391'; const SECRET = 'Made-Up Phone 9';
const LH3 = 'https://lh3.googleusercontent.com';
const address = (album, i, v = '') => `${LH3}/pw/AP1Gmadeup${album}v${v}n${String(i).padStart(5, '0')}abcdefghijklmnopqrstuvwxyz`;
const number = (album, i) => `AF1QipMadeUp${album}${String(i).padStart(5, '0')}`;
/** album token -> { photos: [[address, number]], page?: 'error' | 'empty' | 'login' | 'other' }; bad: address -> status; down: all pictures. */
const albums = new Map(); const bad = new Map(); let down = 0; let slow = 0; const asked = []; const picture = {};
const share = (token) => `https://photos.google.com/share/${token}`;
const make = (token, n) => { const a = { photos: Array.from({ length: n }, (_, i) => [address(token, i), number(token, i)]) }; albums.set(token, a); return share(token); };
async function outside(request) {
  const url = new URL(request.url); asked.push(url.href);
  if (url.searchParams.has('name') && /dns/.test(url.hostname + url.pathname)) {
    const name = url.searchParams.get('name').replace(/\.$/, ''); const v4 = /^(A|1)$/.test(url.searchParams.get('type'));
    return Response.json({ Status: 0, TC: false, RD: true, RA: true, AD: false, CD: false, Question: [{ name, type: 1 }], Answer: v4 ? [{ name, type: 1, TTL: 60, data: '93.184.216.34' }] : [] }, { headers: { 'content-type': 'application/dns-json' } });
  }
  if (url.hostname === 'photos.google.com') {
    const a = albums.get(url.pathname.split('/')[2]); if (!a) return new Response('no', { status: 404 });
    if (a.page === 'error') return new Response('<html>We are sorry</html>', { status: 503 });
    if (a.page === 'empty') return new Response('<html><body>Something went wrong</body></html>');
    if (a.page === 'login') return new Response(null, { status: 302, headers: { location: 'https://accounts.google.com/signin' } });
    const data = a.photos.map(([u, k]) => (k ? `["${k}",["${u}",4032,3024,null,[1]],1700000000000]` : `"${u}"`)).join(',');
    return new Response(`<html><img src="${LH3}/a/ACg8ocMadeUpAvatar0123456789abcdefghijklmnop=s32"><script>AF_initDataCallback({data:[null,[${data}]]})</script></html>`);
  }
  if (url.hostname === 'accounts.google.com') return new Response(`<html>Sign in <img src="${LH3}/pw/logo-of-the-login-page-0123456789-0123456789"></html>`);
  if (url.hostname === 'lh3.googleusercontent.com') {
    if (slow) await tick(slow);
    const [base, size] = url.href.split('='); if (down) return new Response('busy', { status: down }); if (bad.has(base)) return new Response('no', { status: bad.get(base) });
    return new Response(picture[size] ?? 'what?', { status: picture[size] ? 200 : 400 });
  }
  return new Response('nothing here', { status: 404 });
}

let cloud; let bucket; let n = 0;
before(async () => {
  const jpeg = (w, h) => sharp({ create: { width: w, height: h, channels: 3, background: '#48c' } }).withExif({ IFD0: { Make: SECRET } }).jpeg().toBuffer();
  picture['w1920-h1080'] = await jpeg(1440, 1080); picture['w64-h64'] = await jpeg(64, 48);
  cloud = await startCloud({ outside, alarms: true }); bucket = await cloud.mf.getR2Bucket('FILES', 'tachtach');
});
after(async () => { await cloud.stop(); cloud.remove(); });

async function school(docs = {}) {
  const token = randomBytes(32).toString('hex');
  const s = await cloud.addSchool({ host: `photos${++n}.test`, docs: { ...(await madeUpSchool({ adminToken: token })), 'settings.json': { location: { timezone: 'America/New_York' } }, 'live.json': { enabled: true, word: WORD, secret: randomBytes(32).toString('hex'), touchScreen: true, touchLive: true }, ...docs } });
  s.admin = s.browser({ jar: new Map([['__Host-tachtach_session', token]]) }); await s.admin.get('/api/state');
  /** Its files; the nightly copy of the documents (backup.test.mjs) lies in the same bucket. */
  s.keys = async () => { const out = []; for (let cursor; ;) { const r = await bucket.list({ prefix: `${s.id}/`, cursor }); out.push(...r.objects.map((o) => o.key.slice(s.id.length + 1)).filter((k) => !k.startsWith('backup/'))); if (!r.truncated) return out; cursor = r.cursor; } };
  s.status = async (id) => (await s.admin.get(`/api/google-album/${id}/status`)).body;
  s.photos = async (id, b = s.tv, o = { headers: { 'x-made-up-tv': 'tv1' } }) => { const r = await b.get(`/api/google-album/${id}/photos`, o); return r.status === 200 ? r.body : r.status; };
  s.tv = s.browser();
  await rung(s);
  return s;
}
async function rung(s, times = 1, ms = 25_000) {
  for (const end = Date.now() + ms; Date.now() < end; await tick(50)) { const a = await s.probe('alarm').catch(() => null); if (a && a.rang.filter((r) => r.ended).length >= times) return a; }
  assert.fail(`the alarm did not ring: ${JSON.stringify((await s.probe('alarm')).rang)}`);
}
/** Lets the alarm ring now, `later` ms after the real time, and waits until it is done. */
async function ring(s, later = 0) { const { rang } = await s.probe('alarm'); await s.probe('clock', { skew: later }); await s.probe('ringNow'); return rung(s, rang.filter((r) => r.ended).length + 1); }
/** Waits until the album is in this state. */
async function until(s, id, want, ms = 25_000) { let st; for (const end = Date.now() + ms; Date.now() < end; await tick(500)) { st = (await s.admin.get('/api/google-albums')).body.find((a) => a.id === id); if (want(st)) return st; } assert.fail(`${JSON.stringify(st)}\n${(await s.probe('logs')).join('\n')}`); }
const add = async (s, url, more = {}) => { const r = await s.admin.post('/api/google-album', { url, ...more }); assert.equal(r.status, 201, r.text); return r.body.id; };
const sync = async (s, id) => { const r = await s.admin.post(`/api/google-album/${id}/sync`, {}); assert.equal(r.status, 200, r.text); };
const ready = (count) => (st) => st.status === 'ready' && st.photoCount === count;
const idOf = (u) => createHash('sha256').update(u).digest('hex').slice(0, 20);
const order = (list) => list.map((p) => p.id.split('_')[0]);
const mark = async (s, id) => (await s.probe('alarm')).marks[`album:${id}`];

test('250 photos come over several alarms: what is there is shown at once, Google down in the middle and a nap lose nothing', async () => {
  const s = await school(); const url = make('BIGALBUM00000001', 250); asked.length = 0;
  const line = await s.line(s.tv, { tv: 'tv1' }); const before = (await s.probe('alarm')).rang.length;
  const id = await add(s, url); assert.equal((await s.status(id)).status, 'syncing', 'the admin sees at once that it is coming');
  await rung(s, before + 1);
  let st = await s.status(id); assert.equal(st.status, 'syncing'); assert.equal(st.photoCount, 60); assert.match(st.note, /60 of 250/);
  await line.wait('google-photos-update'); assert.deepEqual(Object.keys(line.got.find((m) => m.type === 'google-photos-update').data), ['configId']);
  let list = await s.photos(id); assert.equal(list.length, 60); assert.deepEqual(order(list), albums.get('BIGALBUM00000001').photos.slice(0, 60).map(([u]) => idOf(u)));
  assert.ok((await mark(s, id)).more); const { at } = await s.probe('alarm'); assert.ok(at > Date.now() + 20_000 && at < Date.now() + 61_000, 'and it goes on in a minute');
  await s.nap(); await ring(s); assert.equal((await s.status(id)).photoCount, 120, 'after a nap');

  down = 503; await ring(s); down = 0; st = await s.status(id);
  assert.equal(st.status, 'error'); assert.equal(st.photoCount, 120); assert.match(st.error, /fetched later, by itself/); assert.match(st.note, /120 photos .* stay/); assert.equal((await mark(s, id)).fails, 1);
  assert.equal((await s.photos(id)).length, 120);
  await s.probe('clock', { dieIn: `album:${id}`, skew: 6 * MIN }); await s.probe('ringNow').catch(() => {}); await tick(1000); // the whole process dies at the start of the next slice
  assert.equal((await s.photos(id)).length, 120);
  for (let i = 0; i < 3; i++) await ring(s, (20 + i * 5) * MIN);
  st = await until(s, id, ready(250)); assert.match(st.note, /showed 250 photos/); assert.ok(st.lastSync); assert.equal(st.error, null);
  list = await s.photos(id); assert.deepEqual(order(list), albums.get('BIGALBUM00000001').photos.map(([u]) => idOf(u)), 'in the order of the album');
  assert.deepEqual([list[0].width, list[0].height, list[0].dominantColor], [1440, 1080, undefined]);
  assert.equal((await s.keys()).length, 500); assert.equal(asked.filter((u) => u === url).length, 1, 'the page was asked for once');
  assert.equal(asked.filter((u) => u.endsWith('=w1920-h1080')).length <= 250 + 10, true, 'no photo twice');
  const got = await s.tv.get(list[7].url, { raw: true, headers: { 'x-made-up-tv': 'tv1' } }); const bytes = Buffer.from(await got.arrayBuffer());
  assert.equal(got.status, 200); assert.equal((await sharp(bytes).metadata()).width, 1440); assert.ok(!bytes.includes(SECRET), 'nothing of what the camera wrote');
  assert.equal((await s.tv.get(list[7].blurUrl, { headers: { 'x-made-up-tv': 'tv1' } })).status, 200);
  const doc = (await s.app({ what: 'file', name: 'google-photos/BIGALBUM00000001.json' })); assert.ok(doc.length < 12_000, `${doc.length} characters for 250 photos`);
  assert.ok(Object.values((await s.probe('alarm')).marks).every((m) => !m.more)); assert.equal((await s.probe('timers')).open, 0);
});

test('a photo that left goes; an error page, an empty page, a login page or half an album never take photos away', async () => {
  const s = await school(); const token = 'SMALLALBUM000001'; const id = await add(s, make(token, 20), { refreshInterval: 30 }); const a = albums.get(token);
  await until(s, id, ready(20)); assert.equal((await s.keys()).length, 40);
  for (const [page, words] of [['error', /could not be fetched/], ['empty', /No photos found/], ['login', /login/]]) {
    a.page = page; await sync(s, id); const st = await until(s, id, (x) => x.status === 'error'); assert.match(st.error, words, page); assert.equal(st.photoCount, 20, page);
    assert.equal((await s.photos(id)).length, 20, page); assert.equal((await s.keys()).length, 40, page);
  }
  delete a.page; const [gone] = a.photos.splice(3, 1); a.photos.push([address(token, 77), number(token, 77)]);
  await sync(s, id); await until(s, id, (x) => x.status === 'ready');
  let list = await s.photos(id); assert.deepEqual(order(list), a.photos.map(([u]) => idOf(u))); assert.ok(!(await s.keys()).some((k) => k.includes(idOf(gone[0])))); assert.equal((await s.keys()).length, 40);

  const all = a.photos; a.photos = all.slice(0, 4); await sync(s, id);
  let st = await until(s, id, (x) => x.status === 'error'); assert.match(st.error, /Nothing is removed before/); assert.equal(st.photoCount, 20); assert.ok((await mark(s, id)).fails, 'so it looks again in minutes');
  a.photos = all; await sync(s, id); await until(s, id, ready(20)); // Google was wrong
  a.photos = all.slice(0, 4); await sync(s, id); await until(s, id, (x) => x.status === 'error'); // the album really is smaller now
  const name = `google-photos/${token}.json`; const doc = JSON.parse(await s.app({ what: 'file', name })); assert.ok(doc.doubt); doc.doubt -= 11 * MIN;
  await s.probe('save', { name, json: JSON.stringify(doc) }); await s.nap(); await sync(s, id);
  await until(s, id, ready(4)); assert.equal((await s.keys()).length, 8);
});

test('a photo with a new address (edited, or Google changed it) is replaced, never missing and never twice', async () => {
  const s = await school(); const token = 'EDITALBUM0000001'; const id = await add(s, make(token, 12)); const a = albums.get(token); await until(s, id, ready(12)); const was = order(await s.photos(id));
  a.photos = a.photos.map(([, k], i) => [address(token, i, 'new'), k]); down = 503; await sync(s, id); await until(s, id, (x) => x.status === 'error'); down = 0;
  assert.deepEqual(order(await s.photos(id)), was, 'the old ones until the new ones are here');
  await sync(s, id); await until(s, id, ready(12)); assert.deepEqual(order(await s.photos(id)), a.photos.map(([u]) => idOf(u))); assert.equal((await s.keys()).length, 24);
});

test('a photo Google refuses is left out and said; more than the wanted number is not kept; pages without numbers work too', async () => {
  const s = await school(); const token = 'ODDALBUM00000001'; const url = make(token, 10); const a = albums.get(token); a.photos = a.photos.map(([u]) => [u]); bad.set(a.photos[2][0], 403);
  const id = await add(s, url, { maxPhotos: 5 }); await until(s, id, (x) => x.photoCount === 4); await ring(s); await ring(s);
  let st = await s.status(id); assert.equal(st.status, 'ready'); assert.match(st.note, /album has 10 photos; the first 5/); assert.match(st.note, /1 photo could not/);
  bad.clear(); assert.equal((await s.admin.put(`/api/google-album/${id}`, { maxPhotos: 8 })).status, 200); await until(s, id, ready(8));
  assert.equal((await s.admin.put(`/api/google-album/${id}`, { maxPhotos: 3 })).status, 200); st = await until(s, id, ready(3)); assert.equal((await s.keys()).length, 6, 'a lower number is no loss to be afraid of');
});

test('off or removed: the files go, also when it happens while photos are coming; on again brings them back', async () => {
  const s = await school(); const token = 'OFFALBUM00000001'; const id = await add(s, make(token, 30)); await until(s, id, ready(30));
  assert.equal((await s.admin.put(`/api/google-album/${id}`, { enabled: false })).status, 200); assert.deepEqual(await s.keys(), []); assert.equal(await s.photos(id), 404);
  await tick(1500); assert.equal((await s.photos(id)), 404); assert.deepEqual(await s.keys(), []);
  assert.equal((await s.admin.put(`/api/google-album/${id}`, { enabled: true })).status, 200); await until(s, id, ready(30)); assert.equal((await s.keys()).length, 60);
  assert.equal((await s.admin.del(`/api/google-album/${id}`)).status, 200); assert.deepEqual(await s.keys(), []);
  slow = 150; asked.length = 0;
  try {
    const again = await add(s, share(token)); while (asked.filter((u) => u.includes('=w1920')).length < 14) await tick(20);
    assert.equal((await s.admin.del(`/api/google-album/${again}`)).status, 200); await tick(2500);
  } finally { slow = 0; }
  assert.deepEqual(await s.keys(), []); const rows = (await s.probe('rows')).map((r) => r.name); assert.ok(!rows.some((r) => /google-photos\/|files-album/.test(r)), rows.join());
  assert.ok(!(await s.probe('logs')).some((l) => l.includes(token) && l.startsWith('error')));
});

/** An album that came with a move: the Pi's list, with addresses as the Pi writes them (they end in the size), and its two files per photo. */
async function movedAlbum(token, n) {
  const s = await school(); const all = Array.from({ length: n }, (_, i) => `pi-${String(i).padStart(4, '0')}`); const files = all.flatMap((f) => [`${f}.jpg`, `${f}-blur.jpg`]);
  for (const f of files) await bucket.put(`${s.id}/google-photos/${token}/${f}`, 'made up');
  await s.probe('save', { name: `google-photos/${token}.json`, json: JSON.stringify({ photos: all.map((f, i) => ({ filename: `${f}.jpg`, blurFilename: `${f}-blur.jpg`, width: 1600, height: 1200, sourceUrl: `${address(token, i)}=w1920-h1080` })) }) });
  await s.probe('save', { name: `files-album-${token}.json`, json: JSON.stringify(Object.fromEntries(files.map((f) => [f, [7, Date.now()]]))) });
  await s.nap(); s.shown = async (id) => (await s.photos(id)).map((p) => p.url.split('/').at(-1)); s.was = all.map((f) => `${f}.jpg`);
  return s;
}
/** Google shows the album otherwise than we have it: the ten minutes of doubt are over. */
async function sure(s, id, token) {
  await until(s, id, (x) => /Nothing is removed before/.test(x.error)); const name = `google-photos/${token}.json`; const doc = JSON.parse(await s.app({ what: 'file', name })); doc.doubt -= 11 * MIN;
  await s.probe('save', { name, json: JSON.stringify(doc) }); await s.nap(); await sync(s, id);
}

test('moved photos are known again: nothing is deleted and nothing fetched; a new address later replaces the one photo', async () => {
  const token = 'MOVEDALBUM000001'; const url = make(token, 30); const a = albums.get(token); const s = await movedAlbum(token, 30); asked.length = 0;
  const id = await add(s, url); await until(s, id, ready(30)); assert.deepEqual(await s.shown(id), s.was); assert.equal((await s.keys()).length, 60); assert.ok(!asked.some((u) => u.startsWith(LH3)));
  a.photos[4] = [address(token, 4, 'new'), a.photos[4][1]]; await sync(s, id); await until(s, id, (x) => x.status === 'ready'); await ring(s);
  const list = await s.shown(id); assert.equal(list.length, 30); assert.ok(list[4].startsWith(idOf(a.photos[4][0]))); assert.ok(!list.includes(s.was[4])); assert.equal((await s.keys()).length, 60);
});

test('moved photos whose addresses are all new stay on the screen until every new one is here', async () => {
  const token = 'MOVEDALBUM000002'; const url = make(token, 20); const a = albums.get(token); a.photos = a.photos.map(([, k], i) => [address(token, i, 'new'), k]); const s = await movedAlbum(token, 20);
  const id = await add(s, url); down = 503;
  try { await sure(s, id, token); await until(s, id, (x) => /did not hand out/.test(x.error)); assert.deepEqual(await s.shown(id), s.was); } finally { down = 0; }
  bad.set(a.photos[7][0], 403); await sync(s, id); await until(s, id, (x) => x.photoCount === 39); await ring(s); await ring(s); assert.equal((await s.status(id)).status, 'ready'); // one is refused: which of the old ones it is, nobody knows
  assert.equal((await s.shown(id)).filter((f) => f.startsWith('pi-')).length, 20);
  bad.clear(); await sync(s, id); await until(s, id, ready(20)); assert.deepEqual(order(await s.photos(id)), a.photos.map(([u]) => idOf(u))); assert.equal((await s.keys()).length, 40);
});

test('a moved album longer than the first page of Google keeps its other photos, after the listed ones; a short one lets go of what left', async () => {
  const token = 'MOVEDALBUM000003'; const url = make(token, 120); const a = albums.get(token); a.photos = a.photos.slice(50); const s = await movedAlbum(token, 120);
  const id = await add(s, url); let st = await until(s, id, ready(120)); assert.match(st.note, /50 photos from before the move are not on Google's page now/); assert.doesNotMatch(st.note, /computer|Pi\b/);
  const want = [...s.was.slice(50), ...s.was.slice(0, 50)]; assert.deepEqual(await s.shown(id), want); await sync(s, id); await tick(300); await until(s, id, ready(120)); assert.deepEqual(await s.shown(id), want); assert.equal((await s.keys()).length, 240);
  assert.equal((await s.admin.put(`/api/google-album/${id}`, { maxPhotos: 100 })).status, 200); await until(s, id, ready(100)); assert.deepEqual(await s.shown(id), want.slice(0, 100));
  assert.equal((await s.admin.put(`/api/google-album/${id}`, { enabled: false })).status, 200); assert.deepEqual(await s.keys(), [], 'the way to get rid of them');

  const two = 'MOVEDALBUM000004'; const t = await movedAlbum(two, 20); const short = make(two, 20); albums.get(two).photos.splice(3, 1);
  const other = await add(t, short); st = await until(t, other, ready(19)); assert.equal(st.note, null); assert.ok(!(await t.keys()).some((k) => k.includes('pi-0003')));
});

test('another school with the same album has its own; a visitor sees only an album the TV can show; a stranger nothing', async () => {
  const url = make('SHAREDALBUM00001', 8); const [one, two] = [await school(), await school()]; const [a, b] = [await add(one, url), await add(two, url)];
  await until(one, a, ready(8)); await until(two, b, ready(8)); assert.equal((await one.keys()).length, 16);
  assert.equal(await one.photos(b), 404); assert.equal(await one.photos(a, one.browser(), {}), 404); assert.equal(await one.photos(a, two.admin, {}), 404);
  const file = (await one.photos(a))[0]; const v = one.browser(); await v.get(`/live/${WORD}`);
  assert.equal(await one.photos(a, v, {}), 404, 'no slide shows it'); assert.equal((await v.get(file.url)).status, 404);
  const slide = { id: 'gp', type: 'GOOGLE_PHOTOS_SLIDE', googleAlbumId: a, enabled: true, duration: 30 };
  assert.equal((await one.admin.put('/api/slides', [slide])).status, 200); await tick(3100);
  assert.equal((await one.photos(a, v, {})).length, 8); assert.equal((await v.get(file.url)).status, 200); assert.equal((await v.get(`/google-photos/SHAREDALBUM00001/..%2f..%2fx.jpg`)).status, 404);
  assert.ok(!(await v.get('/api/state')).text.includes('photos.google.com'), 'the link stays in the school');
  assert.equal((await one.admin.put('/api/slides', [{ ...slide, enabled: false }])).status, 200); await tick(3100);
  assert.equal(await one.photos(a, v, {}), 404); assert.equal((await v.get(file.url)).status, 404);
  assert.equal((await one.admin.del(`/api/google-album/${a}`)).status, 200); assert.equal((await two.keys()).length, 16); assert.equal((await two.photos(b)).length, 8);
  assert.equal((await one.browser().post(`/api/google-album/${a}/sync`, {})).status, 401);
});
