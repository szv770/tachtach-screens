/** The front door and local trust: strangers, spoofed headers, unknown addresses, cross-site requests, public files. */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { madeUpSchool, startCloud } from './lib.mjs';

let cloud; let school;
before(async () => { cloud = await startCloud({ extraEnv: { SOME_SECRET: 'worker-env-marker-5521' } }); school = await cloud.addSchool({ host: 'one.test' }); });
after(async () => { await cloud.stop(); cloud.remove(); });

const TV_ONLY = [
  ['GET', '/screen'], ['GET', '/SCREEN/'], ['GET', '/screen?preview=true'], ['GET', '/stream'], ['GET', '/stream/'], ['GET', '/api/state'], ['GET', '/API/State'], ['GET', '/api/kiddush-levana/shown'],
  ['GET', '/api/google-album/x/photos'], ['GET', '/api/rss/cache/x'], ['GET', '/google-photos/x/y.jpg'], ['GET', '/api/screen/video-link'], ['GET', '/api/screen/state'],
  ['POST', '/api/screen/report'], ['POST', '/api/screen/alive'], ['GET', '/live-line'],
];
const LOOK_LOCAL = [
  {}, { host: 'localhost:3000' }, { host: '127.0.0.1' }, { host: '[::1]:3000' }, { 'x-forwarded-for': '127.0.0.1' }, { forwarded: 'for=127.0.0.1;host=localhost' }, { 'x-real-ip': '127.0.0.1' }, { 'cf-connecting-ip': '127.0.0.1' }, { 'cf-connecting-ip': null },
  { 'x-forwarded-host': 'localhost', 'x-forwarded-proto': 'http' }, { 'x-tt-internal': 'a'.repeat(64) }, { 'x-tt-anything': '1', 'x-tt-school': 's-00000000' }, { 'x-original-url': '/api/state', 'x-rewrite-url': '/api/state' },
];

test('nobody outside is "the TV on this machine", whatever the request says', async () => {
  assert.equal(await school.app({ what: 'local' }), false, 'not even a perfect local request, asked inside the app');
  for (const headers of LOOK_LOCAL) {
    for (const [method, url] of TV_ONLY) {
      const r = await school.browser().go(method, url, { headers: { ...headers }, body: method === 'POST' ? {} : undefined });
      if (/^\/screen\/?$/i.test(url)) assert.equal(r.headers.get('location'), '/tv'); else // the welcome page of a new TV, no school data (its two pages: screens.test.mjs)
      assert.equal(r.status, 404, `${method} ${url} with ${JSON.stringify(headers)} gave ${r.status}`);
    }
  }
});

test('the TV-only routes stay 404 for signed-in people too; the admin preview keeps working', async () => {
  const b = school.browser(); await b.login();
  for (const [m, u] of [['GET', '/api/screen/video-link'], ['GET', '/api/screen/state'], ['POST', '/api/screen/report'], ['POST', '/api/screen/alive']]) assert.equal((await b.go(m, u, { body: m === 'POST' ? {} : undefined })).status, 404, u);
  assert.equal((await b.get('/screen?preview=true')).status, 200);
  assert.equal((await b.get('/stream')).status, 204, 'no live stream yet: the browser is told to stop asking');
});

test('the live view is off until an admin turns it on, as on the Pi', async () => {
  const b = school.browser();
  assert.equal((await b.get('/live/word')).status, 404);
  assert.equal((await b.get('/live')).status, 200, 'the page that asks for the word is public and says nothing');
  assert.equal((await b.get('/api/state')).status, 404);
});

test('the proof for the app calling itself is worthless from outside', async () => {
  const proof = await school.app({ what: 'internalHeaders' });
  const headers = { ...proof, authorization: 'Bearer ttk_made_up_key_made_up_key_made_up' };
  const r = await school.browser().get('/api/settings', { headers });
  assert.equal(r.status, 401);
  assert.match(r.text, /through the \/mcp address/, 'treated as a direct call, not as our own');
});

test('unknown addresses: plain 404, no school wakes, nothing told', async () => {
  const { browser } = await import('./lib.mjs');
  for (const host of ['nobody.test', 'one.test.evil.test', 'two.one.test', 'localhost', '127.0.0.1']) {
    for (const url of ['/', '/login', '/sw.js', '/api/state']) {
      const r = await browser(cloud.mf, host).get(url, { headers: { host: 'one.test', 'x-forwarded-host': 'one.test' } });
      if (r.status !== 404) assert.fail(`${host}${url} gave ${r.status}`);
      assert.equal(r.text, 'Not found');
    }
  }
  const reg = await cloud.registry();
  for (const [i, bad] of [{ id: '../s-1' }, { id: 'S-UPPER' }, {}, { id: school.id, off: true }].entries()) {
    await reg.put(`host:bad${i}.test`, JSON.stringify(bad)); // a new address each time: the answer is kept for a minute
    assert.equal((await browser(cloud.mf, `bad${i}.test`).get('/login')).status, 404, JSON.stringify(bad));
  }
});

test('http is sent to https', async () => {
  const r = await cloud.mf.dispatchFetch('http://one.test/login?next=/admin', { redirect: 'manual' });
  assert.equal(r.status, 308); assert.equal(r.headers.get('location'), 'https://one.test/login?next=/admin');
});

test('public program files come without waking the school; page shells are not among them', async () => {
  const quiet = await cloud.addSchool({ host: 'quiet.test' }); await quiet.nap();
  const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '../out/assets');
  const js = fs.readdirSync(path.join(out, 'assets')).find((f) => f.endsWith('.js'));
  const b = quiet.browser();
  const r = await b.get(`/assets/${js}`);
  assert.equal(r.status, 200); assert.match(r.headers.get('cache-control'), /immutable/); assert.match(r.headers.get('content-type'), /javascript/); assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal((await b.get('/sw.js')).headers.get('cache-control'), 'no-cache');
  assert.equal((await b.get('/manifest.webmanifest')).status, 200);
  assert.equal((await quiet.probe('born')).awake, false);
  assert.ok(!fs.existsSync(path.join(out, 'src')));
  for (const u of ['/src/admin/index.html', '/src/screen/index.html', '/assets/../src/admin/index.html', '/assets/%2e%2e/src/admin/index.html', '/index.html', '/data/users.json', '/uploads/../users.json', '/fonts/%2e%2e%2fusers.json']) assert.equal((await b.get(u)).status, 404, u);
  const admin = await b.get('/admin'); assert.equal(admin.status, 302); assert.equal(admin.headers.get('location'), '/login');
});

test('a change must come from this exact address', async () => {
  const b = school.browser(); await b.login();
  const change = (origin) => b.patch('/api/settings', { showSeconds: true }, { headers: { origin } });
  for (const origin of ['https://evil.test', 'https://one.test.evil.test', 'http://one.test', 'https://one.test:8443', 'null', null, '']) assert.equal((await change(origin)).status, 403, String(origin));
  const login = await b.post('/login', { username: 'editor', password: 'x' }, { headers: { origin: 'https://evil.test' } });
  assert.equal(login.status, 403);
  assert.equal((await b.post('/api/announcements', { kind: 'notice', content: { headlineEn: 'x' } })).status, 201, 'our own page');
  assert.equal((await b.post('/api/announcements', { kind: 'notice', content: { headlineEn: 'x' } }, { headers: { 'x-csrf-token': 'wrong' } })).status, 403, 'the CSRF token still counts');
});

test('wrong passwords lock the address Cloudflare saw, not one the visitor made up', async () => {
  const target = await cloud.addSchool({ host: 'lock.test' });
  const attacker = target.browser({ ip: '198.51.100.7' });
  let last; for (let i = 0; i < 9; i++) last = await attacker.post('/login', { username: 'editor', password: 'bad' }, { headers: { 'x-forwarded-for': `10.0.0.${i}`, 'x-real-ip': `10.0.1.${i}` } });
  assert.equal(last.status, 429);
  await target.nap();
  assert.equal((await attacker.post('/login', { username: 'editor', password: 'bad' })).status, 429, 'the lock survives a nap');
  assert.equal((await target.browser({ ip: '198.51.100.8' }).login()).status, 200, 'someone at another address still gets in');
});

test('what is not there says so, and only to someone who may use it', async () => {
  const token = randomBytes(32).toString('hex'); const later = await cloud.addSchool({ host: 'later.test', docs: await madeUpSchool({ adminToken: token }) });
  const boss = later.browser({ jar: new Map([['__Host-tachtach_session', token]]) }); await boss.get('/api/state');
  const r = await boss.post('/api/system/update', 'x', { headers: { 'content-type': 'text/plain' } });
  assert.equal(r.status, 501); assert.match(r.body.error, /not available in the cloud version yet/);
  assert.equal((await boss.post('/API/System/Update/', {})).status, 501, 'spelling does not get around it');
  const b = school.browser(); await b.login();
  assert.equal((await b.post('/api/system/update', {})).status, 403, 'an editor may not, cloud or not');
  assert.equal((await school.browser().post('/api/system/update', {})).status, 401);
});

test('the app can not see our secrets', async () => {
  const r = await school.app({ what: 'secrets', markers: [cloud.masterKey, 'worker-env-marker-5521', 'MASTER_KEY', 'VAULT'] });
  assert.deepEqual(r.hasMarker, []);
  assert.deepEqual(Object.keys(r.env).sort(), ['NODE_ENV', 'TACHTACH_CLOUD_NATIVE', 'TACHTACH_DATA_DIR', 'TACHTACH_PDF', 'TZ']);
  assert.deepEqual(r.globalEnv.sort(), Object.keys(r.env).sort());
  for (const m of ['cloudflare:workers', 'child_process', 'worker_threads', 'module', 'vm']) assert.equal(r.tries[m], 'refused', m);
  assert.doesNotMatch(await fs.promises.readFile(path.join(path.dirname(fileURLToPath(import.meta.url)), '../out/app.mjs'), 'utf8'), /MASTER_KEY|cloudflare:workers/);
});

test('the vault has no web page, and what would be deployed has no test door', async () => {
  const vault = await cloud.mf.getWorker('tachtach-vault');
  assert.equal((await vault.fetch('https://anything.test/schoolKey')).status, 404);
  const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '../out');
  assert.doesNotMatch(fs.readFileSync(path.join(out, 'worker.js'), 'utf8'), /probe\.test|unknown probe/);
  assert.match(fs.readFileSync(path.join(out, '../wrangler.vault.jsonc'), 'utf8'), /"workers_dev": false/, 'the vault has no web address');
  for (const f of ['wrangler.jsonc', 'wrangler.vault.jsonc', 'setup/wrangler.door.jsonc']) {
    const c = fs.readFileSync(path.join(out, '..', f), 'utf8');
    assert.match(c, /"preview_urls": false/, f); assert.match(c, /"observability": \{ "enabled": false \}/, `${f}: no request logs`);
  }
});
