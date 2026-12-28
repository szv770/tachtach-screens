/** The live line in the real engine: who may have one, what comes over it, that it outlives naps, and that it is gone the moment a person may not listen any more. */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, createHash } from 'node:crypto';
import { READ_ROUTES } from '../../../src/shared/permissions.js';
import { heard, MOST, MAY_HEAR } from '../src/lines.mjs';
import { madeUpSchool, startCloud, tick } from './lib.mjs';

let cloud; let hosts = 0;
before(async () => { cloud = await startCloud({ alarms: true }); });
after(async () => { await cloud.stop(); cloud.remove(); });

const WORD = 'made-up-river-4821';
const live = (o = {}) => ({ enabled: true, word: WORD, secret: randomBytes(32).toString('hex'), touchScreen: true, touchLive: true, ...o });
/** A school with the live view on, a signed-in admin, and somebody who opened the live link. */
async function school({ docs = {}, viewers = true } = {}) {
  const token = randomBytes(32).toString('hex'); const host = `line${++hosts}.test`;
  const s = await cloud.addSchool({ host, docs: { ...(await madeUpSchool({ adminToken: token })), 'live.json': live({ enabled: viewers }), ...docs } });
  const admin = s.browser({ jar: new Map([['__Host-tachtach_session', token]]) }); await admin.get('/api/state');
  const viewer = async (ip) => { const v = s.browser(ip ? { ip } : {}); assert.equal((await v.get(`/live/${WORD}`)).status, 200); return v; };
  const settled = async () => { for (let i = 0; i < 100 && !(await s.probe('alarm')).rang.some((r) => r.ended); i++) await tick(50); await tick(100); }; // the first alarm of a new school is over
  return { ...s, admin, viewer, settled, token };
}
const three = async (s) => { const tv = await s.line(s.browser(), { tv: 'hall' }); const page = await s.line(s.admin); const viewer = await s.line(await s.viewer()); await s.settled(); for (const l of [tv, page, viewer]) l.clear(); return { tv, page, viewer }; };
const post = (b, headlineEn = 'Made up') => b.post('/api/announcements', { kind: 'notice', content: { headlineEn } });
const ok = (r) => { assert.ok(r.status < 300, `${r.status} ${r.text}`); return r; };

test('a save reaches the TV, the admin page and the live view well within a second, awake and out of a nap', async (t) => {
  const s = await school(); const lines = await three(s); const took = {};
  for (const asleep of [false, true]) {
    if (asleep) await s.nap();
    for (const l of Object.values(lines)) l.clear();
    const start = Date.now();
    ok(await post(s.admin));
    for (const [name, l] of Object.entries(lines)) { const ms = await l.wait('changed') - start; took[`${name}${asleep ? ' (nap)' : ''}`] = ms; assert.ok(ms < 1000, `${name} heard it after ${ms} ms`); }
    await tick(200);
    for (const l of Object.values(lines)) assert.equal(l.types().filter((x) => x === 'changed').length, 1, `one save is one message: ${l.types()}`);
  }
  assert.deepEqual(lines.viewer.got, [{ type: 'changed', data: {} }], 'and it holds nothing: the page asks for the content itself');
  assert.equal(JSON.stringify([lines.tv.got, lines.page.got]).includes('Made up'), false);
  t.diagnostic(`ms from the tap to the message: ${JSON.stringify(took)}`);
});

test('the school falls asleep by itself with a TV, an admin page and a live view open, no timer left, and wakes on a save', async () => {
  const s = await school(); const lines = await three(s);
  ok(await post(s.admin)); await tick(300);
  assert.equal((await s.probe('timers')).open, 0);
  const { born } = await s.probe('born');
  for (let i = 0; i < 7; i++) { await tick(2000); for (const l of Object.values(lines)) l.ws.send('ping'); } // their pings do not keep it awake
  await tick(100);
  const later = await s.probe('born');
  assert.notEqual(later.born, born, 'dropped from memory by itself'); assert.equal(later.awake, false, 'and no ping started the app');
  for (const l of Object.values(lines)) { assert.equal(l.pongs, 7); assert.equal(l.closed, null); l.clear(); }
  const start = Date.now(); ok(await post(s.admin));
  for (const l of Object.values(lines)) assert.ok(await l.wait('changed') - start < 1000);
  assert.equal((await s.probe('timers')).open, 0);
});

test('signed out: that line is gone when the answer comes, other lines stay', async () => {
  const s = await school(); const editor = s.browser(); await editor.login(); await s.settled();
  const mine = await s.line(editor); const other = await s.line(s.admin);
  const r = await editor.post('/logout'); assert.ok(r.status < 400, r.text);
  assert.equal(await mine.wait('close'), 4001); assert.equal(other.closed, null);
  assert.equal((await s.line(editor)).status, 404);
});

test('a removed person loses the line at once, also when the school slept in between, and never hears the next change', async () => {
  const s = await school(); const editor = s.browser(); await editor.login(); await s.settled();
  const line = await s.line(editor); await s.nap();
  const id = (await s.admin.get('/api/team')).body.users?.find((u) => u.username === 'editor')?.id ?? (await s.app({ what: 'read', name: 'users.json' })).users.find((u) => u.username === 'editor').id;
  ok(await s.admin.del(`/api/team/${id}`));
  assert.equal(await line.wait('close', 300), 4001);
  ok(await post(s.admin)); await tick(200);
  assert.ok(!line.types().includes('changed'), JSON.stringify(line.got));
});

test('a login that ran out by the clock is noticed before the next message', async () => {
  const docs = await madeUpSchool(); const token = randomBytes(32).toString('hex'); const iso = (ms) => new Date(Date.now() + ms).toISOString();
  docs['users.json'].users[1].sessions = [{ hash: createHash('sha256').update(token).digest('hex'), createdAt: iso(-90 * 864e5 + 3500), expiresAt: iso(864e5), lastSeen: iso(0) }];
  const adminToken = randomBytes(32).toString('hex');
  docs['users.json'].users[0].sessions = [{ hash: createHash('sha256').update(adminToken).digest('hex'), createdAt: iso(0), expiresAt: iso(864e5), lastSeen: iso(0) }];
  const s = await cloud.addSchool({ host: 'late.test', docs });
  const line = await s.line({ jar: new Map([['__Host-tachtach_session', token]]), ip: '203.0.113.5' });
  assert.equal(line.status, 101); await tick(3600); line.clear();
  const admin = s.browser({ jar: new Map([['__Host-tachtach_session', adminToken]]) }); await admin.get('/api/state');
  ok(await post(admin));
  assert.equal(await line.wait('close'), 4001); assert.deepEqual(line.got, []);
});

for (const [how, change] of [['switched off', (a) => a.put('/api/system/live', { enabled: false })], ['another word', (a) => a.post('/api/system/live/new-word')]]) {
  test(`live view ${how}: every viewer loses the line at once, also out of a nap; people who are signed in keep theirs`, async () => {
    const s = await school(); const v = await s.viewer(); const line = await s.line(v); const page = await s.line(s.admin); await s.settled(); await s.nap();
    ok(await change(s.admin));
    assert.equal(await line.wait('close', 300), 4001); assert.equal(page.closed, null);
    assert.equal((await s.line(v)).status, 404, 'the old cookie opens nothing');
  });
}

test('an unpaired TV loses the line; without pairing there is no TV at all', async () => {
  const s = await school(); const line = await s.line(s.browser(), { tv: 'hall' });
  await s.app({ what: 'unpair', id: 'hall' }); ok(await post(s.admin));
  assert.equal(await line.wait('close'), 4001);
  const gate = fs.readFileSync(new URL('../../../src/server/lineGate.js', import.meta.url), 'utf8');
  assert.match(gate, /pairing = \{ find: async \(_req\) => null, valid: async \(_id\) => false \}/, 'the real one says no to everybody until step 5');
  assert.doesNotMatch(fs.readFileSync(new URL('../out/worker.js', import.meta.url), 'utf8'), /x-made-up-tv/);
});

test('strangers, another address, another school and other addresses get no line, and a stranger does not even wake the school', async () => {
  const a = await school(); const b = await school(); await a.settled(); await b.settled();
  const v = await a.viewer(); await a.nap(); await b.nap();
  const status = async (s, who, o) => (await s.line(who, o)).status;
  assert.equal(await status(a, a.browser()), 404, 'no cookie');
  assert.equal(await status(a, a.browser({ jar: new Map([['_csrf', 'x'], ['tachtach_session', a.token]]) })), 404, 'a cookie without the prefix');
  for (const origin of ['https://evil.test', `http://${a.host}`, `https://${a.host}:8443`, `https://x.${a.host}`, 'null', null, '']) assert.equal(await status(a, a.admin, { origin }), 403, String(origin));
  for (const p of ['/stream', '/api/state', '/', '/live-line/x', '/LIVE-LINE', '/admin']) assert.equal(await status(a, a.admin, { path: p }), 404, p);
  assert.equal((await a.admin.get('/live-line')).status, 404, 'not an upgrade');
  assert.equal((await a.probe('born')).awake, false, 'the front door answered all of that');
  assert.equal(await status(b, a.admin), 404, 'a login of another school'); assert.equal(await status(b, v), 404, 'a live link of another school, even with the same word');
  assert.equal(await status(a, a.browser({ jar: new Map([['__Host-tachtach_session', 'f'.repeat(64)]]) })), 404, 'a made-up login');
  assert.equal(await status(a, a.browser({ jar: new Map([['__Host-tt_live', 'f'.repeat(64)]]) })), 404, 'a made-up live cookie');
  assert.equal(await status(a, a.browser(), { headers: { 'x-tt-line': 'mine', 'x-tt-internal': 'x', cookie: '__Host-tt_live=x' } }), 404, 'our own headers mean nothing from outside');
  assert.equal(await status(a, a.admin), 101); assert.equal(await status(a, v), 101);
});

test('two schools never hear each other', async () => {
  const a = await school(); const b = await school();
  const la = await three(a); const lb = await three(b);
  ok(await post(a.admin, 'Only for A')); ok(await a.admin.post('/api/screen/blank')); await la.viewer.wait('changed'); await tick(300);
  for (const l of Object.values(lb)) assert.deepEqual(l.got, []);
  await b.nap(); ok(await post(b.admin)); await lb.viewer.wait('changed');
  assert.ok(!Object.values(lb).some((l) => l.closed));
});

test('a live viewer never receives an admin event, a name, a draft, a command or the stream address; the TV gets what it must do', async () => {
  const s = await school(); const { tv, page, viewer } = await three(s); const a = s.admin;
  ok(await a.put('/api/roster', { people: [{ id: 'p1', first: 'Secret', last: 'סודי', month: 'Tishri', day: 5 }] }));
  ok(await a.post('/api/announcements', { kind: 'notice', status: 'draft', content: { headlineEn: 'Secret draft' } }));
  ok(await a.patch('/api/settings', { siteName: 'Secret Name' }));
  ok(await a.post('/api/freeze', { mode: 'message', message: 'Secret freeze', duration: 'manual' })); ok(await a.del('/api/freeze'));
  ok(await a.put('/api/video-link', { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }));
  for (const x of ['pause', 'resume', 'advance', 'previous', 'blank']) ok(await a.post(`/api/screen/${x}`));
  ok(await a.post('/api/occasions/moment', { kind: 'shoutout', text: { en: 'Secret shout' }, seconds: 5 }));
  await tick(500);
  assert.deepEqual([...new Set(viewer.types())].sort(), ['changed', 'screen-command']);
  for (const m of viewer.got) assert.deepEqual(m, m.type === 'changed' ? { type: 'changed', data: {} } : { type: 'screen-command', data: { action: 'blank' } });
  assert.deepEqual([...new Set(page.types())].sort(), ['changed', 'history', 'screen-command']);
  for (const [who, l] of Object.entries({ viewer, page })) assert.doesNotMatch(JSON.stringify(l.got), /Secret|סודי|youtube|dQw4/, who);
  assert.doesNotMatch(JSON.stringify(tv.got), /youtube|dQw4|Student|סודי|draft/, 'the TV fetches those itself');
  assert.deepEqual(tv.got.filter((m) => m.type === 'screen-command').map((m) => m.data.action), ['pause', 'resume', 'advance', 'previous', 'blank'], 'in order');
  assert.deepEqual(['video-link-update', 'occasion-moment', 'freeze-update'].filter((x) => !tv.types().includes(x)), []);
  assert.ok(!tv.types().includes('history'));
  assert.doesNotMatch(JSON.stringify(await s.probe('attached')), new RegExp(s.token), 'what is written on a line is not the login itself');
});

test('every event the app can send is known here; an unknown one carries nothing', () => {
  const dir = new URL('../../../src/server/', import.meta.url); const types = new Set();
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (e.name.endsWith('.js')) for (const m of fs.readFileSync(p, 'utf8').matchAll(/\b(?:broadcast\w*|emit)\(\s*'([a-z-]+)'/g)) types.add(m[1]); } };
  walk(dir.pathname);
  assert.ok(types.size > 20, [...types].join());
  /** In /api/state, so `changed` is enough. A new event must be put here or in MAY_HEAR (src/lines.mjs). */
  const IN_STATE = ['announcements-update', 'averages-update', 'cache-refresh', 'chazan-update', 'custom-days-update', 'daily-letters-update', 'daily-stories-update', 'daily-words-update', 'fonts-update', 'google-albums-update', 'menu-update', 'occasions-update', 'roster-update', 'rss-feeds-update', 'schedule-dates-update', 'schedule-update', 'settings-update', 'shiurim-update', 'slides-update'];
  const NOT_SENT = ['countdown-tick']; // the screen counts by itself
  assert.deepEqual([...types].filter((x) => ![...IN_STATE, ...NOT_SENT, ...Object.values(MAY_HEAR).flat()].includes(x)), []);
  for (const to of ['all', 'screens', 'previews']) for (const kind of ['tv', 'page', 'viewer']) assert.notEqual(heard(kind, to, 'something-new', { name: 'x' }), 'event', `${kind} ${to}`);
  assert.equal(heard('nobody', 'all', 'screen-command', { action: 'blank' }), 'changed');
});

test('a line that says anything but "ping" is closed, big or small, and that does not start the app', async () => {
  const s = await school(); await s.settled();
  const small = await s.line(s.admin); const big = await s.line(s.admin); const flood = await s.line(s.admin); const bytes = await s.line(s.admin); const good = await s.line(s.admin); await s.nap();
  small.ws.send('hello'); big.ws.send('x'.repeat(900_000)); bytes.ws.send(new Uint8Array(10)); for (let i = 0; i < 500; i++) { try { flood.ws.send('PING'); } catch { break; } }
  for (const l of [small, big, flood, bytes]) assert.equal(await l.wait('close'), 4003);
  assert.equal(good.closed, null); assert.equal((await s.probe('born')).awake, false);
});

test('limits: 4 viewers at one address, 12 lines of one person; the oldest makes room and is told so', async () => {
  const s = await school(); const v = await s.viewer('198.51.100.9'); const far = await s.line(await s.viewer('198.51.100.10')); await s.settled();
  const lines = []; for (let i = 0; i < MOST.viewer.group + 1; i++) { lines.push(await s.line(v)); await tick(3); }
  assert.equal(await lines[0].wait('close'), 4008); assert.deepEqual(lines.slice(1).map((l) => l.closed), [null, null, null, null]); assert.equal(far.closed, null);
  await s.nap(); const next = await s.line(v); assert.equal(await lines[1].wait('close'), 4008, 'counted across a nap'); assert.equal(next.closed, null);
  assert.equal((await s.admin.get('/api/system/live')).body.viewers, 5);
  const mine = []; for (let i = 0; i < MOST.page.group + 1; i++) mine.push(await s.line(s.admin));
  assert.equal(await mine[0].wait('close'), 4008); assert.equal(mine.filter((l) => l.closed === null).length, MOST.page.group);
  assert.equal(next.closed, null, 'admins do not push viewers out');
  for (let i = 0; i < 40; i++) if ((await s.line(v)).status === 429) return;
  assert.fail('a viewer can open lines without end');
});

test('reading never makes news, whatever page is open: otherwise pages would ask each other awake for ever', async () => {
  const s = await school(); const { tv, page, viewer } = await three(s);
  for (const { route } of READ_ROUTES) await s.admin.get(route.replace(/:\w+/g, 'x'));
  for (const u of ['/api/state', '/api/kiddush-levana/shown', '/api/preview-state?date=2027-01-10', '/screen?preview=true', '/admin']) await s.admin.get(u);
  await tick(300);
  for (const [name, l] of Object.entries({ tv, page, viewer })) assert.deepEqual(l.types().filter((x) => x !== 'history'), [], name);
});

test('a login, a wrong password and an activity line are no news for a screen', async () => {
  const s = await school(); const { tv, viewer } = await three(s);
  await s.browser().post('/login', { username: 'editor', password: 'wrong' }); await s.browser().login(); await tick(300);
  assert.deepEqual([tv.got, viewer.got], [[], []]);
});

test('"TV last seen" is kept across naps and written at most every five minutes', async () => {
  const s = await school(); await s.settled();
  assert.equal(await s.probe('meta', 'tv-seen'), null);
  const tv = await s.line(s.browser(), { tv: 'hall' }); const first = Number(await s.probe('meta', 'tv-seen')); assert.ok(Math.abs(first - Date.now()) < 5000);
  assert.equal((await s.admin.get('/api/screen/status')).body.online, true);
  tv.ws.close(1000); await tick(300);
  assert.equal(Number(await s.probe('meta', 'tv-seen')), first, 'not again so soon');
  await s.nap();
  const status = (await s.admin.get('/api/screen/status')).body; assert.equal(status.online, false); assert.equal(Date.parse(status.lastSeenAt), first);
  await s.probe('clock', { skew: 6 * 60_000 });
  const again = await s.line(s.browser(), { tv: 'hall' }); assert.ok(Number(await s.probe('meta', 'tv-seen')) > first + 5 * 60_000); again.ws.close();
});

test('countdown and freeze: the school sleeps until the moment, says start or end, once, and nothing in between', { timeout: 200_000 }, async (t) => {
  const zone = 'America/New_York'; const hm = (ms) => new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ms);
  if (/^23:5|^00:0/.test(hm(Date.now()))) return t.skip('not around midnight');
  const MIN = 60_000; if (MIN - (Date.now() % MIN) < 32_000) await tick(MIN - (Date.now() % MIN) + 200);
  const edge = Math.ceil(Date.now() / MIN) * MIN; const day = new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'short' }).format(edge).replace('Sat', 'Shabbos');
  const entry = (id, at, alertBefore) => ({ id, name: `Made-up ${id}`, time: hm(at), days: [day], enabled: true, alertBefore, countdownDisplay: 'takeover' });
  const s = await school({ docs: { 'slides.json': [{ id: 'sch', type: 'SCHEDULE', enabled: true, duration: 20, order: 0 }] } }); const lines = await three(s);
  assert.equal(ok(await s.admin.get('/api/state')).body.countdown, null);
  ok(await s.admin.put('/api/schedule/entries', [entry('ends', edge, 5), entry('starts', edge + 2 * MIN, 2)]));
  ok(await s.admin.post('/api/freeze', { mode: 'logo', duration: 'at', at: hm(edge) }));
  const state = (await s.admin.get('/api/state')).body; assert.equal(state.countdown?.id, 'ends', JSON.stringify((await s.probe('logs')).slice(-5))); assert.equal(state.countdown.targetTime, new Date(edge).toISOString()); assert.equal(state.freeze.active.mode, 'logo');
  assert.equal(Number(await s.probe('meta', 'edge')), edge); assert.equal((await s.probe('timers')).open, 0);
  await tick(200); for (const l of Object.values(lines)) l.clear();
  const { born } = await s.probe('born');
  await tick(edge - Date.now() - 1500);
  for (const l of Object.values(lines)) assert.deepEqual(l.got, [], 'no ticks');
  assert.notEqual((await s.probe('born')).born, born, 'it slept'); assert.equal((await s.probe('born')).awake, false);
  const late = {}; for (const [name, l] of Object.entries(lines)) late[name] = await l.wait('changed', 4000).catch(() => l.wait('freeze-update', 10)) - edge;
  t.diagnostic(`ms after the moment: ${JSON.stringify(late)}`);
  for (const ms of Object.values(late)) assert.ok(ms >= 0 && ms < 1500, JSON.stringify(late));
  await tick(1500);
  assert.deepEqual(lines.tv.types().filter((x) => /count|freeze/.test(x)), ['countdown-end', 'countdown-start', 'freeze-update'], JSON.stringify(lines.tv.types()));
  assert.equal(lines.tv.got.find((m) => m.type === 'countdown-start').data.id, 'starts'); assert.equal(lines.tv.got.find((m) => m.type === 'freeze-update').data.active, null);
  const after = (await s.admin.get('/api/state')).body; assert.equal(after.countdown.id, 'starts'); assert.equal(after.freeze.active, null);
  assert.equal(Number(await s.probe('meta', 'edge')), edge + 2 * MIN, 'the end of the next one'); assert.ok((await s.probe('alarm')).at <= edge + 2 * MIN);
  for (const l of Object.values(lines)) l.ws.close(); await tick(300);
  ok(await s.admin.patch('/api/settings', { siteName: 'x' })); assert.ok((await s.probe('alarm')).at > 0);
  assert.equal(await s.probe('meta', 'edge'), null, 'nobody listens: it does not wake for countdowns');
});
