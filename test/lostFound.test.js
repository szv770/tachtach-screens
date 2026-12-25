import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLostFound, LF_ITEMS } from '../src/shared/lostFound.js';
import { createItem } from '../src/server/announcements-model.js';
import { stripModel } from '../src/shared/stripModels.js';
import { modelFor } from '../src/shared/takeoverModel.js';

test('found: asks for the owner, never shows where or how much', () => {
  const r = buildLostFound({ side: 'found', item: 'money', person: 'the office', where: 'the zal' });
  const n = r.body.content.notice;
  assert.ok(r.ready);
  assert.deepEqual([n.pre, n.focus, n.focusHe], ['Did you lose it?', 'Money found', 'נמצא כסף']);
  assert.equal(n.post, 'Please see the office. Say how much it was and where you lost it.');
  assert.ok(!JSON.stringify(r.body).includes('zal'), 'a place typed on the lost side does not leak');
});

test('lost: asks the finder to bring it, place is optional', () => {
  const n = (f) => buildLostFound({ side: 'lost', person: 'Office', ...f }).body.content.notice;
  assert.equal(n({ item: 'money', where: 'the zal' }).post, 'Last seen: the zal. Please bring it to Office.');
  assert.equal(n({ item: 'keys' }).post, 'Please bring them to Office.');
  assert.equal(n({ item: 'keys' }).focusHe, 'אבדו מפתחות');
});

test('missing answers block posting but still preview; own item has no made-up Hebrew', () => {
  const r = buildLostFound({ item: 'other' });
  assert.equal(r.ready, false); assert.equal(r.error, 'Fill in: What, Name.');
  const o = buildLostFound({ item: 'other', other: ' blue  jacket ', person: 'A' });
  assert.deepEqual([o.body.content.notice.focus, o.body.content.notice.focusHe], ['Blue jacket found', '']);
});

test('every item survives the server and the screen', () => {
  for (const side of ['found', 'lost']) for (const i of LF_ITEMS) {
    const { body } = buildLostFound({ side, item: i.key, other: 'Sefer', person: 'Office' });
    const saved = createItem(body, { id: 'x' });
    const m = modelFor(saved, saved.look.layout);
    assert.equal(m.focus[0], body.content.notice.focus);
    const s = stripModel({ type: 'ANNOUNCEMENT', _ann: saved }, { now: new Date() });
    assert.equal(s.sub, body.content.notice.post);
    assert.deepEqual(m.kick, ['Lost & found', 'השבת אבידה']);
  }
});
