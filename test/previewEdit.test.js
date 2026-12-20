import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planCommit, cleanValue, isEditable, isMultiline, nestPatch, getPath, EDIT_CAP, maxLengthFor } from '../src/shared/previewEdit.js';
import { can, effectiveCaps } from '../src/shared/permissions.js';

test('cleanValue: plain text only, one-line fields lose line breaks, bodies keep them', () => {
  assert.equal(cleanValue('  Hello\r\nworld \u202e ', 'content.headlineEn'), 'Hello world');
  assert.equal(cleanValue('a\r\n\r\n\r\n\r\nb  \nc', 'content.letter.body'), 'a\n\nb\nc');
  assert.equal(cleanValue(null, 'content.headlineEn'), '');
  assert.ok(isMultiline('content.letter.body') && isMultiline('content.letter.to') && !isMultiline('content.letter.salutation'));
});

test('nestPatch / getPath round-trip', () => {
  assert.deepEqual(nestPatch('content.event.title', 'X'), { content: { event: { title: 'X' } } });
  assert.equal(getPath({ content: { letter: { body: 'b' } } }, 'content.letter.body'), 'b');
  assert.equal(getPath({}, 'content.letter.body'), undefined);
});

test('announcement edit -> one PUT with a nested patch', () => {
  const p = planCommit({ kind: 'announcement', id: 'ab/c', field: 'content.event.title', value: ' New title ' });
  assert.equal(p.ok, true);
  assert.deepEqual(p.request, { method: 'PUT', path: '/api/announcements/ab%2Fc', body: { content: { event: { title: 'New title' } } } });
});

test('daily letter edit reads the list first, then replaces ONLY that field of that letter', () => {
  const c = { kind: 'dailyLetter', id: 'L2', field: 'content.letter.body', value: 'new\nbody' };
  assert.equal(planCommit(c).needs, 'daily-letters');
  const data = { order: 'shuffle', stories: [{ id: 'L1', letter: { body: 'one', salutation: 'Dear' } }, { id: 'L2', title: 't', letter: { body: 'two', salutation: 'Hi' } }] };
  const p = planCommit(c, data);
  assert.equal(p.ok, true);
  assert.equal(p.request.path, '/api/daily-letters');
  assert.deepEqual(p.request.body.stories[1], { id: 'L2', title: 't', letter: { body: 'new\nbody', salutation: 'Hi' } });
  assert.deepEqual(p.request.body.stories[0], data.stories[0]);
  assert.equal(p.request.body.order, 'shuffle');
  assert.equal(planCommit({ ...c, id: 'nope' }, data).ok, false);
});

test('anything not on the allow-list is refused before it reaches the server', () => {
  for (const field of ['content.letter.__proto__', 'look.layout', 'when.expiresAt', 'content', 'status', 'content.event.time', '../x']) {
    assert.equal(planCommit({ kind: 'announcement', id: 'a', field, value: 'x' }).ok, false, field);
  }
  assert.equal(planCommit({ kind: 'bogus', id: 'a', field: 'x', value: 'x' }).ok, false);
  assert.equal(planCommit({ kind: 'announcement', id: '', field: 'content.headlineEn', value: 'x' }).ok, false);
  assert.equal(planCommit({ kind: 'announcement', id: 'a', field: 'content.headlineEn', value: 'x'.repeat(401) }).ok, false);
  assert.equal(isEditable('dailyLetter', 'content.headlineEn'), false); // a letter entry has no headline
  assert.ok(maxLengthFor('content.letter.body') >= 30000);
});

test('each kind needs the same capability the route checks', () => {
  assert.equal(EDIT_CAP.dailyLetter, 'dailyWord.edit');
  assert.equal(EDIT_CAP.announcement, 'announcements.edit');
  assert.equal(can(effectiveCaps({ role: 'admin' }), 'announcements.edit'), true);
});

test('Countdown / Spotlight text edit -> PUT the one occasion field; only the four explanation fields are editable', () => {
  const p = planCommit({ kind: 'occasion', id: 's-yud-shvat', field: 'explainShortEn', value: ' A line\nbroken ' });
  assert.deepEqual(p.request, { method: 'PUT', path: '/api/occasions/s-yud-shvat', body: { occasion: { explainShortEn: 'A line broken' } } });
  const story = planCommit({ kind: 'occasion', id: 'x', field: 'explainEn', value: 'a\n\nb' });
  assert.equal(story.request.body.occasion.explainEn, 'a\n\nb');
  assert.equal(planCommit({ kind: 'occasion', id: 'x', field: 'explainShortEn', value: 'x'.repeat(161) }).ok, false);
  for (const field of ['nameEn', 'on', 'rule', 'source']) assert.equal(planCommit({ kind: 'occasion', id: 'x', field, value: 'x' }).ok, false, field);
  assert.equal(EDIT_CAP.occasion, 'occasions.edit');
});
