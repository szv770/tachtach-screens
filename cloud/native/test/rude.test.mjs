/** The live line against clients that do not play along (they ignore a close, open lines without end, come from many addresses) and against bad luck: a dead TV, a slow website, another time zone. */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import tls from 'node:tls';
import { randomBytes } from 'node:crypto';
import { MOST, held } from '../src/lines.mjs';
import { madeUpSchool, startCloud, tick } from './lib.mjs';

let cloud; let port; let hosts = 0; let silent = false; const WORD = 'made-up-river-4821'; const rude = [];
before(async () => {
  cloud = await startCloud({ https: true, alarms: true, outside: () => (silent ? new Promise(() => {}) : new Response('no internet in this test', { status: 503 })) });
  port = Number((await cloud.mf.ready).port);
});
after(async () => { for (const c of rude) c.s.destroy(); await cloud.stop(); cloud.remove(); });

async function school(docs = {}) {
  const token = randomBytes(32).toString('hex'); const host = `rude${++hosts}.test`;
  const s = await cloud.addSchool({ host, docs: { ...(await madeUpSchool({ adminToken: token })), 'live.json': { enabled: true, word: WORD, secret: randomBytes(32).toString('hex') }, ...docs } });
  const admin = s.browser({ jar: new Map([['__Host-tachtach_session', token]]) }); await admin.get('/api/state');
  const viewer = async (ip) => { const v = s.browser({ ip }); assert.equal((await v.get(`/live/${WORD}`)).status, 200); return v; };
  for (let i = 0; i < 100 && !(await s.probe('alarm')).rang.some((r) => r.ended); i++) await tick(50); // the first alarm of a new school is over
  return { ...s, admin, viewer, held: async (kind) => (await s.probe('attached')).filter((a) => a.grant.kind === kind).length };
}
const ok = (r) => { assert.ok(r.status < 300, `${r.status} ${r.text}`); return r; };
const until = async (f, ms, what) => { for (const end = Date.now() + ms; Date.now() < end; await tick(50)) if (await f()) return; assert.fail(what); };

/** A client that never answers a close: it speaks the protocol by hand and leaves the connection open. */
function rudeLine(s, b) {
  return new Promise((done, no) => {
    const c = { status: null, closed: null, gone: false, s: tls.connect({ port, host: '127.0.0.1', rejectUnauthorized: false, ALPNProtocols: ['http/1.1'] }, () => c.s.write(`GET /live-line HTTP/1.1\r\nHost: ${s.host}\r\nOrigin: https://${s.host}\r\nCookie: ${[...b.jar].map(([k, v]) => `${k}=${v}`).join('; ')}\r\ncf-connecting-ip: ${b.ip}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${randomBytes(16).toString('base64')}\r\n\r\n`)) };
    rude.push(c); let buf = Buffer.alloc(0);
    c.s.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      if (c.status === null) { const i = buf.indexOf('\r\n\r\n'); if (i < 0) return; c.status = Number(buf.toString('latin1').split(' ')[1]); buf = buf.subarray(i + 4); done(c); if (c.status !== 101) { c.s.destroy(); return; } }
      while (buf.length >= 2) { let n = buf[1] & 127; let at = 2; if (n === 126) { if (buf.length < 4) return; n = buf.readUInt16BE(2); at = 4; } if (buf.length < at + n) return; if ((buf[0] & 15) === 8) c.closed = buf.readUInt16BE(at); buf = buf.subarray(at + n); }
    });
    c.s.on('error', no); c.s.on('close', () => { c.gone = true; });
    c.say = (text) => { const m = randomBytes(4); const p = Buffer.from(text).map((x, i) => x ^ m[i & 3]); if (!c.gone) c.s.write(Buffer.concat([Buffer.from([0x81, 0x80 | p.length]), m, p])); };
  });
}

test('a line that was shut out and goes on talking is really cut, and what a person just saved is kept', { timeout: 60_000 }, async () => {
  const s = await school(); const bad = await rudeLine(s, await s.viewer('198.51.100.9')); const page = await s.line(s.admin);
  ok(await s.admin.put('/api/system/live', { enabled: false })); await until(() => bad.closed === 4001, 2000, 'told to go');
  await tick(500); assert.equal(bad.gone, false, 'it stays, against the rules'); assert.equal(await s.held('viewer'), 1);
  bad.say('junk'); await tick(1000); assert.equal(bad.gone, false, 'a moment of talking on is normal: messages cross'); assert.equal(page.closed, null);
  await s.probe('clock', { skew: 11_000 }); ok(await s.admin.patch('/api/settings', { siteName: 'Just saved' })); bad.say('junk');
  await until(() => bad.gone, 4000, 'the connection is still there');
  assert.equal(await s.held('viewer'), 0); assert.equal((await s.admin.get('/api/state')).body.settings.siteName, 'Just saved');
  assert.match(JSON.stringify((await s.app({ what: 'read', name: 'activity.json' }))), /settings/i, 'the history row of it too');
  assert.equal((await s.line(s.admin)).status, 101, 'good pages simply come back'); assert.ok((await s.probe('alarm')).at > 0, 'the alarm is still set');
});

test('cutting is rare, so that it can not be used against the good pages', { timeout: 60_000 }, async () => {
  const s = await school(); const v = await s.viewer('198.51.100.9');
  const talk = async () => { const c = await rudeLine(s, v); c.say('junk'); await until(() => c.closed === 4003, 2000, 'told to go'); await s.probe('clock', { skew: (await s.probe('skew')) + 11_000 }); c.say('junk'); await tick(1500); return c; };
  assert.equal((await talk()).gone, true); const second = await talk(); assert.equal(second.gone, false, 'not twice in ten minutes');
  await s.probe('clock', { skew: 11 * 60_000 }); second.say('junk'); await until(() => second.gone, 4000, 'later it is');
});

test('one person, or one address, can not fill the school with lines it does not let go of; others and the TV still get theirs', { timeout: 60_000 }, async () => {
  const s = await school(); const v = await s.viewer('198.51.100.9');
  for (const [who, most, kind] of [[s.admin, MOST.page, 'page'], [v, MOST.viewer, 'viewer']]) {
    const clock = { mayCut: false, skew: kind === 'page' ? 0 : 11 * 60_000 }; await s.probe('clock', clock);
    let n = 0; let status = 101;
    while (status === 101 && n < 150) { status = (await rudeLine(s, who)).status; if (status === 101 && ++n % 25 === 0) { await s.nap(); await s.probe('clock', clock); } } // a nap forgets the 30 a minute
    assert.equal(status, 429, `${kind}: ${n} lines and no end`); assert.equal(n, held(most.group)); assert.equal(await s.held(kind), n);
    assert.equal((await s.line(await s.viewer('203.0.113.77'))).status, 101, 'somebody else');
    assert.equal((await s.line(s.browser(), { tv: 'hall' })).status, 101);
    await s.probe('clock', { mayCut: true }); assert.equal((await rudeLine(s, who)).status, 429);
    await until(async () => await s.held(kind) === 0, 4000, `${kind}: then all of them are cut off, ${JSON.stringify((await s.probe('logs')).slice(-3))}`); assert.equal((await s.line(who)).status, 101, 'and it can start again');
  }
});

test('one internet connection with many IPv6 addresses is one address, and a full house does not cost the others their place', async () => {
  const s = await school(); const good = await s.line(await s.viewer('203.0.113.8'));
  const one = await s.viewer('2001:db8:77:0::1');
  for (let i = 0; i < 60; i++) assert.ok([101, 429].includes((await s.line({ jar: one.jar, ip: `2001:db8:77:${i.toString(16)}::1` })).status));
  assert.equal(good.closed, null); assert.equal(await s.held('viewer'), MOST.viewer.group + 1);
  for (let i = 0; i < 30; i++) await s.line({ jar: one.jar, ip: `192.0.2.${i + 1}` }); // a full house: the biggest group makes room
  assert.equal(good.closed, null); assert.equal((await s.admin.get('/api/system/live')).body.viewers, MOST.viewer.all);
  assert.doesNotMatch(JSON.stringify(await s.probe('attached')), /2001:|203\.0\.|192\.0\./, 'no address is written down');
});

test('a TV without power is not "online" although its connection never ended', { timeout: 40_000 }, async () => {
  const s = await school(); const tv = await s.line(s.browser(), { tv: 'hall' }); const status = async () => (await s.admin.get('/api/screen/status')).body;
  await tick(1500); tv.ws.send('ping'); await tick(200); const ping = Date.now(); assert.equal((await status()).online, true); await s.nap();
  await s.probe('clock', { skew: 80_000 }); assert.equal((await status()).online, true, 'still within its pings');
  await s.probe('clock', { skew: 100_000 }); const off = await status(); assert.equal(off.online, false); assert.ok(Math.abs(Date.parse(off.lastSeenAt) - ping) < 1000, `last seen ${off.lastSeenAt}`);
  tv.ws.send('ping'); await tick(100); await s.probe('clock', { skew: 0 }); assert.equal((await status()).online, true, 'it is back');
});

test('a healthy TV is not called frozen in the cloud, and a preview asks it where it is', async () => {
  const s = await school(); await s.probe('clock', { skew: -4 * 60_000 }); const tv = await s.line(s.browser(), { tv: 'hall' });
  await tick(1500); tv.ws.send('ping'); await tick(200); await s.nap(); await s.probe('clock', { skew: 0 }); // open for four minutes, pinged just now, its note forgotten
  const st = (await s.admin.get('/api/screen/status')).body; assert.equal(st.online, true); assert.equal(st.alive.status, 'unknown');
  assert.doesNotMatch((await s.admin.get('/api/health')).text, /stopped answering/);
  tv.clear(); await s.line(await s.viewer('203.0.113.9')); await tv.wait('screen-command'); assert.deepEqual(tv.got.map((m) => m.data), [{ action: 'report' }]);
});

test('another time zone while a page is open: the history row and the undo of that change are kept', async () => {
  const s = await school(); const page = await s.line(s.admin);
  const before = (await s.app({ what: 'read', name: 'activity.json' }))?.length ?? 0;
  ok(await s.admin.patch('/api/settings', { location: { timezone: 'Asia/Jerusalem' } }));
  await Promise.all([s.admin.get('/api/state'), s.admin.get('/api/freeze')]); // what an open page does at once
  assert.equal((await s.app({ what: 'time', at: 1_800_000_000_000 })).TZ, 'Asia/Jerusalem', 'the new clock is there');
  await tick(500); assert.equal(page.closed, null);
  assert.equal((await s.app({ what: 'read', name: 'activity.json' }))?.length, before + 1, JSON.stringify((await s.probe('logs')).filter((l) => /undo|activity/.test(l))));
  assert.equal((await s.app({ what: 'read', name: 'undo.json' }))?.length, 1);
});

test('a website that does not answer does not hold up a countdown', { timeout: 60_000 }, async (t) => {
  const zone = 'America/New_York'; const MIN = 60_000; const hm = (ms) => new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ms);
  const edge = Math.ceil(Date.now() / MIN) * MIN + 8 * MIN; /* later than the first waits of the jobs that failed */ const day = new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'short' }).format(edge).replace('Sat', 'Shabbos');
  if (/^23:5|^00:0/.test(hm(edge))) return t.skip('not around midnight');
  const s = await school({ 'slides.json': [{ id: 'sch', type: 'SCHEDULE', enabled: true, duration: 20, order: 0 }] }); const tv = await s.line(s.browser(), { tv: 'hall' });
  ok(await s.admin.put('/api/schedule/entries', [{ id: 'soon', name: 'Made-up', time: hm(edge + 3 * MIN), days: [day], enabled: true, alertBefore: 3, countdownDisplay: 'takeover' }]));
  await tick(300); tv.clear(); silent = true;
  try {
    const skew = edge - 5000 - Date.now(); await s.probe('clock', { skew, jobLimits: { job: 14_000, alarm: 20_000 } }); await s.probe('ringNow', 1);
    const late = await tv.wait('countdown-start', 25_000) + skew - edge; t.diagnostic(`ms after the moment, with a job waiting: ${late}`);
    assert.ok(late >= 0 && late < 1500, `${late} ms late`); assert.equal((await s.probe('alarm')).rang.at(-1).ended, undefined, 'the job was still waiting');
  } finally { silent = false; }
});
