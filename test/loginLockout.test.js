import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

// Scratch data dir (the real data/ is never touched); must be set before storage.js loads.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-lock-'));
process.env.TACHTACH_DATA_DIR = dir;
const { default: express } = await import('express');
const { default: cookieParser } = await import('cookie-parser');
await import('../src/server/asyncErrors.js');
const { default: users } = await import('../src/server/users.js');
const { default: authRouter, IP_LIMIT } = await import('../src/server/routes/auth.js');
const { TRUST_PROXY_SETTING } = await import('../src/server/clientIp.js');

const PW = 'correct horse battery staple';
const app = express();
app.set('trust proxy', TRUST_PROXY_SETTING);
app.use(express.json());
app.use(cookieParser());
app.use(authRouter);
const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
test.after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

// every request comes "through the tunnel" from one shared school address
const post = (p, body, cookie = '', ip = '203.0.113.7') => new Promise((resolve, reject) => {
  const data = JSON.stringify(body);
  const q = http.request({ port: server.address().port, host: '127.0.0.1', path: p, method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data), 'x-forwarded-for': ip, cookie } }, (res) => {
    let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => resolve({ status: res.statusCode, body: b ? JSON.parse(b) : null, setCookie: res.headers['set-cookie'] || [] }));
  });
  q.on('error', reject); q.end(data);
});

test('M5: a shared address cannot lock the real admin out; brute force still stops at the ceiling', async () => {
  const hash = await users.hashPassword(PW);
  await users.bootstrapAdmin({ passwordHash: hash, username: 'admin', name: 'Admin' });
  await users.createUser({ name: 'Second', username: 'second' }); // two people, so a username is asked
  const admin = (await users.listUsers()).find((u) => u.username === 'admin');

  // a student on the same Wi-Fi spams made-up names: 40 failures (the old limit was 20 -> 1 hour lock)
  for (let i = 0; i < 40; i++) assert.equal((await post('/login', { username: 'kid' + i, password: 'x' })).status, 401);
  const ok = await post('/login', { username: 'admin', password: PW });
  assert.equal(ok.status, 200, 'the right password still gets in after 40 stray failures');

  // one person guessing one account is stopped quickly (per person + address)
  for (let i = 0; i < 8; i++) await post('/login', { username: 'second', password: 'guess' + i });
  assert.equal((await post('/login', { username: 'second', password: 'guess-next' })).status, 429);

  // a sustained flood reaches the address ceiling; then even the right password is refused ...
  for (let i = 0; i < IP_LIMIT.max; i++) await post('/login', { username: 'bot' + i, password: 'x' });
  assert.equal((await post('/login', { username: 'admin', password: PW })).status, 429);
  // ... except from a browser that already proved 2-step for that person (trusted-device cookie)
  const token = await users.trustDevice(admin.id);
  await users.updateUser(admin.id, { totpEnabled: true }).catch(() => {});
  const withDevice = await post('/login', { username: 'admin', password: PW }, `tachtach_trusted_device=${token}`);
  assert.notEqual(withDevice.status, 429);
  assert.equal((await post('/login', { username: 'admin', password: 'wrong' }, `tachtach_trusted_device=${token}`)).status, 401, 'a wrong password is still wrong');
});

test('tries sent at the same moment do not beat the lock, and a flood is refused instead of piling up', async () => {
  await users.clearAllFailures();
  await users.setPasswordHash((await users.listUsers()).find((u) => u.username === 'second').id, await users.hashPassword(PW));
  const got = (await Promise.all(Array.from({ length: 30 }, (_, i) => post('/login', { username: 'second', password: `guess${i}` }, '', '203.0.113.50')))).map((r) => r.status);
  assert.ok(got.filter((s) => s === 401).length <= 8, String(got));
  assert.equal(got.filter((s) => s === 401 || s === 429).length, 30);
  assert.equal((await post('/login', { username: 'second', password: PW }, '', '203.0.113.51')).status, 200, 'from another address the person still gets in');
});

test('2-step codes: a few per password, and changing the address does not give more', async () => {
  await users.clearAllFailures();
  const { authenticator } = await import('otplib');
  const u = await users.createUser({ name: 'Coded', username: 'coded', role: 'admin' });
  await users.setPasswordHash(u.id, await users.hashPassword(PW));
  const enr = await users.beginTotpEnrollment(u.id);
  assert.equal(await users.confirmTotp(u.id, authenticator.generate(enr.secret)), true);
  const signIn = async (ip) => (await post('/login', { username: 'coded', password: PW }, '', ip)).setCookie.map((c) => c.split(';')[0]).find((c) => c.startsWith('tachtach_preauth='));
  let n = 0; const wrong = (cookie) => post('/login/totp', { code: '000000' }, cookie, `198.51.100.${++n}`);

  const first = await signIn('198.51.100.200');
  const many = await Promise.all(Array.from({ length: 20 }, () => wrong(first)));
  assert.equal(many.filter((r) => r.body.error === 'Invalid authentication code.').length, 5, 'five are looked at');
  assert.match((await wrong(first)).body.error, /sign in again/);

  const second = await signIn('198.51.100.201');
  for (let i = 0; i < 5; i++) assert.equal((await wrong(second)).status, 401);
  const third = await signIn('198.51.100.202');
  const r = await wrong(third);
  assert.equal(r.status, 429); assert.match(r.body.error, /an hour/);
  const token = await users.trustDevice(u.id);
  assert.equal((await post('/login', { username: 'coded', password: PW }, `tachtach_trusted_device=${token}`, '198.51.100.203')).body.status, 'authenticated', 'a device that already proved 2-step still gets in');
});
