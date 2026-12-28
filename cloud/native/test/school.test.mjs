/** One made-up school: sign in, save, fall asleep, restart, and what is really on the disk. */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { authenticator } from 'otplib';
import { startCloud, storedBytes, PASSWORD } from './lib.mjs';

let cloud; let school;
before(async () => { cloud = await startCloud(); school = await cloud.addSchool({ host: 'one.test' }); });
after(async () => { await cloud.stop(); cloud.remove(); });
const notice = (headlineEn) => ({ kind: 'notice', display: 'slide', content: { headlineEn } });

test('an admin sets up 2-step, signs in with a code, and a nap in between loses nothing', async () => {
  const b = school.browser();
  assert.equal((await b.post('/login', { username: 'admin', password: 'wrong' })).status, 401);
  const first = await b.login('admin');
  assert.equal(first.body.status, 'totp_setup_required');
  await school.nap(); // the half-finished sign-in is a stored document too
  const setup = await b.post('/login/totp-setup', { code: authenticator.generate(first.body.secret) });
  assert.equal(setup.status, 200, setup.text);
  assert.equal((await b.get('/api/me')).status, 200);

  const again = school.browser();
  const r = await again.post('/login', { username: 'admin', password: PASSWORD });
  assert.equal(r.body.status, 'totp_required');
  assert.equal((await again.get('/api/me')).status, 401, 'the password alone is not enough');
  await school.nap();
  assert.equal((await again.post('/login/totp', { code: '000000' })).status, 401);
  const next = authenticator.clone({ epoch: Date.now() + 30_000 }).generate(first.body.secret); // a code works once, so take the next one
  const ok = await again.post('/login/totp', { code: next });
  assert.equal(ok.status, 200, ok.text);
  assert.equal((await again.get('/api/me')).status, 200);
});

test('cookies are locked to this address', async () => {
  const b = school.browser();
  const r = await b.login();
  const session = r.setCookies.find((c) => c.includes('tachtach_session'));
  assert.match(session, /^__Host-tachtach_session=/);
  assert.match(session, /; Secure/i); assert.match(session, /; HttpOnly/i); assert.match(session, /; Path=\//); assert.doesNotMatch(session, /domain=/i);
  assert.equal((await b.get('/api/me')).status, 200);
  // the same value under the old name is worth nothing
  const old = school.browser({ jar: new Map([['tachtach_session', b.jar.get('__Host-tachtach_session')]]) });
  assert.equal((await old.get('/api/me')).status, 401);
  const out = await b.post('/logout');
  assert.ok(out.setCookies.some((c) => /^__Host-tachtach_session=;/.test(c) && /secure/i.test(c)), 'signing out clears the same cookie');
});

test('a saved message is there after a nap, in a new copy of the app', async () => {
  const b = school.browser(); await b.login();
  const born = await school.probe('born');
  const made = await b.post('/api/announcements', notice('Made-up trip on Tuesday'));
  assert.equal(made.status, 201, made.text);
  await school.nap();
  const list = await b.get('/api/announcements');
  assert.equal(list.status, 200, 'still signed in');
  assert.ok(list.text.includes('Made-up trip on Tuesday'));
  assert.notEqual((await school.probe('born')).born, born.born, 'it really was dropped from memory');
});

test('saves at the same moment all arrive', async () => {
  const b = school.browser(); await b.login();
  const all = await Promise.all(Array.from({ length: 12 }, (_, i) => b.post('/api/announcements', notice(`Together ${i}`))));
  assert.deepEqual(all.map((r) => r.status), Array(12).fill(201));
  await school.nap();
  const { text } = await b.get('/api/announcements');
  for (let i = 0; i < 12; i++) assert.ok(text.includes(`"Together ${i}"`), `message ${i}`);
});

test('a save is on disk before the answer, a refused one is an error, and an older one never wins', async () => {
  const b = school.browser(); await b.login();
  await school.probe('fault', { slowDisk: 700 });
  const t = Date.now(); assert.equal((await b.post('/api/announcements', notice('Slow disk'))).status, 201);
  assert.ok(Date.now() - t >= 690, 'the answer waited for the disk');
  await school.probe('fault', { refuse: true });
  assert.equal((await b.post('/api/announcements', notice('Never kept'))).status, 500);
  await school.probe('fault', {});
  assert.ok(!(await b.get('/api/announcements')).text.includes('Never kept'), 'not in memory either');
  await school.probe('twoSaves');
  await school.nap();
  assert.deepEqual(await school.app({ what: 'read', name: 'menu.json' }), { v: 'newer' });
  const { text } = await b.get('/api/announcements');
  assert.ok(text.includes('Slow disk') && !text.includes('Never kept'));
});

test('too big: 9 MB is refused with a clear message and the old one stays', async () => {
  await school.app({ what: 'write', name: 'menu.json', value: { made: 'up' } });
  const r = await school.app({ what: 'write', name: 'menu.json', bytes: 9_000_000 });
  assert.equal(r.ok, false);
  assert.match(r.error, /too big to save \(9\.0 MB, the most is 8 MB\)/);
  assert.deepEqual(await school.app({ what: 'read', name: 'menu.json' }), { made: 'up' });
  assert.deepEqual(await school.app({ what: 'write', name: 'menu.json', bytes: 7_900_000 }), { ok: true });
  await school.nap();
  assert.equal((await school.app({ what: 'read', name: 'menu.json' })).filler.length, 7_900_000, 'just under the limit survives a nap');
  const b = school.browser(); await b.login();
  const health = await b.get('/api/health');
  assert.match(health.text, /Size of \\"menu\\"/, 'the Health page warns');
  await school.app({ what: 'write', name: 'menu.json', value: {} });
});

test('too big from the admin page: the person reads why, not "Failed to save"', async () => {
  const items = Array.from({ length: 79 }, (_, i) => ({ ...notice(`Old ${i}`), id: `old-${i}`, status: 'published', content: { headlineEn: `Old ${i}`, bodyEn: 'x'.repeat(100_000) } }));
  const size = () => JSON.stringify({ version: 1, items }, null, 2).length;
  items[0].content.bodyEn += 'x'.repeat(7_999_900 - size()); // room for a hundred characters more, not for a message
  const full = await cloud.addSchool({ host: 'full.test', docs: { 'announcements.json': { version: 1, items } } });
  const b = full.browser(); await b.login();
  const last = await b.post('/api/announcements', notice('One more'));
  assert.equal(last.status, 413, last.text.slice(0, 200));
  assert.match(last.body.error, /too big to save.*Nothing was changed/);
  assert.equal((await b.get('/api/announcements')).status, 200, 'the school keeps working');
});

test('a full restart of the engine keeps everything', async () => {
  const b = school.browser(); await b.login();
  await b.post('/api/announcements', notice('Before the restart'));
  await cloud.stop();
  const again = await startCloud({ dir: cloud.dir, masterKey: cloud.masterKey });
  const { jar, ip } = b;
  cloud = again;
  const { browser } = await import('./lib.mjs');
  const same = browser(again.mf, 'one.test', { jar, ip });
  const r = await same.get('/api/announcements');
  assert.equal(r.status, 200, 'still signed in');
  assert.ok(r.text.includes('Before the restart') && r.text.includes('Made-up trip on Tuesday'));
  school = { ...school, probe: (w, a) => again.probe(school.id, w, a), app: (a) => again.probe(school.id, 'app', a), nap: () => again.nap(school.id), browser: (o) => browser(again.mf, 'one.test', o) };
});

test('on the disk there is no readable name, message or login', async () => {
  const b = school.browser(); await b.login();
  const secretWords = ['Zevulun-Marker', 'Quarterly-Marker'];
  await b.post('/api/announcements', notice(secretWords[1]));
  await school.app({ what: 'write', name: 'roster.json', value: { people: [{ name: secretWords[0] }] } });
  await cloud.stop();
  const files = storedBytes(cloud.dir);
  assert.ok(files.some((f) => f.bytes.includes('users.json')), 'we are looking at the right files');
  for (const word of [...secretWords, 'Made-Up Admin', 'Made-Up Editor', 'Made-up trip', 'passwordHash', 'previewKey', cloud.masterKey]) {
    for (const enc of ['utf8', 'utf16le']) for (const f of files) assert.ok(!f.bytes.includes(Buffer.from(word, enc)), `"${word}" is readable in ${f.file}`);
  }
  cloud = await startCloud({ dir: cloud.dir, masterKey: cloud.masterKey });
  assert.equal((await cloud.probe(school.id, 'app', { what: 'read', name: 'roster.json' })).people[0].name, secretWords[0]);
});

test('a document moved to another name or another school does not open, and the school does not start on damaged data', async () => {
  const a = await cloud.addSchool({ host: 'a.test' }); const c = await cloud.addSchool({ host: 'c.test' });
  assert.equal((await a.browser().get('/login')).status, 200); assert.equal((await c.browser().get('/login')).status, 200);
  const usersOfA = await a.probe('takeRow', 'users.json');
  await a.probe('swapRows', ['cloud-keys.json', 'roster.json']); await a.nap();
  assert.equal((await a.browser().get('/login')).status, 503, 'renamed inside the school');
  // Everything of school A put into school C, wrapped key included: the vault refuses to open A's key for C.
  const keyOfA = await a.probe('wrapped');
  await cloud.post({ school: c.id, what: 'putBytes', arg: { users: usersOfA.b64, wrapped: keyOfA.b64 } });
  await c.nap();
  const r = await c.browser().get('/login');
  assert.equal(r.status, 503);
  assert.doesNotMatch(r.text, /decrypt|key|Error/i, 'and says nothing about why');
});

test('without the right master key nothing opens and nothing is overwritten', async () => {
  const rows = await cloud.probe(school.id, 'rows');
  await cloud.stop();
  const wrong = await startCloud({ dir: cloud.dir });
  const { browser } = await import('./lib.mjs');
  assert.equal((await browser(wrong.mf, 'one.test').get('/login')).status, 503);
  assert.deepEqual(await wrong.probe(school.id, 'rows'), rows);
  await wrong.stop();
  cloud = await startCloud({ dir: cloud.dir, masterKey: cloud.masterKey });
  assert.equal((await browser(cloud.mf, 'one.test').get('/login')).status, 200, 'and with the right one it is back');
});

test('a school that is not set up, and setting one up twice', async () => {
  await (await cloud.registry()).put('host:empty.test', JSON.stringify({ id: 's-empty000000' }));
  const { browser, madeUpSchool } = await import('./lib.mjs');
  const r = await browser(cloud.mf, 'empty.test').get('/login');
  assert.equal(r.status, 503);
  const twice = await cloud.post({ school: school.id, provision: await madeUpSchool() });
  assert.match(twice.threw, /already exists/);
});

test('a set-up that fails half way leaves nothing and can be tried again', async () => {
  const { browser, madeUpSchool } = await import('./lib.mjs');
  const id = 's-retry000000'; await (await cloud.registry()).put('host:retry.test', JSON.stringify({ id }));
  const docs = await madeUpSchool();
  const big = await cloud.post({ school: id, provision: { ...docs, 'zz.json': 'x'.repeat(8_100_000) } });
  assert.match(big.threw, /too big to save/);
  assert.deepEqual(await cloud.probe(id, 'rows'), []);
  const b = browser(cloud.mf, 'retry.test');
  assert.equal((await b.get('/login')).status, 503);
  assert.deepEqual(await cloud.post({ school: id, provision: docs }), { ok: true });
  assert.equal((await b.login()).body.status, 'authenticated');
});

test('one damaged list does not take the school offline', async () => {
  const s = await cloud.addSchool({ host: 'odd.test', docs: { 'schedule.json': 'not an object' } });
  const b = s.browser();
  assert.equal((await b.login()).body.status, 'authenticated');
  assert.equal((await b.post('/api/announcements', notice('Still works'))).status, 201);
  assert.ok((await s.probe('logs')).some((l) => l.includes('[setup]')), 'and it is in the log');
});
