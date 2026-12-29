/** The page's side of the cloud version's live line, on a made-up clock and a made-up socket. The real ones: cloud/native/test/line.test.mjs and browser.test.mjs. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLine, pollEvery, hasLine, SLOW_MS } from '../src/shared/liveLine.js';
import { walkReport, toList } from '../src/shared/rotationPosition.js';
import { judgeAlive, CLOUD_LIMITS } from '../src/shared/kioskAlive.js';
import { serverNow, learnServerTime } from '../src/shared/serverClock.js';
import { nextFreezeEdge, sanitizeConfig, zonedToMs, kioskView } from '../src/shared/freeze.js';

function world({ status = 204, always = false } = {}) {
  let t = 1_000_000; let id = 0; const timers = new Map(); const events = {}; const sockets = []; const asked = [];
  const on = { addEventListener: (n, f) => { (events[n] ||= new Set()).add(f); }, removeEventListener: (n, f) => events[n]?.delete(f) };
  const doc = { visibilityState: 'visible', ...on };
  class Socket { constructor(url) { this.url = url; this.sent = []; sockets.push(this); } send(x) { this.sent.push(x); } close() { this.shut = true; } open() { this.onopen?.(); } say(m) { this.onmessage?.({ data: typeof m === 'string' ? m : JSON.stringify(m) }); } die(code = 1006) { return this.onclose?.({ code }); } }
  const w = {
    sockets, asked, doc, timers, now: () => t, status,
    clock: { later: (f, ms) => { timers.set(++id, { f, at: t + ms }); return id; }, cancel: (x) => timers.delete(x), now: () => t },
    last: () => sockets.at(-1),
    fire: (n) => { for (const f of events[n] || []) f(); },
    show: (v) => { doc.visibilityState = v ? 'visible' : 'hidden'; w.fire('visibilitychange'); },
    pass(ms) { const end = t + ms; for (;;) { const next = [...timers].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0]; if (!next) break; timers.delete(next[0]); t = Math.max(t, next[1].at); next[1].f(); } t = end; },
    listeners: () => Object.values(events).reduce((n, s) => n + s.size, 0),
  };
  w.line = createLine({ url: 'wss://one.test/live-line', always, doc, win: on, Socket, ask: async (u) => { asked.push(u); return { status: w.status }; }, random: () => 0, ...w.clock });
  return w;
}
const settle = () => new Promise((r) => { setImmediate(r); });

test('on the Pi there is no line: pollEvery is setInterval', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  assert.equal(hasLine(), false);
  let n = 0; const stop = pollEvery(() => { n++; }, 5000);
  t.mock.timers.tick(4999); assert.equal(n, 0); t.mock.timers.tick(10_001); assert.equal(n, 3);
  stop(); t.mock.timers.tick(60_000); assert.equal(n, 3);
});

test('one socket for all listeners; the last one closes it and leaves nothing behind', () => {
  const w = world(); const a = []; const b = [];
  const offA = w.line.subscribe((m) => a.push(m.type)); const offB = w.line.subscribe((m) => b.push(m.type));
  assert.equal(w.sockets.length, 1); w.last().open(); w.last().say({ type: 'changed', data: {} }); w.last().say('rubbish'); w.last().say({ type: 'line-down' });
  assert.deepEqual([a, b], [['line-up', 'changed'], ['line-up', 'changed']]);
  offA(); assert.equal(w.last().shut, undefined); offB(); assert.equal(w.last().shut, true);
  assert.deepEqual([w.timers.size, w.listeners()], [0, 0]);
});

test('a dead line is noticed by a missing pong; the pauses grow to a minute; a good line starts them over', async () => {
  const w = world(); w.line.subscribe(() => {}); w.last().open();
  w.pass(30_000); assert.deepEqual(w.last().sent, ['ping']); w.last().say('pong'); w.pass(30_000); assert.equal(w.last().sent.length, 2);
  w.pass(10_000); assert.equal(w.line.isUp(), false); assert.equal(w.last().shut, true);
  const pauses = [];
  for (let i = 0; i < 9; i++) { const from = w.now(); const n = w.sockets.length; while (w.sockets.length === n) w.pass(500); pauses.push((w.now() - from) / 1000); w.last().die(); await settle(); }
  assert.deepEqual(pauses, [1, 2, 4, 8, 16, 32, 60, 60, 60]);
  w.fire('online'); w.last().open(); w.pass(20_000); w.last().say('pong'); w.pass(20_000); w.last().say('pong'); w.pass(25_000); const n = w.sockets.length; w.last().die(); w.pass(1000);
  assert.equal(w.sockets.length, n + 1);
});

test('signed out: one quick try, then every five minutes; too many lines: five minutes; a blocked line: every minute', async () => {
  const w = world({ status: 401 }); w.line.subscribe(() => {}); w.last().open(); w.last().say({ type: 'bye', data: { code: 4001 } }); await settle();
  w.pass(1000); assert.equal(w.sockets.length, 2); w.last().die(); await settle(); assert.deepEqual(w.asked, ['/stream']); assert.equal(w.line.pace(), SLOW_MS);
  w.pass(SLOW_MS - 1000); assert.equal(w.sockets.length, 2); w.pass(1000); assert.equal(w.sockets.length, 3);
  const x = world(); x.line.subscribe(() => {}); x.last().open(); x.last().die(4008); await settle(); x.pass(SLOW_MS - 1); assert.equal(x.sockets.length, 1);
  const y = world(); y.line.subscribe(() => {}); y.last().die(); await settle(); assert.equal(y.line.pace(), 60_000);
});

test('a tab hidden for a minute lets go and comes back when shown; a TV never does', () => {
  const w = world(); w.line.subscribe(() => {}); w.last().open(); w.show(false); w.pass(30_000); w.last().say('pong'); w.pass(29_000); w.show(true); w.last().say('pong'); assert.equal(w.line.isUp(), true);
  w.show(false); w.pass(60_000); assert.equal(w.line.isUp(), false); w.pass(3600_000); assert.equal(w.sockets.length, 1); assert.equal(w.timers.size, 0);
  w.show(true); assert.equal(w.sockets.length, 2);
  const tv = world({ always: true }); tv.line.subscribe(() => {}); tv.last().open(); tv.show(false); tv.pass(5000); tv.last().say('pong'); tv.pass(35_000); tv.last().say('pong'); tv.pass(35_000); assert.equal(tv.line.isUp(), true);
});

test('pollEvery with a line: at every news, once when it comes back, else every five minutes, a minute without a line, never hidden', async () => {
  const w = world(); let n = 0; const stop = pollEvery(() => { n++; }, 5000, { theLine: w.line, doc: w.doc, ...w.clock });
  const alive = () => w.last().say('pong');
  w.last().open(); w.pass(0); assert.equal(n, 1, 'line up');
  for (let i = 0; i < 20; i++) w.last().say({ type: 'changed', data: {} }); w.pass(0); assert.equal(n, 1); w.pass(500); assert.equal(n, 2, 'a burst is one'); w.pass(5000);
  w.last().say({ type: 'changed', data: {} }); w.pass(0); assert.equal(n, 3, 'at once after a quiet time'); w.last().say({ type: 'history' }); w.pass(1000); assert.equal(n, 3);
  for (let i = 0; i < 11; i++) { w.pass(25_000); alive(); } assert.equal(n, 3); for (let i = 0; i < 2; i++) { w.pass(20_000); alive(); } assert.equal(n, 4, 'five minutes');
  w.show(false); w.last().say({ type: 'changed', data: {} }); w.pass(2000); assert.equal(n, 4); w.show(true); w.pass(0); assert.equal(n, 5, 'what was missed');
  w.last().die(); w.pass(100); const m = n; w.status = 204; for (let i = 0; i < 12; i++) { w.pass(10_000); if (!w.last().shut) { w.last().die(); await settle(); } } assert.equal(n, m + 2, 'every minute without a line');
  stop(); w.pass(3600_000); assert.equal(n, m + 2); assert.equal(w.timers.size, 0);
});

test('a look that failed is tried again after 2, 5, 15, 60 and 120 seconds, not in five minutes; then the ordinary pace; one that works ends it', async () => {
  const w = world(); const at = []; let answer = async () => false;
  const stop = pollEvery(() => { at.push(w.now()); return answer(); }, 5000, { theLine: w.line, doc: w.doc, ...w.clock });
  const wait = async (seconds) => { for (let i = 0; i < seconds; i++) { w.pass(1000); w.last().say('pong'); await settle(); } };
  w.last().open(); w.pass(0); await settle(); await wait(600);
  assert.deepEqual(at.slice(1).map((t, i) => (t - at[i]) / 1000), [2, 5, 15, 60, 120, 300], 'an answer that says false');
  at.length = 0; answer = async () => { if (at.length < 4) throw new Error('no network'); return undefined; };
  w.last().say({ type: 'changed', data: {} }); w.pass(0); await settle(); await wait(360);
  assert.deepEqual(at.slice(1).map((t, i) => (t - at[i]) / 1000), [2, 5, 15, 300], 'news starts the short pauses over; the fourth look worked');
  answer = () => new Promise(() => {}); w.last().say({ type: 'changed', data: {} }); w.pass(20_000); stop(); await settle(); assert.equal(w.timers.size, 0);
});

test('pushed out by newer pages: it keeps asking once a minute; not allowed any more: every five minutes', async () => {
  for (const [code, pace] of [[4008, 60_000], [4001, SLOW_MS]]) {
    const w = world({ status: 404 }); w.line.subscribe(() => {}); w.last().open(); w.last().say({ type: 'bye', data: { code } }); await settle();
    if (code === 4001) { w.pass(1000); w.last().die(); await settle(); }
    assert.equal(w.line.pace(), pace, String(code)); const n = w.sockets.length; w.pass(SLOW_MS - 1000); assert.equal(w.sockets.length, n, 'and leaves the place to the others');
  }
});

test('news without end does not stop the pings: by them the school sees that a TV still has power', () => {
  const w = world(); w.line.subscribe(() => {}); w.last().open();
  for (let i = 0; i < 12; i++) { w.pass(10_000); w.last().say({ type: 'changed', data: {} }); if (w.last().sent.length > i / 3) w.last().say('pong'); }
  assert.ok(w.last().sent.length >= 3, `pings in two minutes: ${w.last().sent.length}`); assert.equal(w.line.isUp(), true);
});

test('the clock of the server: small differences are the network, big ones are a wrong clock; on the Pi there is no difference at all', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 }); const says = (v) => learnServerTime({ headers: new Headers(v === null ? {} : { 'x-tt-now': String(v) }) }); const at = (ms) => 1_800_000_000_000 + ms;
  assert.equal(serverNow(), Date.now());
  for (const junk of [null, '', '0', 'soon']) { says(junk); assert.equal(serverNow(), Date.now()); }
  says(at(-1500)); assert.equal(serverNow(), Date.now());
  says(at(300_000)); const ahead = serverNow() - Date.now(); assert.ok(Math.abs(ahead - 300_000) <= 1000, String(ahead));
  says(at(301_000)); assert.equal(serverNow() - Date.now(), ahead, 'a countdown does not jump at every look');
  says(at(0)); assert.ok(Math.abs(serverNow() - Date.now()) <= 1000, 'the clock was put right');
});

test('a TV that reports every five minutes is not called frozen for it; a line without any note gets a quarter of an hour', () => {
  const now = 1e12; const judge = (o) => judgeAlive({ connected: true, connectedSince: now - 15 * 60_000, aliveAt: null, frameAgeMs: null, visible: true, now, ...o }, CLOUD_LIMITS);
  assert.equal(judge({}).status, 'unknown'); assert.equal(judge({ connectedSince: now - 17 * 60_000 }).status, 'frozen'); assert.equal(judge({ aliveAt: now - 6 * 60_000, frameAgeMs: 20 }).status, 'ok');
  assert.equal(judge({ aliveAt: now - 12 * 60_000, frameAgeMs: 20 }).status, 'frozen'); assert.equal(judge({ aliveAt: now - 60_000, frameAgeMs: 50_000 }).reason, 'not-painting');
});

test('the preview walks an old slide report forward to now, with the seconds the pages themselves asked for', () => {
  assert.deepEqual(toList([{ id: 'a', duration: 0 }, { id: 'b', duration: 20 }], { a: 41_000 }), [{ id: 'a', ms: 41_000 }, { id: 'b', ms: 20_000 }]);
  const slides = [{ id: 'a', ms: 10_000 }, { id: 'b', ms: 20_000 }]; const r = { slides, slideId: 'a', elapsedMs: 35_000 };
  assert.deepEqual([walkReport(r).slideId, walkReport(r).elapsedMs], ['a', 5000]); assert.equal(walkReport({ ...r, elapsedMs: 12_000 }).slideId, 'b');
  assert.equal(walkReport({ ...r, paused: true }).slideId, 'a'); assert.equal(walkReport({ ...r, slideId: 'gone' }).slideId, 'gone'); assert.equal(walkReport(null), null);
});

test('nextFreezeEdge finds the same moments as looking every minute, over a week with a clock change', () => {
  const tz = 'America/New_York'; const from = zonedToMs(2026, 10, 29, 12 * 60, tz); // the clock goes back on Nov 1
  const c = sanitizeConfig({ scheduleEnabled: true, windows: [{ id: 'n', days: [1, 2, 3, 4, 5], from: '23:00', to: '06:00', mode: 'blank' }, { id: 's', days: [0, 6], from: '03:30', to: '04:15', mode: 'logo' }] });
  c.manual = { mode: 'logo', message: '', style: 'plain', at: from, until: from + 90 * 60_000 + 1234 };
  const at = (t) => JSON.stringify(kioskView(c, t, tz).active); const slow = []; const fast = [];
  for (let t = from, was = at(t); t < from + 7 * 864e5; t += 60_000) { const is = at(t); if (is !== was) slow.push(t); was = is; }
  for (let t = from; (t = nextFreezeEdge(c, t, tz)) < from + 7 * 864e5;) if (at(t) !== at(t - 1)) fast.push(t);
  assert.ok(slow.length >= 10, String(slow.length));
  assert.deepEqual(fast.map((t) => Math.ceil(t / 60_000)), slow.map((t) => Math.ceil(t / 60_000)));
  assert.equal(nextFreezeEdge(sanitizeConfig({}), from, tz), Infinity); assert.equal(nextFreezeEdge(null, from, tz), Infinity);
});
