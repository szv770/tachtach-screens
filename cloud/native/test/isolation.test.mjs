/** Six made-up schools in one process, in six time zones, awake together: nothing may cross over. */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { startCloud } from './lib.mjs';

const ZONES = { ny: 'America/New_York', la: 'America/Los_Angeles', jm: 'Asia/Jerusalem', sy: 'Australia/Sydney', ln: 'Europe/London', in: 'Asia/Kolkata' };
const names = Object.keys(ZONES);
let cloud; const at = {};
const each = (fn) => Promise.all(names.map((n) => fn(n, at[n])));
before(async () => {
  cloud = await startCloud();
  await each(async (n) => { at[n] = await cloud.addSchool({ host: `${n}.test`, timezone: ZONES[n] }); at[n].b = at[n].browser(); });
  await each((n, s) => s.b.login());
});
after(async () => { await cloud.stop(); cloud.remove(); });
const notice = (headlineEn) => ({ kind: 'notice', content: { headlineEn } });

async function nothingCrossed(round) {
  await each(async (n, s) => {
    const { status, text } = await s.b.get('/api/state');
    assert.equal(status, 200, `${n} signed in, round ${round}`);
    for (const other of names) assert.equal(text.includes(`only-${other}-${round}`), other === n, `${other}'s message in ${n}, round ${round}`);
  });
}

test('messages written at the same moment stay in their own school, awake and after naps', async () => {
  for (let round = 0; round < 4; round++) {
    const made = await each((n, s) => s.b.post('/api/announcements', notice(`only-${n}-${round}`)));
    assert.deepEqual(made.map((r) => r.status), names.map(() => 201));
    await nothingCrossed(round);
    await Promise.all(names.filter((_, i) => (i + round) % 2).map((n) => at[n].nap())); // some asleep, some awake
    await nothingCrossed(round);
  }
  const folders = await each((n, s) => s.app({ what: 'secrets' }).then((r) => r.env.TACHTACH_DATA_DIR));
  assert.equal(new Set(folders).size, names.length, 'each has its own folder');
});

test('each school lives in its own time zone while all are awake', async () => {
  const now = '2027-01-15T20:30:00Z';
  const want = { ny: 15, la: 12, jm: 22, sy: 7, ln: 20, in: 2 };
  for (let i = 0; i < 3; i++) {
    const seen = await each((n, s) => s.app({ what: 'time', at: now }));
    names.forEach((n, k) => {
      assert.equal(seen[k].hours, want[n], n); assert.equal(seen[k].zone, new Intl.DateTimeFormat('en', { timeZone: ZONES[n] }).resolvedOptions().timeZone); assert.equal(seen[k].TZ, ZONES[n]);
      assert.equal(seen[k].intl, seen[k].locale.split(', ')[1].replace(/:\d\d /, ' '), 'Intl and Date agree'); assert.equal(seen[k].localeUtc, '8:30:00 PM'); assert.equal(seen[k].localeUndefined, seen[k].locale.split(', ')[1]);
    });
  }
});

test('a login of one school is nothing in another', async () => {
  await each(async (n) => {
    const other = names[(names.indexOf(n) + 1) % names.length];
    const stolen = at[other].browser({ jar: new Map(at[n].b.jar) });
    for (const u of ['/api/me', '/api/settings']) assert.equal((await stolen.get(u)).status, 401);
    assert.equal((await stolen.get('/api/state')).status, 404);
    assert.equal((await stolen.post('/api/announcements', notice('x'))).status, 401);
  });
});

test('a change of time zone takes effect by itself', async () => {
  const s = await cloud.addSchool({ host: 'moves.test', timezone: 'America/New_York' });
  await s.app({ what: 'read', name: 'settings.json' });
  const settings = await s.app({ what: 'read', name: 'settings.json' });
  const save = (timezone) => s.app({ what: 'write', name: 'settings.json', value: { ...settings, location: { ...settings.location, timezone } } });
  await save('Asia/Jerusalem');
  assert.equal((await s.browser().get('/login')).status, 200);
  assert.equal((await s.app({ what: 'time', at: '2027-01-15T12:00:00Z' })).zone, 'Asia/Jerusalem');
  await save('Not/AZone');
  assert.equal((await s.browser().get('/login')).status, 200, 'a nonsense zone does not stop the school');
  assert.equal((await s.app({ what: 'time', at: '2027-01-15T12:00:00Z' })).zone, 'America/New_York');
});
