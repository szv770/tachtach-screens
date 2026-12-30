/** A made-up school moves from the real Pi app (test/helpers/realApp.js) to a cloud school in the real engine. */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { run } from '../setup/school-tool.mjs';
import { MOVE_DOCS, PART } from '../../../src/shared/moveSchool.js';
import { READ_ROUTES } from '../../../src/shared/permissions.js';
import { PACK_FORMAT, perpetualKey } from '../../../src/shared/dataPack.js';

// The app reads its folder's name once, when it loads, and lib.mjs loads a part of it: realApp.js must have made the folder before that.
const ZONE = 'America/New_York';
const { startApp } = await import('../../../test/helpers/realApp.js');
const pi = await startApp({ env: { TZ: ZONE, TACHTACH_PDF: 'off' } });
const { browser, startCloud, tick } = await import('./lib.mjs');
const { authenticator } = await import('otplib');
const sha = (b) => createHash('sha256').update(b).digest('hex');
const [A, B] = ['s-aaaaaaaaaaaaaaaa', 's-bbbbbbbbbbbbbbbb'];
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), randomBytes(2000)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(3000)]);
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), randomBytes(PART * 2 + 500)]); // three parts
const TTF = Buffer.concat([Buffer.from([0, 1, 0, 0]), randomBytes(500)]);
let cloud; let mover; let admin; let editor; let bucket; const sent = [];
let breakAt = null; // the connection dies at the n-th request
let deaf = false; // the cloud gets the Finish, its answer gets lost

const data = (...p) => path.join(pi.dir, ...p);
const put = (name, v) => { fs.mkdirSync(path.dirname(data(name)), { recursive: true }); fs.writeFileSync(data(name), Buffer.isBuffer(v) ? v : JSON.stringify(v)); };
const tool = async (id, ...args) => { let link; const [what, ...rest] = args; await run([what, id, ...rest], { ask: (action, body) => cloud.probe(id, action, body), write: async (l) => { link = l; return 'a file'; }, sure: async () => id }); return link; };
const call = (step, code, { host = 'a.test', body = '{}', headers = {}, method = 'POST' } = {}) => cloud.mf.dispatchFetch(`https://${host}/move/${step}`, { method, headers: { 'cf-connecting-ip': '198.51.100.7', ...(code ? { authorization: `Bearer ${code}` } : {}), ...(method === 'POST' ? { 'content-length': String(Buffer.byteLength(body)) } : {}), ...headers }, ...(method === 'POST' ? { body } : {}) });
const idle = async () => { for (let i = 0; i < 600; i++) { const s = (await admin.call('GET', '/api/system/move')).body; if (s.state !== 'working') return s; await tick(50); } throw new Error('the move does not end'); };
const PW = 'Abcdefghij12'; const SECRET = authenticator.generateSecret();
/** A 6-digit code works once. For the tests the last used one is forgotten instead of waiting half a minute. */
const code6 = async () => { const { updateJSON } = pi.storage; await updateJSON('users.json', (d) => { for (const u of d.users) u.lastTotpStep = 0; return d; }); return authenticator.generate(SECRET); };
const signIn = async () => { const b = browser(cloud.mf, 'a.test'); const r = await b.post('/login', { username: admin.user.username, password: PW }); assert.equal(r.body?.status, 'totp_required', JSON.stringify(r.body)); const t = await b.post('/login/totp', { code: authenticator.clone({ epoch: Date.now() + 30_000 }).generate(SECRET) }); assert.ok(t.status < 300, t.text); await b.get('/api/state'); return b; };
const press = async (what, link, password = PW) => { const r = await admin.call('POST', `/api/system/move/${what}`, { ...(link ? { link } : {}), password, code: await code6() }); if (r.status !== 202) return r; return idle(); };

before(async () => {
  assert.ok(fs.existsSync(data('users.json')), 'the app works in the throwaway folder');
  admin = await pi.login('admin');
  editor = await pi.login('full');
  const people = JSON.parse(fs.readFileSync(data('users.json'))); Object.assign(people.users.find((u) => u.role === 'admin'), { totpSecret: SECRET, totpEnabled: true }); put('users.json', people);
  put('settings.json', { siteName: 'Made-up school', location: { zip: '00000', locationId: '00000', timezone: ZONE } });
  put('slides.json', [{ id: 'made-up-1', type: 'CUSTOM', label: 'Made-up slide', enabled: true, order: 0 }]);
  put('announcements.json', { version: 1, items: [{ id: 'one', kind: 'notice', display: 'slide', status: 'published', enabled: true, createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z', content: { headlineEn: 'Made-up news' } }] });
  put('roster.json', { people: [{ id: 'p1', firstHe: 'אבא', lastHe: 'במציאות', name: 'Made Up', birthday: { day: 3, month: 'Shevat' } }] });
  put('custom-days.json', [{ id: 'd1', date: '2027-01-20', title: 'Made-up day' }]);
  put('live.json', { enabled: true, word: 'made-up-word', secret: 'x'.repeat(64) });
  put('google-albums.json', [{ id: 'al1', name: 'Made-up album', url: 'https://photos.google.com/share/AF1Qmadeup?key=k' }]);
  put('vitals.jsonl', Buffer.from('{}')); put('cache.json', {}); put('something-new.json', { a: 1 });
  put('uploads/a-picture.png', PNG); put('uploads/film.mp4', MP4); put('uploads/evil.svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'));
  put('fonts/made-up.ttf', TTF);
  const { extractAlbumId } = await import('../../../src/fetchers/google-photos.js');
  const album = extractAlbumId('https://photos.google.com/share/AF1Qmadeup?key=k');
  put(`google-photos/${album}.json`, { photos: [{ filename: 'one.jpg', width: 1600, height: 1200, sourceUrl: 'https://lh3.googleusercontent.com/pw/made-up-one=w1920-h1080' }] }); put(`google-photos/${album}/one.jpg`, JPG); put('google-photos/oldalbum/two.jpg', JPG);

  const year = JSON.stringify({ format: 1, hayomYom: Object.fromEntries(['Tevet', 'Shevat', 'Adar', 'Adar I', 'Adar II', 'Nisan', 'Iyar', 'Sivan', 'Tamuz', 'Av', 'Elul', 'Tishrei', 'Cheshvan', 'Kislev'].flatMap((m) => Array.from({ length: 30 }, (_, i) => [perpetualKey(m, i + 1), { en: `Made-up text of ${m} ${i + 1}`, he: 'טקסט' }]))) }, null, 1);
  put('pack/perpetual.json', Buffer.from(year)); put('pack/manifest.json', { format: PACK_FORMAT, files: { 'perpetual.json': { sha256: sha(year) } } }); put('pack/notes.txt', Buffer.from('x'));

  assert.deepEqual(await (await import('../app/jobs.mjs')).runLocalSetup(), []); // what a Pi does two seconds after it starts
  await admin.call('GET', '/api/quick-templates'); // makes its first templates, with random ids
  cloud = await startCloud();
  bucket = await cloud.mf.getR2Bucket('FILES', 'tachtach');
  for (const [host, id] of [['a.test', A], ['b.test', B]]) await (await cloud.registry()).put(`host:${host}`, JSON.stringify({ id }));
  ({ mover } = await import('../../../src/server/move.js'));
  mover.wait = async () => {};
  mover.send = async (url, { headers, body }) => {
    sent.push({ step: url.split('/').at(-1), name: decodeURIComponent(headers['x-move-name'] ?? ''), part: headers['x-move-part'], bytes: body.length });
    if (breakAt !== null && sent.length > breakAt) throw new Error('the cable was pulled');
    const r = await cloud.mf.dispatchFetch(url, { method: 'POST', headers: { ...headers, 'cf-connecting-ip': '198.51.100.8' }, body });
    if (deaf && url.endsWith('/finish')) { breakAt = 0; await r.arrayBuffer(); throw new Error('no answer came'); }
    return { status: r.status, retryAfter: Number(r.headers.get('retry-after')) || 0, body: Buffer.from(await r.arrayBuffer()) };
  };
});
after(async () => { await pi?.close?.(); await cloud?.stop(); cloud?.remove(); });

test('without a code, with a wrong one, or before a move: the same 404 as for any address, and no school learns or says anything', async () => {
  const wrong = `mv_${randomBytes(32).toString('base64url')}`;
  const nothing = await (await cloud.mf.dispatchFetch('https://nobody.test/x', { headers: { 'cf-connecting-ip': '198.51.100.7' } })).text();
  const check = async (r) => { assert.equal(r.status, 404); assert.equal(await r.text(), nothing); };
  for (const step of ['hello', 'doc', 'file', 'apply', 'finish', 'may', 'open']) { await check(await call(step)); await check(await call(step, wrong)); await check(await call(step, 'short')); }
  await tool(A, 'new-move', 'a.test');
  for (const step of ['hello', 'doc', 'file', 'apply', 'finish']) await check(await call(step, wrong));
  await check(await call('hello', wrong, { method: 'GET' }));
});

test('the code: only for its own school, never from a page, dead when renewed or too old', async () => {
  const [linkA, linkB] = [await tool(A, 'new-move', 'a.test'), await tool(B, 'new-move', 'b.test')];
  const [a, b] = [linkA, linkB].map((l) => l.split('#')[1]);
  assert.equal((await call('hello', a)).status, 200);
  assert.equal((await call('hello', b)).status, 404); // B's code at A's address
  assert.equal((await call('hello', a, { host: 'b.test' })).status, 404);
  assert.equal((await call('hello', a, { headers: { origin: 'https://a.test' } })).status, 404);
  assert.equal((await call('hello', a, { headers: { cookie: 'x=1' } })).status, 404);
  const renewed = (await tool(A, 'new-move', 'a.test', '1')).split('#')[1];
  assert.equal((await call('hello', a)).status, 404);
  assert.equal((await call('hello', renewed)).status, 200);
  await cloud.probe(A, 'clock', { skew: 2 * 36e5 }); assert.equal((await call('hello', renewed)).status, 404); await cloud.probe(A, 'clock', { skew: 0 });
  await assert.rejects(cloud.post({ school: A, provision: {} }).then((r) => { if (r.threw) throw new Error(r.threw); }), /waits for a move/);
});

test('everything that arrives is checked: names, forms, hashes, file kinds', async () => {
  const code = (await tool(B, 'new-move', 'b.test')).split('#')[1];
  const doc = async (name, value, h = {}) => { const body = typeof value === 'string' ? value : JSON.stringify(value); return (await call('doc', code, { host: 'b.test', body, headers: { 'x-move-name': encodeURIComponent(name), 'x-move-sha': sha(body), ...h } })).status; };
  const good = { users: [{ id: 'u1', username: 'x', role: 'admin', passwordHash: `$2a$10$${'a'.repeat(53)}` }] };
  assert.equal(await doc('slides.json', []), 200);
  for (const name of ['screens.json', 'cloud-keys.json', 'auth.json', 'move.json', '../users.json', 'google-photos/../users.json', 'x.json', '']) assert.equal(await doc(name, {}), 400, name);
  assert.equal(await doc('slides.json', {}), 400); assert.equal(await doc('slides.json', '{not json'), 400);
  assert.equal(await doc('slides.json', [], { 'x-move-sha': sha('other') }), 500);
  for (const bad of [{ users: [] }, { users: [{ ...good.users[0], role: 'owner' }] }, { users: [{ ...good.users[0], role: 'editor' }] }, { users: [{ ...good.users[0], passwordHash: `$2a$31$${'a'.repeat(53)}` }] }, { users: [good.users[0], good.users[0]] }]) assert.equal(await doc('users.json', bad), 400);
  assert.equal(await doc('rss-feeds.json', [{ id: 'a' }, { id: 'a' }]), 400);
  const file = async (name, body, h = {}) => (await call('file', code, { host: 'b.test', body, headers: { 'x-move-name': encodeURIComponent(name), 'x-move-sha': sha(body), 'x-move-size': String(body.length), 'x-move-part': '1/1', ...h } })).status;
  assert.equal(await file('uploads/p.png', PNG), 200);
  for (const name of ['uploads/../x.png', 'uploads/p.html', 'videos/p.mp4', 'backup/2027-01-01/index.json', 'uploads/a/b.png', 'google-photos/x.jpg', 'fonts/p.png', '/x.png']) assert.equal(await file(name, PNG), 400, name);
  assert.equal(await file('uploads/p.png', Buffer.from('<html><script>alert(1)</script></html>')), 400);
  assert.equal(await file('uploads/p.svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>')), 400);
  assert.equal(await file('uploads/p.png', PNG, { 'x-move-size': '5' }), 400); assert.equal(await file('uploads/p.png', PNG, { 'x-move-part': '1/9' }), 400);
  assert.equal(await file('uploads/p.png', PNG, { 'x-move-sha': sha('x') }), 500);
  assert.deepEqual((await bucket.list({ prefix: `${B}/` })).objects.map((o) => o.key), [`${B}/uploads/p.png`]);
  assert.equal((await call('finish', code, { host: 'b.test', body: JSON.stringify({ docs: { 'slides.json': sha('[]') }, files: {} }) })).status, 400); // without logins it never becomes a school
});

let link;
test('the buttons: only an admin, password again, a real link; the admin sees where it goes', async () => {
  link = await tool(A, 'new-move', 'a.test');
  assert.equal((await editor.call('GET', '/api/system/move')).status, 403);
  assert.equal((await editor.call('POST', '/api/system/move/copy', { link, password: PW })).status, 403);
  assert.equal((await press('copy', 'https://192.168.1.4/move#' + link.split('#')[1])).status, 400);
  assert.equal((await press('copy', link, 'wrong-password')).body.code, 'bad_password');
  assert.equal(sent.length, 0);
});

test('broken off half way, pressed again: only what is missing goes; both sides count the same', async (t) => {
  breakAt = 12;
  let s = await press('copy', link);
  assert.match(s.error, /connection to the cloud was lost/); assert.equal(s.host, 'a.test');
  assert.equal((await browser(cloud.mf, 'a.test').get('/login')).status, 503); // nothing half is ever shown
  const first = sent.filter((x) => x.step === 'doc').slice(0, 5).map((x) => x.name);
  breakAt = null; sent.length = 0;
  s = await press('copy');
  assert.equal(s.error, null); assert.equal(s.state, 'copied');
  for (const name of first) if (name !== 'users.json' && name !== 'activity.json') assert.ok(!sent.some((x) => x.name === name), `${name} went twice`);
    assert.ok(s.result.ok); for (const d of s.result.docs) assert.equal(d.here, d.there, d.name);
  assert.equal(s.result.docs.find((d) => d.name === 'roster.json').there, 1);
  assert.deepEqual(s.result.areas.map((a) => [a.area, a.here, a.there]), [['uploads', 3, 2], ['fonts', 1, 1], ['google-photos', 1, 1]]);
  assert.equal(s.result.complete, false);
  const left = s.result.left.map((l) => l.what); t.diagnostic(JSON.stringify(s.result.left));
  assert.ok(left.includes('something-new.json') && left.includes('uploads/evil.svg') && left.includes('cache.json'));
  assert.ok(sent.every((x) => x.bytes <= 8_000_000)); assert.equal(sent.filter((x) => x.name === 'uploads/film.mp4').length, 3);
  assert.deepEqual(Buffer.from(await (await bucket.get(`${A}/uploads/film.mp4`)).arrayBuffer()), MP4);
  sent.length = 0; s = await press('copy');
  assert.ok(!sent.some((x) => x.step === 'file' && x.name !== 'uploads/evil.svg'), 'no picture goes twice'); assert.ok(s.result.ok);
});

let boss;
/** The app in the cloud knows what came: the lists name the files, and the pictures of an album are shown without asking Google again. */
async function seen(who, picture) {
  const bytes = async (p, headers) => { const r = await who.get(p, { headers }); return [r.status, r.headers.get('content-type')]; };
  assert.equal((await bytes('/uploads/a-picture.png'))[0], picture ? 200 : 404);
  assert.deepEqual(await bytes('/uploads/film.mp4'), [200, 'video/mp4']); assert.equal((await bytes('/fonts/made-up.ttf'))[0], 200);
  const [album] = (await who.get('/api/google-albums')).body; assert.equal(album.photoCount, 1); assert.equal((await bytes('/google-photos/AF1Qmadeup/one.jpg'))[0], 200);
}
test('while it moves: sign in with the same password, look at everything, change nothing', async () => {
  boss = await signIn(); // the password and the 2-step app of the Pi
  assert.deepEqual((await boss.get('/api/move-note')).body, { state: 'moving' });
  await seen(boss, true);
  const no = await boss.post('/api/custom-days', { date: '2027-02-01', title: 'x' });
  assert.equal(no.status, 409); assert.equal(no.body.code, 'moving');
  assert.deepEqual((await admin.call('GET', '/api/move-note')).body, { state: null });
  const old = await cloud.mf.dispatchFetch('https://a.test/api/state', { headers: { cookie: `__Host-tachtach_session=${admin.token}` } });
  assert.equal(old.status, 404, 'a session of the Pi is not one in the cloud');
});

test('finish: the last changes come along, the cloud is live, the code is dead, the Pi refuses changes but goes on showing', async () => {
  assert.ok((await admin.call('POST', '/api/custom-days', { date: '2027-02-01', title: 'Late change' })).status < 300);
  fs.rmSync(data('uploads/a-picture.png'));
  // The internet goes away just after the cloud became the school: until the cloud has said so, no change may be made here.
  deaf = true; sent.length = 0; let s = await press('finish'); assert.equal(s.state, 'finishing'); assert.match(s.error, /Press Finish again/);
  assert.equal(await cloud.probe(A, 'meta', 'moving'), null, 'the cloud is live'); assert.equal((await admin.call('POST', '/api/custom-days', { date: '2027-02-03', title: 'Would be lost' })).status, 409);
  assert.equal((await editor.call('GET', '/api/move-note')).body.state, 'finishing');
  deaf = false; breakAt = null; await cloud.probe(A, 'clock', { skew: 20 * 864e5 }); // also weeks later
  s = await press('finish', link); await cloud.probe(A, 'clock', { skew: 0 });
  assert.equal(s.error, null); assert.equal(s.state, 'moved'); assert.equal(s.host, 'a.test');
  const code = link.split('#')[1];
  for (const step of ['hello', 'doc', 'apply', 'finish']) { const r = await call(step, code); assert.equal(r.status, 410); assert.deepEqual(Object.keys(await r.json()).sort(), ['error', 'finished']); }
  await assert.rejects(cloud.probe(A, 'openMove', { hash: sha('x'), until: Date.now() + 1e6 }), /live/);
  assert.deepEqual(await cloud.probe(A, 'tables'), (await cloud.probe(A, 'tables')).filter((x) => !['arriving', 'moved_docs', 'moved_files'].includes(x)));
  assert.equal(await bucket.head(`${A}/uploads/a-picture.png`), null, 'deleted on the Pi, so not in the cloud');
  await seen(boss, false);

  assert.deepEqual((await editor.call('GET', '/api/move-note')).body, { state: 'moved', host: 'a.test' });
  const no = await admin.call('POST', '/api/custom-days', { date: '2027-02-02', title: 'x' });
  assert.equal(no.status, 409); assert.match(no.body.error, /has moved to a\.test/);
  assert.equal((await pi.request({ url: '/screen', local: true })).status !== 409, true);
  assert.equal((await pi.request({ url: '/api/state', local: true })).status, 200);
  assert.ok(!fs.readFileSync(data('move.json'), 'utf8').includes('mv_'));
});

test('after the move the read addresses say the same on both', async (t) => {
  if ((await boss.get('/api/me')).status !== 200) boss = await signIn(); // when the last copy brought the list of people once more, nobody is signed in
  const steady = (v, key = '') => (Array.isArray(v) ? v.map((x) => steady(x)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, steady(x, k)])) : /(At|now|timestamp|lastSeen)$/.test(key) ? '-' : v);
  assert.deepEqual((await boss.get('/api/move-note')).body, { state: null });
  let n = 0;
  for (const url of ['/api/slides', '/api/roster', '/api/custom-days', '/api/announcements', '/api/schedule', '/api/quick-templates', '/api/chazan', '/api/menu', '/api/occasions', '/api/shiurim', '/api/rss/feeds']) {
    if (!READ_ROUTES.some((r) => r.route === url)) continue;
    const [here, there] = [await admin.call('GET', url), await boss.get(url)];
    assert.equal(there.status, here.status, url); assert.deepEqual(steady(there.body), steady(here.body), url); n++;
  }
  t.diagnostic(`${n} addresses compared`); assert.ok(n >= 8);
  assert.ok((await boss.get('/api/custom-days')).text.includes('Late change'));
  assert.ok((await boss.post('/api/custom-days', { date: '2027-03-01', title: 'Made in the cloud' })).status < 300);
});

test('Hayom Yom comes from the data pack that moved along: Chabad.org turns the cloud away', async () => {
  assert.ok((await boss.post('/api/refresh', {})).status < 500);
  const { hayomYom } = (await boss.get('/api/state')).body.cache; const { hebrewDateOf } = await import('../../../src/shared/hebrewCalendar.js');
  const h = hebrewDateOf(hayomYom.forDate); assert.equal(hayomYom.en, `Made-up text of ${h.hebrewMonth} ${h.hebrewDay}`); assert.equal(hayomYom.source, 'pack');
});

test('undo on the Pi: needs the password, then it can be changed again', async () => {
  assert.equal((await admin.call('POST', '/api/system/move/undo', { password: 'no' })).status, 400);
  assert.equal((await admin.call('POST', '/api/system/move/undo', { password: PW, code: await code6() })).status, 200);
  assert.ok((await admin.call('POST', '/api/custom-days', { date: '2027-02-02', title: 'x' })).status < 300);
});

test('stopped while album photos were going, then again without them: the half copy is gone, the album itself is there', async () => {
  const to = await tool(B, 'new-move', 'b.test'); const inB = async (p) => (await bucket.list({ prefix: `${B}/${p}` })).objects.length;
  await mover.copy(to, 'x'); assert.equal((await mover.status()).error, null); assert.ok(await inB('google-photos/') > 0, 'the photos went the first time');
  mover.albumsFromLink = true;
  try {
    await mover.copy(to, 'x'); let s = await mover.status(); assert.equal(s.error, null); assert.equal(s.result.ok, true); assert.equal(s.result.areas.find((a) => a.area === 'google-photos').here, 0); assert.equal(s.result.areas.find((a) => a.area === 'google-photos').there, 0); // (one svg among the uploads is refused, as in the tests above)
    assert.equal(await inB('google-photos/'), 0); assert.ok(await inB('uploads/') > 0); assert.ok(s.result.left.some((l) => /album links/.test(l.why)));
    await mover.finish(undefined, 'x'); s = await mover.status(); assert.equal(s.state, 'moved', s.error);
    assert.equal(s.result.docs.find((d) => d.name === 'google-albums.json').there, 1); assert.ok(!s.result.docs.some((d) => d.name.startsWith('google-photos/')));
    const state = await cloud.mf.dispatchFetch('https://b.test/login', { headers: { 'cf-connecting-ip': '198.51.100.7' } }); assert.equal(state.status, 200);
  } finally { mover.albumsFromLink = false; await mover.undo(); }
});

test('no name, code or password in any log of the school', async () => {
  const logs = JSON.stringify(await cloud.probe(A, 'logs'));
  assert.doesNotMatch(logs, /mv_[A-Za-z0-9_-]{20}|Made Up|Made-up slide/);
  assert.ok(Object.keys(MOVE_DOCS).length > 25);
});
