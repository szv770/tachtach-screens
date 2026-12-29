import test from 'node:test';
import assert from 'node:assert/strict';
import { createScreensStore, cleanName, MAX_SCREENS, TICKET_MS } from '../src/server/screensStore.js';
import { SKIP } from '../src/server/storage.js';
import { cleanCode, showCode, CODE_CHARS, CONNECT_HASH } from '../src/shared/screenCode.js';

function made() {
  let doc = null; let t = 1_800_000_000_000; let line = Promise.resolve();
  const store = createScreensStore({ read: async () => doc, now: () => t, update: (fn) => (line = line.catch(() => {}).then(async () => { const out = await fn(doc ?? { version: 1, screens: [] }); if (out !== SKIP) doc = structuredClone(out); return out; })) });
  const connect = async (name) => { const p = await store.prepare({ name }); return { id: p.id, pass: await store.join(p.ticket) }; };
  return { store, connect, doc: () => doc, later: (ms) => { t += ms; } };
}

test('a ticket is good once, for a few minutes; only hashes are kept', async () => {
  const s = made(); const p = await s.store.prepare({ name: ' Hall\u202eway  1 ' });
  const both = await Promise.all([s.store.join(p.ticket), s.store.join(p.ticket)]);
  assert.equal(both.filter(Boolean).length, 1, 'two at the same moment: one wins');
  const pass = both.find(Boolean); const key = await s.store.find(pass); assert.ok(key); assert.equal(await s.store.valid(key), true);
  const text = JSON.stringify(s.doc()); assert.ok(!text.includes(pass.split('.')[1]) && !text.includes(p.ticket.split('.')[1]));
  assert.equal((await s.store.list())[0].name, 'Hall way 1');
  const late = await s.store.prepare({ name: 'Late' }); s.later(TICKET_MS + 1);
  assert.equal(await s.store.join(late.ticket), null); assert.equal((await s.store.list()).length, 1, 'and the place is gone');
});

test('wrong passes, a removed screen, another TV in the same place', async () => {
  const s = made(); const a = await s.connect('A'); const b = await s.connect('B');
  for (const bad of [undefined, '', 'x', a.id, `${a.id}.${'A'.repeat(43)}`, `${a.id}.${b.pass.split('.')[1]}`, `${a.pass}x`, ['a']]) assert.equal(await s.store.find(bad), null);
  const oldKey = await s.store.find(a.pass);
  const p = await s.store.prepare({ id: a.id }); assert.equal(await s.store.find(a.pass), oldKey, 'the old TV shows on until the new one is there');
  const fresh = await s.store.join(p.ticket);
  assert.equal(await s.store.find(a.pass), null); assert.equal(await s.store.valid(oldKey), false); assert.ok(await s.store.find(fresh));
  await s.store.remove(b.id); assert.equal(await s.store.find(b.pass), null);
  await assert.rejects(s.store.remove(b.id), /not in the list/); await assert.rejects(s.store.prepare({ id: 'nope' }), /not in the list/);
});

test('names and the number of screens', async () => {
  const s = made(); await s.connect('Hall'); await assert.rejects(s.store.prepare({ name: 'hall' }), /already/); await assert.rejects(s.store.prepare({ name: ' \n' }), /name/);
  const p = await s.store.prepare({ name: 'Gone' }); await s.store.giveUp(p.id); assert.equal(await s.store.join(p.ticket), null); assert.equal((await s.store.list()).length, 1);
  for (let i = 1; i < MAX_SCREENS; i++) await s.connect(`S${i}`); await assert.rejects(s.store.prepare({ name: 'One more' }), /20/);
  assert.equal(cleanName('x'.repeat(99)).length, 40);
});

test('a list that can not be read is an error, never "this pass is bad"', async () => {
  const store = createScreensStore({ read: async () => { throw new Error('disk'); }, update: async () => SKIP });
  await assert.rejects(store.find(`${'a'.repeat(16)}.${'A'.repeat(43)}`), /disk/);
});

test('the code: typed any way, nothing else accepted', () => {
  const code = CODE_CHARS.slice(0, 8); assert.equal(cleanCode(` ${showCode(code).toLowerCase()} `), code);
  for (const bad of ['', 'ABCD', `${code}A`, 'AAAA-AAA1', null, {}]) assert.equal(cleanCode(bad), null);
  assert.equal(CONNECT_HASH.exec(`#connect=${code}`)[1], code); assert.equal(CONNECT_HASH.exec(`#connect=${code}x`), null);
});

test('a try that never got its TV does not keep the name; a repeated ticket needs the proof and its time', async () => {
  const s = made(); const first = await s.store.prepare({ name: 'Hall' }); const second = await s.store.prepare({ name: 'hall' });
  assert.equal(await s.store.join(first.ticket), null); const proof = 'p'.repeat(32); const a = await s.store.join(second.ticket, proof); assert.ok(a);
  assert.equal(await s.store.join(second.ticket), null); assert.equal(await s.store.join(second.ticket, 'q'.repeat(32)), null);
  const b = await s.store.join(second.ticket, proof); assert.ok(await s.store.find(b)); assert.equal(await s.store.find(a), null);
  s.later(TICKET_MS + 1); assert.equal(await s.store.join(second.ticket, proof), null);
  await assert.rejects(s.store.prepare({ name: 'Hall' }), /already/);
});
