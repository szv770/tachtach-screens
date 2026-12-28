/** The cloud version's countdown messages (src/server/countdown.js): what an open TV hears at the moment a countdown begins or ends. */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { dayCodeFor } from '../src/shared/scheduleDays.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-cd-'));
process.env.TACHTACH_DATA_DIR = dir; process.env.TACHTACH_CLOUD_NATIVE = '1';
after(() => { fs.rmSync(dir, { recursive: true, force: true }); setImmediate(() => process.exit()); }); // sse.js keeps a heartbeat timer
const { initCountdowns, countdownEdge, tellCountdownEdges } = await import('../src/server/countdown.js');
const { addClient } = await import('../src/server/sse.js');

test('overlapping countdowns: after every beginning and every end the TV shows the one that comes first', async () => {
  const today = new Date(); const at = (h, m) => new Date(today.getFullYear(), today.getMonth(), today.getDate(), h, m).getTime();
  const entry = (id, time, alertBefore) => ({ id, name: id, time, days: [dayCodeFor(today)], enabled: true, alertBefore });
  const write = (name, v) => fs.writeFileSync(path.join(dir, name), JSON.stringify(v));
  write('slides.json', [{ id: 's', type: 'SCHEDULE', enabled: true }]);
  write('schedule.json', { categories: [], entries: [entry('A', '10:00', 5), entry('B', '10:05', 12), entry('C', '10:20', 2)] });
  await initCountdowns();
  const got = []; const res = Object.assign(new EventEmitter(), { writeHead() {}, write: (x) => { const m = JSON.parse(x.slice(6)); if (m.type.startsWith('countdown')) got.push(m); return true; }, end() {} });
  addClient(res);
  let shows = null; const seen = [];
  for (let was = at(9, 0), t; (t = countdownEdge(was)) < Infinity; was = t) {
    got.length = 0; tellCountdownEdges(was, t);
    for (const m of got) shows = m.type === 'countdown-start' ? m.data : null; // exactly what src/screen/App.jsx does
    seen.push([new Date(t).toTimeString().slice(0, 5), shows?.id ?? null, shows?.secondsRemaining ?? null]);
  }
  assert.deepEqual(seen, [['09:53', 'B', 720], ['09:55', 'A', 300], ['10:00', 'B', 300], ['10:05', null, null], ['10:18', 'C', 120], ['10:20', null, null]]);
});
