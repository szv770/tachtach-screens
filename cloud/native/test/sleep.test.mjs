/** A sleeping school costs nothing: no timer may stay behind, an open line may not keep it awake, and waking a thousand times may not grow memory. */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { startCloud, tick } from './lib.mjs';

let cloud; let inspectorPort;
before(async () => {
  inspectorPort = await new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
  cloud = await startCloud({ inspectorPort });
});
after(async () => { await cloud.stop(); cloud.remove(); });

test('after a start, and after ordinary use, no timer is waiting and no site was asked anything', async () => {
  const s = await cloud.addSchool({ host: 'one.test' });
  const b = s.browser(); await b.login();
  assert.equal((await s.probe('timers')).open, 0, 'right after the start');
  await b.post('/api/announcements', { kind: 'notice', content: { headlineEn: 'x' } });
  for (const u of ['/api/state', '/api/health', '/admin', '/api/schedule', '/stream']) await b.get(u);
  await tick(300);
  const t = await s.probe('timers');
  assert.equal(t.open, 0); assert.ok(t.held > 0, 'the app did try to plan things');
  assert.deepEqual(cloud.outsideCalls, []);
});

test('freeze, off-hours and resume leave no timer, end by the clock, and the school falls asleep', async () => {
  const s = await cloud.addSchool({ host: 'freeze.test' });
  const b = s.browser(); await b.login();
  const open = async () => (await s.probe('timers')).open;
  const set = await b.post('/api/freeze', { mode: 'message', message: 'Made up', duration: 'minutes', minutes: 1 });
  assert.equal(set.status, 200, set.text); assert.equal(set.body.active.mode, 'message');
  await tick(200); assert.equal(await open(), 0, 'after freeze');
  const off = await b.put('/api/freeze/schedule', { enabled: true, windows: [{ days: [0, 1, 2, 3, 4, 5, 6], from: '02:00', to: '02:01' }] });
  assert.equal(off.status, 200, off.text); await tick(200); assert.equal(await open(), 0, 'after off-hours');
  assert.equal((await b.del('/api/freeze')).status, 200); await tick(200); assert.equal(await open(), 0, 'after resume');
  const { born } = await s.probe('born');
  await tick(14_000);
  assert.notEqual((await s.probe('born')).born, born, 'it fell asleep by itself');
});

test('a timer that keeps starting itself is stopped', async () => {
  const s = await cloud.addSchool({ host: 'chain.test' });
  assert.ok(await s.app({ what: 'chain' }) <= 6);
  assert.equal((await s.probe('timers')).open, 0);
});

test('left alone it really falls asleep, with a line open, and the line survives', async () => {
  const s = await cloud.addSchool({ host: 'two.test' });
  const b = s.browser(); await b.login();
  const line = (h) => cloud.mf.dispatchFetch('https://two.test/live-line', { headers: { upgrade: 'websocket', origin: 'https://two.test', ...h } });
  const cookie = [...b.jar].map(([k, v]) => `${k}=${v}`).join('; ');
  assert.equal((await line({})).status, 404, 'a stranger gets no line');
  assert.equal((await line({ cookie, origin: 'https://evil.test' })).status, 403);
  const r = await line({ cookie });
  assert.equal(r.status, 101);
  const ws = r.webSocket; ws.accept(); const got = []; ws.addEventListener('message', (e) => got.push(e.data));
  const before = await s.probe('born');
  await tick(14_000); // the engine lets go of an idle object after about ten seconds
  ws.send('ping'); await tick(200);
  assert.deepEqual(got, ['pong'], 'the line is still open');
  const later = await s.probe('born');
  assert.notEqual(later.born, before.born, 'it was dropped from memory by itself');
  assert.equal(later.awake, false, 'and the ping did not start the app');
  assert.equal((await b.get('/api/me')).status, 200, 'it wakes on the next request');
  ws.close();
});

/** What is really in use: taking a heap snapshot makes the engine throw away its garbage first. */
async function heapBytes() {
  const ws = new WebSocket(`ws://127.0.0.1:${inspectorPort}/core:user:tachtach`);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0; const waiting = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d.result); };
  const ask = (method, params) => new Promise((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  await ask('HeapProfiler.enable');
  await ask('HeapProfiler.takeHeapSnapshot', { reportProgress: false });
  const { usedSize } = await ask('Runtime.getHeapUsage');
  ws.close();
  return usedSize;
}

test('memory stays flat over many wakes', { timeout: 90_000 }, async (t) => {
  const s = await cloud.addSchool({ host: 'three.test' });
  const wakes = async (n) => { for (let i = 0; i < n; i++) { const r = await s.browser().get('/login'); assert.equal(r.status, 200); await s.nap(); } await s.browser().get('/login'); };
  await wakes(10);
  const first = await heapBytes();
  await wakes(60);
  const middle = await heapBytes();
  await wakes(60);
  const last = await heapBytes();
  t.diagnostic(`heap after 10, 70 and 130 wakes: ${[first, middle, last].map((b) => (b / 1e6).toFixed(1)).join(', ')} MB`);
  assert.ok(last - first < 4e6, `grew ${((last - first) / 1e6).toFixed(1)} MB in 120 wakes`);
});
