/** Limits at the front door: they count before a school wakes, per school and address, and one visitor's flood is nobody else's problem. */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { startCloud } from './lib.mjs';
import { addressGroup } from '../src/front.mjs';

let cloud; let one; let two;
before(async () => {
  cloud = await startCloud({ limits: { LIMIT_ALL: 30, LIMIT_GET_IN: 5, LIMIT_LINE: 4, LIMIT_PASSWORD: 12, LIMIT_LIVE: 6 } });
  one = await cloud.addSchool({ host: 'one.test' }); two = await cloud.addSchool({ host: 'two.test' });
});
after(async () => { await cloud.stop(); cloud.remove(); });
const many = async (n, f) => { const out = []; for (let i = 0; i < n; i++) out.push((await f(i)).status); return out; };

test('IPv6 counts per /48, however it is written', () => {
  assert.equal(addressGroup('2001:db8:1:2::5'), addressGroup('2001:0db8:0001:ffff:1:2:3:4'));
  assert.notEqual(addressGroup('2001:db8:1::5'), addressGroup('2001:db8:2::5'));
  assert.equal(addressGroup('2001:db8::7'), '2001:db8:0');
  assert.equal(addressGroup('::ffff:203.0.113.9'), '203.0.113.9');
  assert.equal(addressGroup(null), 'none');
});

test('too many sign-in tries from one address: 429, also from the rest of its /48, and nobody else notices', async () => {
  const b = one.browser({ ip: '2001:db8:5:1::1' });
  const got = await many(9, () => b.post('/login', { username: 'admin', password: 'wrong' }));
  assert.equal(got.filter((s) => s === 429).length >= 4, true, String(got));
  const r = await one.browser({ ip: '2001:db8:5:9::7' }).post('/login', { username: 'admin', password: 'wrong' });
  assert.equal(r.status, 429); assert.equal(r.headers.get('retry-after'), '60');
  assert.notEqual((await one.browser({ ip: '198.51.100.20' }).post('/login', { username: 'nobody', password: 'x' })).status, 429);
  assert.notEqual((await two.browser({ ip: '2001:db8:5:1::1' }).post('/login', { username: 'nobody', password: 'x' })).status, 429);
  assert.notEqual((await b.get('/login')).status, 429, 'the page itself still opens');
});

test('guessing the live word is a try to get in too', async () => {
  const b = one.browser({ ip: '198.51.100.31' });
  assert.equal((await many(9, (i) => b.get(`/live/blue-river-${i}`))).at(-1), 429);
});

test('a flood does not wake the school', async () => {
  const ip = '198.51.100.40'; const b = two.browser({ ip });
  await many(40, () => b.get('/api/state'));
  await two.nap();
  assert.deepEqual([...new Set(await many(10, () => b.get('/api/state')))], [429]);
  assert.equal((await two.probe('born')).awake, false, 'still asleep');
});

test('wrong passwords from many addresses at once: the school stays quick for people who are signed in', async (t) => {
  const s = await cloud.addSchool({ host: 'busy.test' });
  const staff = s.browser({ ip: '198.51.100.60' }); await staff.login(); // one of the 12
  const began = Date.now(); await s.browser({ ip: '203.0.115.1' }).post('/login', { username: 'nobody', password: 'wrong' }); const one = Date.now() - began; // how long one real check takes on this machine
  const flood = Promise.all(Array.from({ length: 60 }, (_, i) => s.browser({ ip: `203.0.114.${i}` }).post('/login', { username: `kid${i}`, password: 'wrong' })));
  const slow = [];
  for (let i = 0; i < 8; i++) { const t = Date.now(); assert.equal((await staff.get('/api/state')).status, 200); slow.push(Date.now() - t); }
  const got = (await flood).map((r) => r.status);
  assert.ok(got.filter((x) => x === 429).length >= 48, String(got));
  t.diagnostic(`answers: ${slow} ms`);
  assert.ok(Math.max(...slow) < 5 * one + 500, `slowest answer ${Math.max(...slow)} ms, one check ${one} ms`); // the one at work and three in the queue
});

test('a flood of strangers does not use up the counter of the staff', async () => {
  const small = await startCloud({ limits: { LIMIT_SCHOOL: 20 } });
  try {
    const s = await small.addSchool({ host: 'small.test' });
    const staff = s.browser({ ip: '198.51.100.61' }); await staff.login();
    const got = await many(40, (i) => s.browser({ ip: `203.0.113.${i}` }).get('/login'));
    assert.equal(got.at(-1), 429);
    assert.equal((await staff.get('/api/state')).status, 200);
  } finally { await small.stop(); small.remove(); }
});

test('one address can not use up the sign-ins of the whole school, and a page gets a readable answer', async () => {
  const c = await startCloud({ limits: { LIMIT_PASSWORD_ONE: 5, LIMIT_PASSWORD: 12 } });
  try {
    const s = await c.addSchool({ host: 'fair.test' });
    const bad = s.browser({ ip: '198.51.100.70' });
    await many(30, (i) => bad.post('/login', { username: `kid${i}`, password: 'x' }));
    assert.equal((await s.browser({ ip: '198.51.100.71' }).login()).status, 200);
  } finally { await c.stop(); c.remove(); }
  const b = two.browser({ ip: '198.51.100.72' });
  let r; for (let i = 0; i < 9; i++) r = await b.get('/live/some-word', { headers: { accept: 'text/html' } });
  assert.equal(r.status, 429); assert.match(r.text, /One moment/);
});
