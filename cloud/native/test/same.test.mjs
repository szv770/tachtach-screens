/** Every readable address of the admin, asked from the ordinary Node version and from the cloud version with the same made-up documents. */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { READ_ROUTES } from '../../../src/shared/permissions.js';
import { madeUpSchool, startCloud } from './lib.mjs';

const ZONE = 'Asia/Jerusalem'; // the test machine is not there
const TOKEN = 'made-up-session-token-for-the-admin';
/** These describe the machine, the clock or the network, so only the status is compared. */
const STATUS_ONLY = new Set(['/api/system/move', '/api/system/backup' /* the one is only on a Pi, the other only here */, '/api/videos' /* the room left is this disk's on a Pi, the school's share of the bucket here */, '/api/screens' /* here the TVs that were connected, on a Pi the one that is plugged in */, '/api/health', '/api/system/info', '/api/system/update', '/api/system/update/status', '/api/ai/status', '/api/activity', '/api/push/status', '/api/system/data-pack', '/api/chazan/calendar', '/api/team', '/api/screen/status', '/api/system/live' /* a random word per school */]);
let cloud; let node; let port; let b; let dir;

before(async () => {
  const docs = {
    ...(await madeUpSchool({ timezone: ZONE, adminToken: TOKEN })),
    'announcements.json': { version: 1, items: [{ id: 'one', kind: 'notice', display: 'slide', status: 'published', enabled: true, createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z', content: { headlineEn: 'Made-up news' } }] },
    'roster.json': { people: [{ id: 'p1', firstHe: 'אבא', lastHe: 'במציאות', name: 'Made Up', birthday: { day: 3, month: 'Shevat' } }] },
    'rss-feeds.json': [{ id: 'feed1', name: 'Made-up feed', url: 'https://feeds.test/x.xml', enabled: true }],
    'custom-days.json': [{ id: 'd1', date: '2027-01-20', label: 'Made-up day' }],
  };
  cloud = await startCloud();
  const school = await cloud.addSchool({ host: 'same.test', timezone: ZONE, docs });
  b = school.browser({ jar: new Map([['__Host-tachtach_session', TOKEN]]) });
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-same-'));
  for (const [name, value] of Object.entries(docs)) fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
  const here = path.dirname(fileURLToPath(import.meta.url));
  node = fork(path.join(here, 'node-server.mjs'), { env: { PATH: process.env.PATH, HOME: dir, TACHTACH_DATA_DIR: dir, TRUST_PROXY: '1', TZ: ZONE, TACHTACH_PDF: 'off', NODE_ENV: 'production' }, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
  port = await new Promise((r, j) => { node.on('message', r); node.on('exit', (c) => j(new Error(`node version stopped (${c})`))); });
});
after(async () => { node.removeAllListeners('exit'); node.kill(); await cloud.stop(); cloud.remove(); fs.rmSync(dir, { recursive: true, force: true }); });

const params = { ':id': 'x', ':feedId': 'feed1' };
const query = { '/api/schedule/dates': '?from=2027-01-01&to=2027-01-07', '/api/schedule/zmanim': '?date=2027-01-10', '/api/preview-state': '?date=2027-01-10', '/api/embed-probe': '?url=https%3A%2F%2Fexample.test', '/api/chazan/calendar': '?range=2027-01&format=html' };
/** Random ids and "when was this made" can not be equal in two separate runs. */
const steady = (v, key = '') => {
  if (Array.isArray(v)) return v.map((x) => steady(x));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, steady(x, k)]));
  if (key === 'now' || (typeof v === 'string' && /(At|timestamp|lastSeen)$/.test(key))) return '-';
  return typeof v === 'string' ? v.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f-]{22}/g, '-uuid-').replace(/^w_[0-9a-z]+_[0-9a-z]+_[0-9a-z]{4}$/, '-word-') : v;
};

for (const { route } of READ_ROUTES) {
  const url = route.replace(/:\w+/g, (p) => params[p]) + (query[route] || '');
  test(`GET ${route}`, async (t) => {
    const mine = await b.get(url);
    const r = await fetch(`http://127.0.0.1:${port}${url}`, { headers: { cookie: `tachtach_session=${TOKEN}`, 'x-forwarded-for': '203.0.113.9' }, redirect: 'manual' });
    const text = await r.text();
    assert.equal(mine.status, r.status, `cloud said ${mine.status} (${mine.text.slice(0, 200)}), Node said ${r.status} (${text.slice(0, 200)})`);
    t.diagnostic(`${mine.status}`);
    if (STATUS_ONLY.has(route)) return;
    assert.equal(mine.headers.get('content-type'), r.headers.get('content-type'));
    let json = null; try { json = JSON.parse(text); } catch { /* a page */ }
    if (json !== null) assert.deepEqual(steady(mine.body), steady(json)); else assert.equal(mine.text, text);
  });
}
