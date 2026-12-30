/** The move from the Pi's terminal (deploy/move-to-cloud.mjs): what it stops, starts, asks and shows, with a made-up mover. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { run, writeScreenUrl, readScreenHost } from '../deploy/move-to-cloud.mjs';

const good = { docs: [{ label: 'Slides', here: 9, there: 9, same: true }], areas: [{ label: 'Pictures', here: 3, there: 3, same: true }], left: [], ok: true, complete: true };
function stage({ answer = 'yes', result = good, copyError = null, finish = 'moved', state = null, used = false } = {}) {
  const did = []; const said = []; let st = state; let error = null; let res = null;
  const mover = {
    movedTo: async () => (st === 'moved' ? { host: 'school.test' } : null), finishing: async () => (st === 'finishing' ? { host: 'school.test' } : null),
    copy: async () => { did.push('copy'); if (used) st = 'moved'; error = copyError; res = copyError ? null : result; },
    finish: async () => { did.push('finish'); if (finish === 'throw') throw new Error('x'); if (finish === 'moved') st = 'moved'; else { st = finish; error = 'no answer yet'; } },
    undo: async () => { did.push('undo'); st = null; },
    status: async () => ({ state: st ?? (res ? 'copied' : 'new'), host: 'school.test', job: null, result: res, error }),
  };
  const io = { mover, say: (t) => said.push(t), ask: async () => answer, secret: async () => 'https://school.test/#mv_x', allowed: async () => did.push('allowed'), server: async (d) => did.push(d), tv: async (h) => did.push(`tv:${h}`) };
  return { io, did, said };
}

test('the whole move: copy with the server on, the switch with the server off, then the TV', async () => {
  const s = stage(); assert.equal(await run([], s.io), true);
  assert.deepEqual(s.did, ['allowed', 'copy', 'stop', 'finish', 'start', 'tv:school.test']);
  assert.ok(!s.said.join('').includes('mv_'), 'the code is never shown');
});
test('no yes, a failed copy or two different sides: nothing is stopped or switched', async () => {
  for (const o of [{ answer: 'y' }, { answer: '' }, { copyError: 'lost' }, { result: { ...good, ok: false } }]) { const s = stage(o); assert.equal(await run([], s.io), false); assert.deepEqual(s.did, ['allowed', 'copy']); }
});
test('the server always comes back, and the TV stays with the Pi when it is not clear', async () => {
  let s = stage({ finish: 'finishing' }); assert.equal(await run([], s.io), false); assert.deepEqual(s.did.slice(-2), ['finish', 'start']);
  s = stage({ finish: 'throw' }); await assert.rejects(run([], s.io)); assert.deepEqual(s.did.slice(-2), ['finish', 'start']);
});
test('a link that was used before: nothing is copied, so it asks, and "no" leaves the Pi as the school', async () => {
  let s = stage({ used: true, answer: 'no' }); assert.equal(await run([], s.io), false); assert.deepEqual(s.did, ['allowed', 'copy', 'undo']);
  s = stage({ used: true }); assert.equal(await run([], s.io), true); assert.deepEqual(s.did, ['allowed', 'copy', 'stop', 'start', 'tv:school.test']);
});
test('the way back, and only the TV', async () => {
  let s = stage({ state: 'moved' }); assert.equal(await run(['back'], s.io), true); assert.deepEqual(s.did, ['allowed', 'stop', 'undo', 'start', 'tv:null']);
  s = stage({ state: 'moved', answer: 'no' }); assert.equal(await run(['back'], s.io), false); assert.deepEqual(s.did, []);
  s = stage(); assert.equal(await run(['back'], s.io), false); assert.deepEqual(s.did, []);
  s = stage(); assert.equal(await run(['screen', 'cloud'], s.io), false); assert.deepEqual(s.did, []);
  s = stage({ state: 'moved' }); assert.equal(await run([], s.io), true); assert.deepEqual(s.did, ['allowed', 'tv:school.test']);
});
test('the TV keeps the address where it was connected: its pass is good only there', async () => {
  let s = stage({ state: 'moved' }); s.io.tvNow = () => 'own.test'; assert.equal(await run(['screen', 'cloud'], s.io), true); assert.deepEqual(s.did, ['allowed', 'tv:own.test']);
  s = stage({ state: 'moved' }); s.io.tvNow = () => 'own.test'; assert.equal(await run([], s.io), true); assert.deepEqual(s.did, ['allowed', 'tv:own.test']);
  s = stage({ state: 'moved' }); s.io.tvNow = () => 'own.test'; assert.equal(await run(['screen', 'cloud', 'new.test'], s.io), true); assert.deepEqual(s.did, ['allowed', 'tv:new.test']);
  s = stage({ state: 'moved' }); assert.equal(await run(['screen', 'cloud', 'https://new.test/'], s.io), false); assert.deepEqual(s.did, []);
});
test('the launcher of the TV takes the address from the file, and only a good one', { skip: process.platform === 'win32' }, () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-kiosk-')); const file = path.join(home, '.config/tachtach/screen-url');
  const src = fs.readFileSync(new URL('../deploy/kiosk-launch.sh', import.meta.url), 'utf8'); const head = `${src.slice(src.indexOf('SCREEN_URL='), src.indexOf('EXTRA_FLAGS='))}echo "$SCREEN_URL"`;
  const url = () => execFileSync('bash', ['-c', `set -u\n${head}`], { env: { HOME: home, PATH: process.env.PATH }, encoding: 'utf8' }).trim();
  try {
    assert.equal(url(), 'http://127.0.0.1:3000/screen');
    writeScreenUrl('school.test', file); assert.equal(url(), 'https://school.test/tv'); assert.equal(readScreenHost(file), 'school.test');
    fs.writeFileSync(file, 'https://x.test/tv --bad\n'); assert.equal(readScreenHost(file), null); assert.equal(url(), 'http://127.0.0.1:3000/screen');
    writeScreenUrl(null, file); assert.equal(url(), 'http://127.0.0.1:3000/screen');
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});
