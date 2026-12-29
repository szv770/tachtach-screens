/** Nightly copies, the way back, and the locked file an admin can download. Made-up schools in the real engine. */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { madeUpSchool, PASSWORD, startCloud, storedBytes } from './lib.mjs';
import { run } from '../setup/school-tool.mjs';
import door from '../setup/door.mjs';
import { openBackup } from '../../../src/server/backupFile.js';

const HOUR = 36e5; const TOKEN = 'made-up-session-of-an-admin-for-backups'; const signed = () => new Map([['__Host-tachtach_session', TOKEN]]);
const SLIDE = { id: 'keep-me', type: 'CUSTOM', label: 'Made-up slide Zebra', enabled: true, order: 0 };
let cloud; let s; let b; let bucket;
const tool = (id, args, { sure = id } = {}) => run([args[0], id, ...args.slice(1)], { ask: (action, body) => cloud.probe(id, action, body), write: async () => 'a file', sure: async () => sure });
const ids = async () => (await b.get('/api/slides')).body.map((x) => x.id);
const keys = async (prefix) => { const out = []; let cursor; do { const p = await bucket.list({ prefix, cursor }); out.push(...p.objects.map((o) => o.key)); cursor = p.truncated ? p.cursor : undefined; } while (cursor); return out; };

before(async () => {
  cloud = await startCloud(); bucket = await cloud.mf.getR2Bucket('FILES', 'tachtach');
  s = await cloud.addSchool({ host: 'one.test', docs: { ...(await madeUpSchool({ adminToken: TOKEN })), 'slides.json': [SLIDE], 'roster.json': { people: [{ id: 'p1', firstHe: 'אבא', lastHe: 'במציאות', name: 'Made Up Child', birthday: null }] } } });
  b = s.browser({ jar: signed() }); await b.get('/api/state');
});
after(async () => { await cloud.stop(); cloud.remove(); });

test('the night: a job of the alarm makes a copy, encrypted, once a day, and Health knows', async (t) => {
  assert.equal((await b.get('/api/system/backup')).body.last.at, null);
  assert.equal((await s.probe('refresh')).backup, true);
  const { body } = await b.get('/api/system/backup');
  assert.equal(body.available, true); assert.ok(body.last.at > Date.now() - 60_000); assert.match(body.last.date, /^\d{4}-\d\d-\d\d$/); t.diagnostic(JSON.stringify(body.last));
  const all = await keys(`${s.id}/backup/`); assert.ok(all.includes(`${s.id}/backup/${body.last.date}/users.json`));
  for (const k of all) assert.doesNotMatch(Buffer.from(await (await bucket.get(k)).arrayBuffer()).toString('latin1'), /Zebra|Made Up|passwordHash|"slides/);
  assert.equal('backup' in await s.probe('refresh'), false, 'not twice in one night');
  assert.equal((await b.get('/api/health')).body.checks.find((c) => c.id === 'backup').status, 'ok');
  assert.equal((await s.browser().get('/api/system/backup')).status, 401);
  const editor = s.browser(); await editor.login(); assert.equal((await editor.get('/api/system/backup')).status, 403);
});

test('14 nights are kept', async () => {
  for (let i = 1; i <= 16; i++) { await s.probe('clock', { skew: i * 24 * HOUR }); await s.probe('refresh'); }
  const names = new Set((await keys(`${s.id}/backup/`)).map((k) => k.split('/')[2])); // the copy's own Date is the machine's, so all stand under today
  assert.ok(names.size <= 14);
  for (let i = 1; i <= 16; i++) await bucket.put(`${s.id}/backup/2026-01-${String(i).padStart(2, '0')}/index.json`, '{}');
  await bucket.put('s-ffffffffffffffff/backup/2020-01-01/index.json', '{}');
  await s.probe('clock', { skew: 17 * 24 * HOUR }); await s.probe('refresh');
  const left = [...new Set((await keys(`${s.id}/backup/`)).map((k) => k.split('/')[2]))].sort();
  assert.equal(left.length, 14); assert.ok(!left.includes('2026-01-03') && left.includes('2026-01-16'));
  assert.equal((await keys('s-ffffffffffffffff/')).length, 1, 'another school’s are never touched');
  await s.probe('clock', { skew: 0 });
});

test('a deleted slide comes back, and so does what was there before the restore', async () => {
  const { last } = await s.probe('backups');
  assert.ok((await b.del('/api/slides/keep-me')).status < 300); assert.ok(!(await ids()).includes('keep-me'));
  await assert.rejects(tool(s.id, ['restore', last.date, 'slides.json'], { sure: 'yes' }), /Not confirmed/); assert.ok(!(await ids()).includes('keep-me'));
  const said = await tool(s.id, ['restore', last.date, 'slides.json']);
  assert.ok((await ids()).includes('keep-me')); // only one list was taken back, so the admin is still signed in
  const before = /before: (before-\S+)/.exec(said)[1];
  await tool(s.id, ['restore', before]);
  assert.equal((await b.get('/api/slides')).status, 401, 'after a whole restore everybody signs in again');
  await b.login('editor'); assert.ok(!(await ids()).includes('keep-me'));
  await tool(s.id, ['restore', last.date]); await b.login('editor'); assert.ok((await ids()).includes('keep-me'));
});

test('a damaged copy, one of another school or one without its list is refused, and nothing changes', async () => {
  const { last } = await s.probe('backups'); const at = `${s.id}/backup/${last.date}`;
  const rows = JSON.stringify(await s.probe('rows')); const good = Buffer.from(await (await bucket.get(`${at}/slides.json`)).arrayBuffer());
  const bent = Buffer.from(good); bent[40] ^= 1; await bucket.put(`${at}/slides.json`, bent);
  await assert.rejects(tool(s.id, ['restore', last.date]), /damaged/);
  await bucket.delete(`${at}/slides.json`); await assert.rejects(tool(s.id, ['restore', last.date]), /damaged/);
  await bucket.put(`${at}/slides.json`, good);
  for (const k of await keys(`${at}/`)) await bucket.put(k.replace(last.date, '2025-05-05'), await (await bucket.get(k)).arrayBuffer());
  await assert.rejects(tool(s.id, ['restore', '2025-05-05']), /damaged/); // a copy under another day's name
  const other = await cloud.addSchool({ host: 'two.test' }); const mine = JSON.stringify(await other.probe('rows'));
  for (const k of await keys(`${at}/`)) await bucket.put(k.replace(s.id, other.id), await (await bucket.get(k)).arrayBuffer());
  await assert.rejects(tool(other.id, ['restore', last.date]), /damaged/); assert.equal(JSON.stringify(await other.probe('rows')), mine);
  for (const name of ['../x', '2025-01-01/..', 'before-x', '2024-01-01']) await assert.rejects(tool(s.id, ['restore', name]));
  assert.equal(JSON.stringify(await s.probe('rows')), rows);
});

test('the whole database lost: the copy brings the school back, with the same logins', async () => {
  const { last } = await s.probe('backups');
  await s.probe('wipe'); await s.nap(); assert.equal((await b.get('/login')).status, 503);
  await tool(s.id, ['restore', last.date]);
  await b.login('editor'); assert.ok((await ids()).includes('keep-me'));
});

test('back in time: only the last 30 days, with a copy first (the engine here can not really do it: what is asked of it is checked)', async () => {
  await s.probe('fakeTime');
  for (const to of [Date.now() + 1e6, Date.now() - 31 * 24 * HOUR, 'x']) await assert.rejects(s.probe('rewind', { to }));
  const to = Date.now() - 2 * HOUR; const r = await s.probe('rewind', { to });
  assert.match(r.before, /^before-/); assert.equal(r.undo, 'made-up-undo');
  await new Promise((x) => { setTimeout(x, 500); });
  assert.deepEqual(await s.probe('rewound'), { rewound: `bookmark-${to}`, restarted: true });
});

test('the file an admin downloads: locked with a password of their choice, opened with the script', async () => {
  const doc = await madeUpSchool({ adminToken: TOKEN }); doc['users.json'].users[0].totpEnabled = false;
  const three = await cloud.addSchool({ host: 'three.test', docs: { ...doc, 'slides.json': [SLIDE] } }); const a = three.browser({ jar: signed() }); await a.get('/api/state');
  const want = (x) => a.post('/api/system/backup/download', { password: PASSWORD, filePassword: 'a long file password', ...x }, { raw: true });
  assert.equal((await want({ password: 'wrong' })).status, 400); assert.equal((await want({ filePassword: 'short' })).status, 400);
  const e = three.browser(); await e.login(); assert.equal((await e.post('/api/system/backup/download', { password: PASSWORD, filePassword: 'a long file password' })).status, 403);
  const r = await want({}); assert.equal(r.status, 200); assert.match(r.headers.get('content-disposition'), /\.ttbackup"$/);
  const file = Buffer.from(await r.arrayBuffer()); assert.doesNotMatch(file.toString('latin1'), /Zebra|passwordHash/);
  const { docs } = await openBackup(file, 'a long file password');
  assert.ok(docs['slides.json'].some((x) => x.id === 'keep-me')); assert.deepEqual(docs['users.json'].users[0].sessions, []); assert.ok(!('cloud-keys.json' in docs) && !('screens.json' in docs));
  await assert.rejects(openBackup(file, 'another password'), /not right/);
  const bent = Buffer.from(file); bent[bent.length - 30] ^= 1; await assert.rejects(openBackup(bent, 'a long file password'), /damaged/);
  const head = Buffer.from(file.toString('latin1').replace('"p":1', '"p":2'), 'latin1'); await assert.rejects(openBackup(head, 'a long file password'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-open-')); fs.writeFileSync(path.join(dir, 'x.ttbackup'), file);
  const script = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../../scripts/open-backup.mjs');
  const out = spawnSync(process.execPath, [script, path.join(dir, 'x.ttbackup'), path.join(dir, 'out')], { input: 'a long file password\n', encoding: 'utf8' });
  assert.equal(out.status, 0, out.stderr); assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'out/slides.json'), 'utf8')).some((x) => x.id === 'keep-me'), true);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('without a bucket: no job, no promise', async (t) => {
  const bare = await startCloud({ files: false }); t.after(async () => { await bare.stop(); bare.remove(); });
  const x = await bare.addSchool({ host: 'bare.test', docs: await madeUpSchool({ adminToken: TOKEN }) });
  assert.equal('backup' in await x.probe('refresh'), false);
  const a = x.browser({ jar: signed() });
  assert.equal((await a.get('/api/system/backup')).body.last.ready, false);
  assert.equal((await a.get('/api/health')).body.checks.find((c) => c.id === 'backup').status, 'info');
});

test('the setup door: nothing without the key, and a restore only with the school typed again', async () => {
  const KEY = 'k'.repeat(43); const calls = [];
  const env = { SETUP_KEY: KEY, SCHOOL: { getByName: (id) => new Proxy({}, { get: (_, what) => async (o) => { calls.push([id, what, o]); return { fine: true }; } }) } };
  crypto.subtle.timingSafeEqual ??= (a, c) => Buffer.from(a).equals(Buffer.from(c)); // only in the engine
  const ask = async (body, key = KEY) => door.fetch(new Request('https://door.test/', { method: 'POST', headers: { authorization: `Bearer ${key}` }, body: JSON.stringify(body) }), env);
  assert.equal((await ask({ id: s.id, action: 'backups' }, 'x'.repeat(43))).status, 404);
  assert.equal((await ask({ id: s.id, action: 'restore', name: 'x' })).status, 400); assert.equal((await ask({ id: s.id, action: 'constructor' })).status, 400);
  assert.equal(calls.length, 0);
  assert.equal((await ask({ id: s.id, action: 'restore', name: '2027-01-01', sure: s.id })).status, 200); assert.equal((await ask({ id: s.id, docs: {} })).status, 200);
  assert.deepEqual(calls.map((c) => c[1]), ['restore', 'provision']);
});

test('nothing readable on the disk of the engine either', () => {
  assert.ok(createHash('sha256')); for (const { file, bytes } of storedBytes(cloud.dir)) assert.ok(!bytes.includes('Made Up Child') && !bytes.includes('Zebra'), file);
});
