// Where uploaded files lie on the Pi and on Windows (src/server/fileStore.js): the same folders, names, answers and headers as before the cloud version needed a seam.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-store-'));
process.env.TACHTACH_DATA_DIR = dir;
const { default: express } = await import('express');
const files = await import('../src/server/fileStore.js');
const { filesGate } = await import('../src/server/filesGate.js');
const { cleanFiles } = await import('../src/server/cleanup.js');
const { cloudUploads } = await import('../src/server/cloudUploads.js');
test.after(() => { fs.rmSync(dir, { recursive: true, force: true }); setTimeout(() => process.exit(), 200).unref(); });

test('put, list, has, usage, remove', async () => {
  assert.deepEqual(await files.list('uploads'), [], 'no folder yet'); assert.deepEqual(await files.folders('google-photos'), []);
  await files.put('uploads', 'a.jpg', Buffer.from('abc')); await files.put('google-photos', 'album1/x.jpg', Buffer.from('12345'));
  assert.equal(fs.readFileSync(path.join(dir, 'uploads/a.jpg'), 'utf8'), 'abc');
  const [f] = await files.list('uploads'); assert.deepEqual([f.name, f.bytes], ['a.jpg', 3]); assert.ok(Math.abs(f.at - Date.now()) < 5000);
  assert.equal(await files.has('uploads', 'a.jpg'), true); assert.equal(await files.has('uploads', 'b.jpg'), false);
  assert.deepEqual(await files.usage('uploads'), { bytes: 3, count: 1 }); assert.deepEqual(await files.names('google-photos'), ['album1/x.jpg']);
  await files.remove('uploads', ['nothing.jpg', 'a.jpg']); assert.deepEqual(await files.names('uploads'), []);
  assert.equal(await files.removeFolder('google-photos', 'album1'), 5); assert.deepEqual(await files.folders('google-photos'), []);
  assert.ok((await files.space()).freeBytes > 0);
});

test('a name never leads out of the folder', async () => {
  fs.writeFileSync(path.join(dir, 'users.json'), '{}');
  for (const bad of ['../users.json', '..', '', '.', 'a/b.jpg', '..\\users.json', 'a\0.jpg']) { await assert.rejects(files.remove('uploads', bad), bad); await assert.rejects(files.put('uploads', bad, Buffer.from('x')), bad); }
  await assert.rejects(files.removeFolder('google-photos', '..')); await assert.rejects(files.put('google-photos', '../x.jpg', Buffer.from('x'))); await assert.rejects(files.list('users'));
  assert.ok(fs.existsSync(path.join(dir, 'users.json')));
});

test('handed out as always: no sign-in on this machine, the same headers', async () => {
  assert.equal(cloudUploads, null);
  await files.put('uploads', 'a.png', Buffer.from('png')); await files.put('fonts', 'f.ttf', Buffer.from('font'));
  const app = express(); for (const a of ['uploads', 'fonts']) app.use(`/${a}`, filesGate, files.serve(a));
  const server = app.listen(0, '127.0.0.1'); await new Promise((r) => { server.on('listening', r); });
  const get = (url) => new Promise((ok) => { http.get({ port: server.address().port, path: url }, (r) => { r.resume(); ok({ status: r.statusCode, h: r.headers }); }); });
  try {
    const u = await get('/uploads/a.png'); assert.equal(u.status, 200);
    assert.equal(u.h['cache-control'], 'public, max-age=604800'); assert.equal(u.h['x-content-type-options'], 'nosniff'); assert.equal(u.h['content-security-policy'], "default-src 'none'; img-src 'self'; media-src 'self'");
    const f = await get('/fonts/f.ttf'); assert.equal(f.h['cache-control'], 'public, max-age=2592000'); assert.equal(f.h['access-control-allow-origin'], '*');
    assert.equal((await get('/uploads/..%2fusers.json')).status, 404); assert.equal((await get('/uploads/none.png')).status, 404);
  } finally { server.close(); }
});

test('the clean-up takes what nothing shows and is older than a day, and albums that are gone', async () => {
  const id = '11111111-1111-4111-8111-111111111111'; const old = new Date(Date.now() - 2 * 864e5);
  for (const n of [`${id}.jpg`, `${id}-blur.jpg`, 'loose.jpg', 'young.jpg']) { await files.put('uploads', n, Buffer.from('x')); if (n !== 'young.jpg') fs.utimesSync(path.join(dir, 'uploads', n), old, old); }
  await files.remove('uploads', 'a.png'); fs.writeFileSync(path.join(dir, 'slides.json'), JSON.stringify([{ id: 's', mediaId: id }]));
  await files.put('google-photos', 'gone/1.jpg', Buffer.from('12')); await files.put('google-photos', 'kept/1.jpg', Buffer.from('12')); fs.writeFileSync(path.join(dir, 'google-photos/gone.json'), '{}');
  fs.writeFileSync(path.join(dir, 'google-albums.json'), JSON.stringify([{ id: 'k', albumId: 'kept' }]));
  const r = await cleanFiles();
  assert.deepEqual(r.deletedFiles.sort(), ['google-photos/gone.json', 'google-photos/gone/', 'uploads/loose.jpg']); assert.equal(r.freedBytes, 5);
  assert.deepEqual((await files.names('uploads')).sort(), [`${id}-blur.jpg`, `${id}.jpg`, 'young.jpg']);
});
