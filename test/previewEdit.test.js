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

test('schedule edit is JUST THAT DAY: the date gets its own entries, the weekly timetable is never written', () => {
  const schedule = { categories: [], entries: [
    { id: 'a', name: 'Shacharis', time: '08:50', days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], enabled: true },
    { id: 'b', name: 'Lunch', time: '12:30', days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], enabled: true },
  ] };
  const c = { kind: 'schedule', id: 'b', field: 'name', value: 'Early lunch', date: '2026-12-21' };
  assert.equal(planCommit(c).needs, 'schedule');
  const p = planCommit(c, { schedule, dates: {} });
  assert.equal(p.ok, true);
  assert.equal(p.request.method, 'PUT');
  assert.equal(p.request.path, '/api/schedule/dates/2026-12-21'); // never /api/schedule/weekly
  assert.deepEqual(p.request.body.entries.map((e) => [e.id, e.name, 'days' in e]), [['a', 'Shacharis', false], ['b', 'Early lunch', false]]);
  // a date that already has its own schedule is edited in place, keeping its label and its cancelled blocks
  const dates = { '2026-12-21': { label: 'Siyum day', entries: [{ id: 'x', name: 'A', time: '09:00', enabled: false }, { id: 'y', name: 'B', time: '10:00', enabled: true }] } };
  const q = planCommit({ ...c, id: 'y', field: 'time', value: '10:15 AM' }, { schedule, dates });
  assert.equal(q.request.body.label, 'Siyum day');
  assert.deepEqual(q.request.body.entries.map((e) => [e.id, e.time, e.enabled]), [['x', '09:00', false], ['y', '10:15 AM', true]]);
  // refusals
  assert.equal(planCommit({ ...c, date: 'tomorrow' }).ok, false);
  assert.equal(planCommit({ ...c, field: 'time', value: 'soon' }).ok, false);
  assert.equal(planCommit({ ...c, field: 'time', value: '' }).ok, false);
  assert.equal(planCommit({ ...c, field: 'category', value: 'x' }).ok, false);
  assert.equal(planCommit({ ...c, id: 'nope' }, { schedule, dates: {} }).ok, false);
  assert.equal(EDIT_CAP.schedule, 'schedule.edit');
});

test('edit tags exist ONLY in the admin preview frame: the TV and the public /live view get none', async () => {
  const load = async (search, pathname, tag) => {
    globalThis.window = { location: { search, pathname } };
    const t = await import(`../src/screen/previewEdit/tags.js?${tag}`);
    return t;
  };
  try {
    const item = { _edit: { kind: 'announcement', id: 'a' }, content: { headlineEn: 'x' } };
    const tv = await load('', '/screen', 'tv');
    assert.equal(tv.EDIT_ENABLED, false);
    assert.deepEqual(tv.editRoot(item), {}); assert.deepEqual(tv.editField(item, 'content.headlineEn'), {});
    assert.equal(tv.editFieldHtml(item, 'content.headlineEn'), ''); assert.equal(tv.withEdit(item, 'announcement', 'a'), item);
    const live = await load('?preview=true', '/live/abc', 'live');
    assert.equal(live.EDIT_ENABLED, false);
    assert.deepEqual(live.editRootOf('occasion', 'x'), {}); assert.deepEqual(live.editFieldOf('explainEn', 'v'), {});
    const adminFrame = await load('?preview=true', '/screen', 'frame');
    assert.equal(adminFrame.EDIT_ENABLED, true);
    assert.equal(adminFrame.editField(item, 'content.headlineEn')['data-edit-value'], 'x');
    assert.match(adminFrame.editFieldHtml({ _edit: { kind: 'a', id: 'a' }, content: { headlineEn: '<b>"x"' } }, 'content.headlineEn'), /data-edit-value="&lt;b&gt;&quot;x&quot;"/);
  } finally { delete globalThis.window; }
});
