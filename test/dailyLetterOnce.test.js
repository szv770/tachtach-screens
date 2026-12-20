// Daily Letter: a dated letter shows only on its day; an undated one shows once, never again; a day with no
// letter = null (the slide leaves the rotation). Owner 2026-12-20: an old letter stayed on the screen for days.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pickDailyLetter, recordShownLetter, upcomingLetters, lettersForKiosk, LETTER_ADAPTER } from '../src/shared/dailyStories.js';

const L = (id, extra = {}) => ({ id, kind: 'letter', title: id, text: `Letter ${id}`, enabled: true, ...extra });

test('one undated letter: shows on the first day, never again', () => {
  let file = { order: 'sequential', stories: [L('a')], history: {} };
  assert.equal(pickDailyLetter(file, '2026-12-20').id, 'a');
  file = recordShownLetter(file, '2026-12-20').file;
  assert.equal(pickDailyLetter(file, '2026-12-20').id, 'a', 'same day keeps it');
  assert.equal(pickDailyLetter(file, '2026-12-21'), null, 'next day: nothing');
  assert.equal(recordShownLetter(file, '2026-12-21').changed, false);
});

test('a dated letter shows only on its date, and not again after its pin is cleared', () => {
  let file = { order: 'sequential', stories: [L('d', { showOn: '2026-12-22' })], history: {} };
  assert.equal(pickDailyLetter(file, '2026-12-21'), null);
  assert.equal(pickDailyLetter(file, '2026-12-22').id, 'd');
  file = recordShownLetter(file, '2026-12-22').file;
  assert.equal(file.stories[0].showOn, undefined, 'pin cleared on its day');
  assert.equal(pickDailyLetter(file, '2026-12-23'), null);
});

test('several undated letters: each once, in list order; upcoming shows them on consecutive days then nothing', () => {
  const file = { order: 'sequential', stories: [L('a'), L('b'), L('c', { showOn: '2026-12-21' })], history: {} };
  const up = upcomingLetters(file, '2026-12-20', 5).map((u) => u.story?.id || null);
  assert.deepEqual(up, ['a', 'c', 'b', null, null]);
});

test('the kiosk, with only 3 days of history, still knows a letter shown long ago', () => {
  const file = { order: 'sequential', stories: [L('a'), L('b')], history: { '2026-11-01': { id: 'a' }, '2026-12-18': { id: 'x' }, '2026-12-19': { id: 'y' }, '2026-12-20': { id: 'z' } } };
  const k = lettersForKiosk(file);
  assert.equal(Object.keys(k.history).length, 3);
  assert.equal(k.shown.a, '2026-11-01');
  assert.equal(pickDailyLetter(k, '2026-12-21').id, 'b');
});

test('the admin "today" tools use the letter rule too', () => {
  const file = { order: 'sequential', stories: [L('a')], history: { '2026-12-01': { id: 'a' } } };
  assert.equal(LETTER_ADAPTER.pickFromRotation(file, '2026-12-20'), null);
});
