/** Phone alerts: a TV that is gone, back again, old zmanim. First the rules alone with pretend times, then the whole way in the real engine, to a made-up phone that opens the message. */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, createPublicKey, randomBytes, verify } from 'node:crypto';
import { createRequire } from 'node:module';
import { judge, resting, LOOK_MS, SURE_MS, BACK_MS } from '../app/alerts.mjs';
import { makeSchoolDate } from '../src/schoolTime.mjs';
import { isYomTov } from '../../../src/shared/chazan.js';
import { startCloud, madeUpSchool } from './lib.mjs';

const MIN = 60_000; const HOUR = 60 * MIN; const D = makeSchoolDate('America/New_York');
const at = (s) => new D(`${s}:00`).getTime();
const WED = at('2027-01-13T10:00'); // an ordinary Wednesday
const FRI = { candleLighting: '4:32 PM', sunset: '4:50 PM', tzeit7083deg: '5:25 PM' }; const SHABBOS = { sunset: '4:51 PM', restEnds: '5:36 PM' };
const awake = () => false;
/** A school that is looked at whenever the state asks for it (or at the times given). tvs(now) = { name: last seen, or 'on' }. */
function run({ from, to, tvs, paused = awake, zmanim = (now) => ({ today: SHABBOS, fetchedAt: new D(now - HOUR).toISOString() }), looks = [], state = null }) {
  const sent = []; const wakes = []; let now = from;
  while (now <= to) {
    wakes.push(now); const seen = tvs(now);
    const screens = Object.entries(seen).map(([name, v]) => ({ id: name, name, online: typeof v === 'object', lastSeenAt: new Date(typeof v === 'object' ? now : v).toISOString() }));
    const r = judge({ screens, paused, zmanim: zmanim(now), since: Object.fromEntries(Object.entries(seen).filter(([, v]) => typeof v === 'object').map(([k, v]) => [k, v.on])), state, now, D });
    state = JSON.parse(JSON.stringify(r.state)); for (const s of r.say) sent.push({ ...s, now });
    now = Math.min(state.next ?? Infinity, ...looks.filter((l) => l > now), now + 30 * MIN); // the ordinary alarms come every half hour
  }
  return { sent, wakes, state };
}
const on = (since = 0) => ({ on: since });

test('a TV that stops answering: one alert with its name after some minutes, then quiet, and one when it is back', () => {
  const off = WED + 7 * MIN; const back = WED + 200 * MIN;
  const { sent, wakes } = run({ from: WED, to: WED + 5 * HOUR, looks: [back + BACK_MS], tvs: (now) => ({ Hallway: now < off ? on() : now < back ? off : on(back), Lobby: on() }) });
  assert.deepEqual(sent.map((s) => [s.title, s.body, s.tag]), [['Screen offline', 'Hallway has not been connected for a few minutes.', 'screen-offline'], ['Screen is back online', 'Hallway reconnected.', 'screen-offline']]);
  assert.ok(sent[0].now - off >= 5 * MIN && sent[0].now - off <= LOOK_MS + SURE_MS, `${(sent[0].now - off) / MIN} minutes`); assert.ok(sent[1].now - back <= 2 * MIN);
  assert.ok(wakes.length <= 5 * 4 + 6, `${wakes.length} looks in five hours`);
});

test('a short break says nothing, also when the time it was last here was never written down (a new version of the program)', () => {
  const none = run({ from: WED, to: WED + HOUR, looks: [WED + 20 * MIN], tvs: (now) => ({ Hallway: now >= WED + 20 * MIN && now < WED + 22 * MIN ? WED - 3 * 24 * HOUR : on() }) });
  assert.deepEqual(none.sent, []); assert.deepEqual(none.state.tvs, {});
});

test('a power cut: one message for all, and one when they are back; a second TV that goes later is named with the first', () => {
  const off = WED + 7 * MIN; const back = WED + HOUR + 10_000; const names = ['Hallway', 'Lobby', 'Gym', 'Office', 'Library'];
  const cut = run({ from: WED, to: WED + 2 * HOUR, looks: [back + BACK_MS], tvs: (now) => Object.fromEntries(names.map((n, i) => [n, now < off + i * 6000 ? on() : now < back + i * 8000 ? off + i * 6000 : on(back + i * 8000)])) });
  assert.deepEqual(cut.sent.map((s) => [s.title, s.body]), [['5 screens offline', 'Hallway, Lobby, Gym and 2 more have not been connected for a few minutes.'], ['5 screens are back online', 'Hallway, Lobby, Gym and 2 more reconnected.']]);
  const two = run({ from: WED, to: WED + 3 * HOUR, tvs: (now) => ({ Hallway: now < off ? on() : off, Lobby: now < off + HOUR ? on() : now < off + 2 * HOUR ? off + HOUR : on(off + 2 * HOUR), Gym: on() }) });
  assert.deepEqual(two.sent.map((s) => s.body), ['Hallway has not been connected for a few minutes.', 'Lobby and Hallway have not been connected for a few minutes.', 'Lobby reconnected. Still offline: Hallway.']);
  assert.equal(two.sent[1].renotify, true, 'it takes the place of the first on the phone, and must still be heard');
});

test('off-hours, a pause and a disconnected TV: nothing; off through the night and still off in the morning: one', () => {
  const night = at('2027-01-13T22:00'); const day = at('2027-01-14T07:00'); const dark = (ms) => ms >= night && ms < day;
  const seen = night + HOUR; const later = run({ from: night - HOUR, to: day + 2 * HOUR, paused: dark, tvs: (now) => ({ Hallway: now < seen ? on() : seen, Lobby: now < seen || now > day + 10 * MIN ? on() : seen }) });
  assert.deepEqual(later.sent.map((s) => s.body), ['Hallway has not been connected for more than an hour.']); assert.ok(later.sent[0].now >= day + 15 * MIN && later.sent[0].now <= day + 40 * MIN);
  assert.ok(later.wakes.filter((w) => w > night && w < day).length <= 19, 'no looks of its own at night');
  assert.deepEqual(run({ from: WED, to: WED + 6 * HOUR, paused: () => true, tvs: () => ({ Hallway: WED - HOUR }) }).sent, []);
  const gone = run({ from: WED, to: WED + 3 * HOUR, tvs: (now) => (now < WED + HOUR ? { Hallway: WED - HOUR, Lobby: on() } : { Lobby: on() }) }); assert.equal(gone.sent.length, 1); assert.deepEqual(gone.state.tvs, {});
});

test('Shabbos: nothing is sent; afterwards only what is still true', () => {
  const from = at('2027-01-15T15:00'); const candles = at('2027-01-15T16:32'); const night = at('2027-01-16T17:36'); const to = at('2027-01-16T22:00');
  const zmanim = (now) => ({ today: now < at('2027-01-16T00:01') ? FRI : SHABBOS, fetchedAt: new Date(now - 40 * MIN).toISOString() });
  const r = run({ from, to, zmanim, tvs: (now) => ({ Hallway: now < candles + HOUR ? on() : candles + HOUR, Lobby: now < candles + HOUR || now > night - HOUR ? on() : candles + HOUR, Gym: now < from + 20 * MIN || now > night - HOUR ? on() : from + 20 * MIN }) });
  for (const s of r.sent) assert.ok(s.now < candles || s.now >= night, `${new Date(s.now).toISOString()} ${s.body}`);
  assert.deepEqual(r.sent.map((s) => s.body), ['Gym has not been connected for a few minutes.', 'Gym reconnected.', 'Hallway has not been connected for more than an hour.']);
  const old = run({ from: candles - 30 * MIN, to, zmanim: () => ({ today: FRI, fetchedAt: new Date(from - 24 * HOUR).toISOString() }), tvs: () => ({ Hallway: from - HOUR }) });
  assert.deepEqual(old.sent.map((s) => [s.now >= at('2027-01-16T22:30'), s.title]), [], 'times that are old: a wide window, from half past three to half past ten at night');
});

test('when is it Shabbos or Yom Tov, with good, old and no times', () => {
  const z = (today, s) => ({ today, fetchedAt: new Date(at(s) - HOUR).toISOString() }); const is = (s, zm) => resting(at(s), zm, D);
  assert.deepEqual([is('2027-01-15T16:31', z(FRI, '2027-01-15T16:31')), is('2027-01-15T16:32', z(FRI, '2027-01-15T16:32')), is('2027-01-16T17:35', z(SHABBOS, '2027-01-16T17:35')), is('2027-01-16T17:36', z(SHABBOS, '2027-01-16T17:36'))], [false, true, true, false]);
  for (const none of [null, { today: null }, { today: FRI, fetchedAt: '2027-01-10T10:00:00Z' }, z({ tzeit7083deg: '5:26 PM', sunset: '4:51 PM' }, '2027-01-16T20:00')]) assert.deepEqual([is('2027-01-15T15:30', none?.fetchedAt > '2027-01-15' ? null : none), is('2027-01-16T20:00', none), is('2027-01-16T22:30', none), is('2027-01-13T12:00', none)], [true, true, false, false], JSON.stringify(none));
  assert.ok(isYomTov('2027-04-22')); assert.ok(is('2027-04-22T12:00', null) && is('2027-04-21T19:30', null) && is('2027-04-22T23:59', null), 'both days of Pesach, and the night between them');
});

test('zmanim that are too old: one alert, as on the Pi', () => {
  const last = WED - 11 * HOUR; const r = run({ from: WED, to: WED + 5 * HOUR, zmanim: (now) => ({ today: SHABBOS, fetchedAt: new Date(now < WED + 4 * HOUR ? last : now).toISOString() }), tvs: () => ({}) });
  assert.deepEqual(r.sent.map((s) => [s.title, s.tag]), [['Zmanim are out of date', 'zmanim-stale']]); assert.equal(r.state.zmanim, false, 'it can come again another day');
});

// ── The whole way ───────────────────────────────────────────────────────────
const HALL = 'aaaaaaaaaaaaaaaa'; const ROOM = 'bbbbbbbbbbbbbbbb'; const ece = createRequire(import.meta.url)('http_ece');
const pushes = []; let answer = 201; let cloud; let hosts = 0;
before(async () => { cloud = await startCloud({ outside: async (request) => {
  const url = new URL(request.url); if (url.hostname !== 'fcm.googleapis.com') return new Response('down', { status: 503 });
  pushes.push({ phone: url.pathname.split('/').at(-1), auth: request.headers.get('authorization'), encoding: request.headers.get('content-encoding'), body: Buffer.from(await request.arrayBuffer()) }); return new Response(null, { status: answer });
} }); });
after(async () => { await cloud.stop(); cloud.remove(); });

/** A phone as the browser makes one: its own keys, and it can open what is sent to it. */
function phone(name) {
  const ecdh = createECDH('prime256v1'); const pub = ecdh.generateKeys(); const secret = randomBytes(16);
  return { subscription: { endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, keys: { p256dh: pub.toString('base64url'), auth: secret.toString('base64url') } }, open: (p) => { assert.equal(p.encoding, 'aes128gcm'); return JSON.parse(ece.decrypt(p.body, { version: 'aes128gcm', privateKey: ecdh, authSecret: secret.toString('base64url') })); } };
}
/** Tuesday noon of a week without Yom Tov, a little ahead: the test does not depend on the day it runs. */
const noon = () => { for (let d = new D(Date.now() + 864e5); ; d = new D(d.getTime() + 864e5)) { const iso = (n) => { const x = new D(d.getFullYear(), d.getMonth(), d.getDate() + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; }; if (d.getDay() === 2 && ![0, 1].some((n) => isYomTov(iso(n)))) return new D(d.getFullYear(), d.getMonth(), d.getDate(), 12).getTime(); } };
async function school(docs = {}) {
  const token = randomBytes(32).toString('hex'); const hashes = { [HALL]: randomBytes(32).toString('hex'), [ROOM]: randomBytes(32).toString('hex') }; const row = (id, name) => ({ id, name, hash: hashes[id], joinedAt: new Date(Date.now() - 864e5).toISOString(), by: 'Made-Up Admin' });
  const s = await cloud.addSchool({ host: `alerts${++hosts}.test`, docs: { ...(await madeUpSchool({ adminToken: token })), 'screens.json': { screens: [row(HALL, 'Hallway'), row(ROOM, 'Dining room')] }, ...docs } });
  s.admin = s.browser({ jar: new Map([['__Host-tachtach_session', token]]) }); await s.admin.get('/api/state');
  let skew = noon() - Date.now(); s.later = async (ms) => { skew += ms; await s.probe('clock', { skew }); }; await s.later(0); s.now = () => Date.now() + skew;
  s.tv = (id) => s.line(s.browser(), { tv: `${id}:${hashes[id].slice(0, 16)}` });
  /** The alarm rings; the TVs in `here` were heard a moment ago (the engine's note of a ping has the real time, so here a new line stands for it). */
  s.ring = async (...here) => { const lines = []; for (const id of here) lines.push(await s.tv(id)); await s.probe('callAlarm'); for (const l of lines) l.ws.close(1000); return pushes.splice(0); };
  s.state = async () => JSON.parse(await s.probe('meta', 'alerts')); s.wanted = async () => (await s.probe('alarm')).wanted;
  return s;
}

test('in the engine: a TV without power, the phone opens the message, a nap sends nothing twice, and it is back', async () => {
  const s = await school(); await s.probe('callAlarm');
  assert.equal(await s.state(), null, 'nobody gets alerts: nothing is planned for them');
  const mine = phone('mine'); assert.equal((await s.admin.post('/api/push/subscribe', { subscription: mine.subscription })).status, 200);
  assert.ok(await s.wanted() - s.now() <= MIN + 1000, 'the first look comes soon');
  assert.deepEqual(await s.ring(HALL), [], 'missed for the first time'); assert.ok(await s.wanted() - s.now() <= SURE_MS + 1000);
  await s.nap(); await s.later(0); await s.later(SURE_MS + 1000); const [first, ...more] = await s.ring(HALL); assert.deepEqual(more, []);
  const words = mine.open(first); assert.deepEqual([words.title, words.body, words.tag, words.url], ['Screen offline', 'Dining room has not been connected for more than an hour.', 'screen-offline', '/admin']);
  const [, jwt, key] = /^vapid t=([^,]+), ?k=(.+)$/.exec(first.auth); const raw = Buffer.from(key, 'base64url'); const [head, claims, sign] = jwt.split('.');
  assert.ok(verify('sha256', Buffer.from(`${head}.${claims}`), { key: createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') } }), dsaEncoding: 'ieee-p1363' }, Buffer.from(sign, 'base64url')), 'signed with the key of this school');
  assert.equal((await s.admin.get('/api/push/status')).body.publicKey, key);
  await s.nap(); await s.later(20 * MIN); assert.deepEqual(await s.ring(HALL), [], 'not twice');
  const room = await s.tv(ROOM); assert.ok(await s.wanted() - s.now() <= BACK_MS + 2000, 'back: said a minute later'); await s.later(BACK_MS + 2000);
  assert.deepEqual((await s.ring(HALL)).map((p) => mine.open(p).body), ['Dining room reconnected.']); assert.deepEqual((await s.state()).tvs, {});
  // The plug is pulled: its line never says goodbye, only the pings stop. No other wake than the look that was planned.
  await s.later((await s.state()).next - s.now() + 1000); assert.deepEqual(await s.ring(HALL), []); assert.ok((await s.state()).tvs[ROOM], 'noticed');
  await s.later(SURE_MS + 1000); assert.match(mine.open((await s.ring(HALL))[0]).body, /^Dining room has not been connected for a few minutes/); room.ws.close(1000);
});

test('in the engine: a line that closes brings the next look nearer; a message that reached nobody comes again; who was removed hears nothing', async () => {
  const s = await school(); const mine = phone('mine'); await s.admin.post('/api/push/subscribe', { subscription: mine.subscription });
  const room = await s.tv(ROOM); await s.tv(HALL); await s.probe('callAlarm'); assert.ok((await s.state()).next - s.now() > 10 * MIN, 'both are on: a quarter of an hour');
  room.ws.close(1000); for (let i = 0; i < 40 && (await s.state()).next - s.now() > 4 * MIN; i++) await new Promise((r) => { setTimeout(r, 50); }); assert.ok(await s.wanted() - s.now() <= SURE_MS + 1000);
  await s.later(6 * MIN); assert.deepEqual(await s.ring(HALL), []); await s.later(SURE_MS + 1000);
  answer = 500; assert.equal((await s.ring(HALL)).length, 1); answer = 201; await s.later(16 * MIN);
  assert.deepEqual((await s.ring(HALL)).map((p) => mine.open(p).title), ['Screen offline']); await s.later(16 * MIN); assert.deepEqual(await s.ring(HALL), []);
  // Somebody else's phone, and then that person is removed.
  const t = await school(); const editor = t.browser(); await editor.login(); const theirs = phone('theirs'); assert.equal((await editor.post('/api/push/subscribe', { subscription: theirs.subscription })).status, 200);
  const { users } = (await t.admin.get('/api/team')).body; assert.ok((await t.admin.del(`/api/team/${users.find((u) => u.username === 'editor').id}`)).status < 300);
  await t.ring(HALL); await t.later(SURE_MS + 1000); assert.deepEqual(await t.ring(HALL), []); assert.equal(await t.state(), null);
});
