/** What moves to the cloud and what stays (src/shared/moveSchool.js), the sending side (src/server/move.js) with a made-up cloud, and the locked backup file. */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-move-')); process.env.TACHTACH_DATA_DIR = dir;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { MOVE_DOCS, STAYS, bytesFit, countEntries, docProblem, fileNameOk, moveLink, parseMoveLink, placeOf, signedOut } = await import('../src/shared/moveSchool.js');
const { createMover } = await import('../src/server/move.js');
const { openBackup, sealBackup } = await import('../src/server/backupFile.js');
after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('every file and folder the server keeps in data/ is decided: it moves or it stays', () => {
  const src = []; const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(js|mjs)$/.test(p)) src.push(fs.readFileSync(p, 'utf8')); } };
  for (const d of ['src/server', 'src/fetchers', 'cloud/native/app', 'cloud/native/src']) walk(path.join(root, d));
  const all = src.join('\n');
  // Not in data/: files of the program, of the data pack and of the backup copies in the bucket.
  const elsewhere = new Set(['package.json', 'manifest.json', 'perpetual.json', 'weekly.json', 'state.json', 'tachtach-data-pack.json', 'index.json']);
  const files = new Set([...all.matchAll(/['"`]([A-Za-z0-9.-]+\.(?:json|jsonl))['"`]/g)].map((m) => m[1]).filter((n) => !elsewhere.has(n)));
  const folders = new Set([...all.matchAll(/dataPath\('([A-Za-z0-9.-]+)'/g)].map((m) => m[1]).filter((n) => !/\.json/.test(n)));
  assert.ok(files.size > 40 && folders.size >= 6);
  for (const n of files) assert.notEqual(placeOf(n), 'unknown', `${n}: does it move to the cloud or stay? Decide in src/shared/moveSchool.js`);
  for (const n of folders) assert.notEqual(placeOf(n, true), 'unknown', `${n}/: does it move to the cloud or stay? Decide in src/shared/moveSchool.js`);
  for (const n of fs.readdirSync(path.join(root, 'data'), { withFileTypes: true })) assert.notEqual(placeOf(n.name, n.isDirectory()), 'unknown', n.name);
  for (const n of ['tls', '.puppeteer-tmp', 'pack', 'legacy']) assert.equal(placeOf(n, true), 'stay');
  assert.equal(placeOf('a-new-list.json'), 'unknown'); assert.equal(placeOf('slides.json.bak'), 'spare');
  for (const n of Object.keys(MOVE_DOCS)) assert.ok(!(n in STAYS), n);
});

test('the move link: only a public https name', () => {
  const code = `mv_${'A'.repeat(43)}`;
  assert.deepEqual(parseMoveLink(` ${moveLink('School.example', code)} `), { host: 'school.example', code });
  for (const bad of ['', 'x', `http://a.example/move#${code}`, `https://a.example/move#${code}x`, `https://a.example/other#${code}`, `https://a.example:8443/move#${code}`, `https://me:you@a.example/move#${code}`, `https://a.example/move?x=1#${code}`, `https://10.0.0.1/move#${code}`, `https://2130706433/move#${code}`, `https://[::1]/move#${code}`, `https://localhost/move#${code}`, `https://pi.local/move#${code}`, `https://box.lan/move#${code}`]) assert.ok(parseMoveLink(bad).error, bad);
});

test('files: names and first bytes', () => {
  for (const [a, n] of [['uploads', 'a.png'], ['uploads', 'x-1_2.MP4'.toLowerCase()], ['fonts', 'f.woff2'], ['google-photos', 'Album_1/x-blur.jpg']]) assert.ok(fileNameOk(a, n), n);
  for (const [a, n] of [['uploads', '.x.png'], ['uploads', 'a.png/..'], ['uploads', 'a.html'], ['uploads', 'a.php.png'], ['backup', 'a.png'], ['constructor', 'a.png'], ['google-photos', 'a/b/c.jpg'], ['google-photos', '../c.jpg'], ['uploads', null]]) assert.ok(!fileNameOk(a, n), `${a}/${n}`);
  const svg = (s) => bytesFit('a.svg', Buffer.from(s));
  assert.ok(svg('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>'));
  for (const s of ['<svg><script>1</script></svg>', '<svg ONLOAD=x>', '<svg><a href="javascript:x"/></svg>', '<html><p>not one</p></html>']) assert.ok(!svg(s), s);
  assert.ok(!bytesFit('a.png', Buffer.from('<!doctype html><html>')));
});

test('people: signed out everywhere, passwords stay; a list without an admin is refused', () => {
  const u = { id: 'u1', username: 'x', role: 'admin', passwordHash: `$2b$10$${'a'.repeat(53)}`, totpSecret: 'S', totpEnabled: true, sessions: [1], trustedDevices: [1] };
  const out = signedOut({ version: 2, users: [u], preauth: [1], lockouts: { a: 1 } });
  assert.deepEqual(out, { version: 2, users: [{ ...u, sessions: [], trustedDevices: [] }], preauth: [], lockouts: {} });
  assert.equal(docProblem('users.json', out), null); assert.ok(docProblem('users.json', { users: [{ ...u, role: 'editor' }] }));
  assert.equal(countEntries('users.json', out), 1); assert.equal(countEntries('settings.json', { a: 1, b: 2 }), 2);
});

test('sending: waits when asked to, gives up in plain words, never says the code, refuses edits while finishing', async (t) => {
  const code = `mv_${'B'.repeat(43)}`; const link = moveLink('cloud.example', code);
  const put = (n, v) => fs.writeFileSync(path.join(dir, n), JSON.stringify(v));
  put('users.json', { users: [{ id: 'u1', username: 'x', role: 'admin' }] }); put('slides.json', [{ id: 'a' }]);
  let state = null; const waits = []; let answer = null; const steps = [];
  const cloud = {}; const counts = {};
  const m = createMover({
    readState: async () => state, writeState: async (d) => { state = d; }, wait: async (ms) => { waits.push(ms); await cloud.onWait?.(ms); },
    send: async (url, { headers, body }) => {
      const step = url.split('/').at(-1); steps.push(step); const json = (status, b, retryAfter = 0) => ({ status, retryAfter, body: Buffer.from(JSON.stringify(b)) });
      const special = answer?.(step); if (special) return typeof special === 'function' ? special() : json(...special);
      if (step === 'hello') return json(200, { docs: {}, files: null });
      if (step === 'doc') { assert.equal(createHash('sha256').update(body).digest('hex'), headers['x-move-sha']); const n = decodeURIComponent(headers['x-move-name']); counts[n] = countEntries(n, JSON.parse(body)); return json(200, {}); }
      return json(200, { docs: counts, areas: {}, ...(step === 'finish' ? { live: true } : {}) });
    },
  });
  const errors = []; t.mock.method(console, 'error', (...a) => errors.push(a.join(' ')));
  await assert.rejects(async () => m.copy(), /Paste the move link/);
  answer = () => [404, {}]; await m.copy(link); assert.match((await m.status()).error, /does not take this code/);
  answer = () => () => { throw new Error(`connect failed ${code}`); }; await m.copy(); assert.match((await m.status()).error, /connection to the cloud was lost/); assert.equal(waits.length, 4);
  let busy = 2; waits.length = 0; answer = (s) => (s === 'hello' && busy-- > 0 ? [429, { error: 'x' }, 20] : null); await m.copy(); assert.deepEqual(waits, [20_000, 20_000]); assert.ok((await m.status()).result.ok);
  answer = (s) => (s === 'apply' ? [200, { docs: { ...counts, 'slides.json': 0 }, areas: {} }] : null); await m.finish();
  assert.match((await m.status()).error, /not have the same number/); assert.equal(state, null); assert.ok(!steps.includes('finish'));
  const gate = async (method, originalUrl) => { let out = 'next'; await m.gate({ method, originalUrl }, { status: (n) => ({ json: () => { out = n; } }) }, () => {}); return out; };
  let seen; cloud.onWait = async (ms) => { if (ms === 1500) seen = [await gate('POST', '/api/slides'), await gate('GET', '/api/slides')]; };
  // The last answer gets lost, but the cloud did finish: asked again it says so.
  let first = true; answer = (s) => (s !== 'finish' ? null : first ? () => { first = false; throw new Error('lost'); } : [410, { finished: true }]);
  await m.finish(undefined, 'Somebody'); assert.deepEqual(seen, [409, 'next']);
  assert.equal(state.state, 'moved'); assert.equal(state.host, 'cloud.example'); assert.ok(!JSON.stringify(state).includes('mv_'));
  assert.equal(await gate('POST', '/api/slides'), 409); assert.equal(await gate('POST', '/API/slides'), 409); assert.equal(await gate('POST', '/api/system/move/undo'), 'next'); assert.equal(await gate('POST', '/api/screen/alive'), 'next'); assert.equal(await gate('DELETE', '/api/screens/x'), 409);
  await m.undo(); assert.equal(await gate('POST', '/api/slides'), 'next');

  // Every answer to Finish gets lost: nobody knows which of the two is the school, so this one stays shut, also after a restart, until the cloud says it.
  const gone = () => () => { throw new Error('lost'); };
  answer = (s) => (s === 'finish' ? gone() : null); await m.finish(link);
  let s = await m.status(); assert.equal(s.state, 'finishing'); assert.match(s.error, /Press Finish again/); assert.equal(state.state, 'finishing'); assert.ok(!JSON.stringify(state).includes('mv_'));
  assert.equal(await gate('POST', '/api/slides'), 409); assert.equal(await gate('POST', '/api/system/move/undo'), 'next'); assert.deepEqual(await m.note(), { state: 'finishing', host: 'cloud.example' });
  answer = gone; await m.finish(); s = await m.status(); assert.equal(s.state, 'finishing'); assert.doesNotMatch(s.error, /Copy again|Nothing was switched/);
  answer = () => [404, {}]; await m.copy(); s = await m.status(); assert.equal(s.state, 'finishing'); assert.match(s.error, /press Undo/); // the cloud forgot the code: only a person can say it
  const again = createMover({ readState: async () => state, writeState: async (d) => { state = d; }, wait: async () => {}, send: m.send });
  assert.equal(await again.movedTo(), null); assert.equal((await again.status()).needsLink, true); await assert.rejects(async () => again.finish(), /Paste the move link/);
  await assert.rejects(async () => again.finish(moveLink('other.example', code)), /cloud\.example is not finished/);
  answer = () => [410, { finished: true }]; await again.copy(link, 'Somebody'); assert.equal((await again.status()).state, 'moved', 'Copy learns it too'); assert.equal(state.by, 'Somebody');
  await again.undo(); assert.equal(state.state, null);

  // The cloud says it still waits for the move: open again.
  for (const no of [[400, { error: 'The list is not right.' }], [200, { again: { docs: ['slides.json'], files: [] } }]]) {
    answer = (x) => (x === 'finish' ? no : null); await m.finish(link); s = await m.status(); assert.equal(s.state, 'copied'); assert.ok(s.error); assert.equal(state.state, null); assert.equal(await gate('POST', '/api/slides'), 'next');
  }
  answer = (x) => (x === 'finish' ? gone() : null); await m.finish(); assert.equal((await m.status()).state, 'finishing');
  answer = (x) => (x === 'apply' ? gone() : null); await m.finish(); s = await m.status(); assert.equal(s.state, 'copied', 'the first question was answered: still moving'); assert.match(s.error, /Nothing was switched: press Finish again/);
  answer = (x) => (x === 'finish' ? gone() : null); await m.finish(); await m.undo(); assert.equal((await m.status()).state, 'new'); assert.equal(await gate('POST', '/api/slides'), 'next', 'an admin can always take it back');
  assert.ok(!errors.join().includes(code)); assert.ok(!JSON.stringify(await m.status()).includes('mv_'));
});

test('the locked backup file: opens with the password, not with another, not when touched', async () => {
  const f = await sealBackup({ school: 'Made-up', docs: { 'slides.json': [{ id: 'a' }] }, password: 'long enough one' });
  assert.deepEqual((await openBackup(f, 'long enough one')).docs, { 'slides.json': [{ id: 'a' }] });
  await assert.rejects(openBackup(f, 'long enough two'));
  for (const i of [5, 40, f.length - 1, f.length - 20]) { const x = Buffer.from(f); x[i] ^= 1; await assert.rejects(openBackup(x, 'long enough one'), `byte ${i}`); }
  await assert.rejects(openBackup(Buffer.from('nothing'), 'x'), /not a TachTach backup/);
});
