import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { handleStore, importKey, seal, unseal, validKey } from '../cloud/gateway.mjs';
import { trustProxyFor } from '../src/server/clientIp.js';

// a pretend R2 bucket (pages of 3, so listing must follow the cursor)
const objs = new Map();
const wrap = (b) => ({ body: b, arrayBuffer: async () => new Uint8Array(b).buffer });
const bucket = {
  async list({ prefix, cursor }) { const ks = [...objs.keys()].filter((k) => k.startsWith(prefix)).sort(); const at = Number(cursor || 0); return { objects: ks.slice(at, at + 3).map((key) => ({ key, size: objs.get(key).length })), truncated: at + 3 < ks.length, cursor: String(at + 3) }; },
  async get(k) { return objs.has(k) ? wrap(objs.get(k)) : null; },
  async head(k) { return objs.has(k) ? {} : null; },
  async put(k, v) { objs.set(k, Buffer.from(v)); },
  async delete(k) { objs.delete(k); },
};
const KEY = await importKey(Buffer.alloc(32, 7).toString('base64'));
let down = false;
const order = [];
const srv = http.createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  if (down) { res.writeHead(403).end(); return; }
  if (req.method === 'PUT') order.push(req.url);
  const r = await handleStore(new Request(`http://store${req.url}`, { method: req.method, ...(req.method === 'PUT' ? { body: Buffer.concat(chunks) } : {}) }), { bucket, org: 'school-a', cryptoKey: KEY });
  res.writeHead(r.status); res.end(Buffer.from(await r.arrayBuffer()));
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-cloud-'));
process.env.TACHTACH_DATA_DIR = dir;
process.env.TACHTACH_CLOUD_STORE = `http://127.0.0.1:${srv.address().port}`;
const { writeJSON, readJSON } = await import('../src/server/storage.js');
const { restore, sweep } = await import('../src/server/cloudStore.js');
test.after(() => { srv.close(); fs.rmSync(dir, { recursive: true, force: true }); });
const wipe = () => { for (const f of fs.readdirSync(dir)) fs.rmSync(path.join(dir, f), { recursive: true, force: true }); };

test('a save is in permanent storage when it returns, and a wiped disk comes back the same', async () => {
  fs.mkdirSync(path.join(dir, 'uploads'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'rss-cache'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'uploads', 'pic.jpg'), Buffer.from([1, 2, 3, 250]));
  await writeJSON('slides.json', [{ image: 'pic.jpg' }]);
  await writeJSON('roster.json', { people: [{ name: 'Mendel Test' }] });
  for (const n of ['a', 'b', 'c']) await writeJSON(`${n}.json`, { n });
  assert.ok(order.indexOf('/v1/o/uploads/pic.jpg') < order.indexOf('/v1/o/slides.json'), 'the picture goes up before the list that uses it');
  wipe();
  assert.equal(await restore(), 6);
  assert.deepEqual(await readJSON('slides.json'), [{ image: 'pic.jpg' }]);
  assert.equal((await readJSON('roster.json')).people[0].name, 'Mendel Test');
  assert.deepEqual([...fs.readFileSync(path.join(dir, 'uploads', 'pic.jpg'))], [1, 2, 3, 250]);
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(dir, 'roster.json')).mode & 0o777, 0o600);
});

test('when storage refuses, the save fails and the old value stays', async () => {
  down = true;
  await assert.rejects(writeJSON('slides.json', ['lost']), /permanent storage/);
  assert.deepEqual(await readJSON('slides.json'), [{ image: 'pic.jpg' }]);
  await assert.rejects(restore(), /permanent storage/);
  down = false;
});

test('names are unreadable in the bucket, and a document can not be moved to another school', async () => {
  const raw = objs.get('orgs/school-a/roster.json');
  assert.ok(!raw.toString('latin1').includes('Mendel'));
  await assert.rejects(unseal(KEY, 'school-b', 'roster.json', raw));
  await assert.rejects(unseal(KEY, 'school-a', 'users.json', raw));
  assert.equal(Buffer.from(await unseal(KEY, 'x', 'a.json', await seal(KEY, 'x', 'a.json', Buffer.from('hi')))).toString(), 'hi');
});

test('yesterday\'s version is kept once per day; removed pictures are removed', async () => {
  const day = new Date().toISOString().slice(0, 10);
  await writeJSON('hist.json', 'one'); await writeJSON('hist.json', 'two'); await writeJSON('hist.json', 'three');
  const at = `orgs/school-a/hist.json`;
  assert.equal(JSON.parse(Buffer.from(await unseal(KEY, 'school-a', 'hist.json', objs.get(`history/${day}/${at}`)))), 'one');
  fs.rmSync(path.join(dir, 'uploads', 'pic.jpg'));
  await sweep();
  assert.ok(!objs.has('orgs/school-a/uploads/pic.jpg'));
});

test('names that could leave the school\'s own folder are refused', async () => {
  for (const k of ['../x.json', 'a/../b.json', 'uploads/../../x', 'other/x.png', 'x.txt', '', 'uploads//x', '/x.json', 'uploads/..%2f']) assert.equal(validKey(k), false, k);
  for (const k of ['settings.json', 'uploads/a b.jpg', 'google-photos/x/1.jpg', 'rss-cache/f.json']) assert.equal(validKey(k), true, k);
  const r = await handleStore(new Request('http://s/v1/o/..%2Fschool-b%2Fusers.json'), { bucket, org: 'school-a', cryptoKey: KEY });
  assert.equal(r.status, 400);
});

test('visitor addresses: the Pi rule is unchanged, the cloud trusts exactly one hop', () => {
  assert.equal(trustProxyFor({}), null);
  assert.equal(trustProxyFor({ TRUST_PROXY: '1' }), 'loopback');
  assert.equal(trustProxyFor({ TACHTACH_CLOUD_STORE: 'http://s' }), 1);
});
