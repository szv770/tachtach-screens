// Owner 2026-11-29: "the AI connector should be open for all users, and I must be able to lock it easily (it MUST come up in
// search)". Plus the new "Messages and schedule" preset for a principal / office.
import test from 'node:test';
import assert from 'node:assert/strict';
import { search, QUICK_ACTIONS } from '../src/admin/search/searchIndex.js';
import { PRESETS, ASSIGNABLE_PRESETS, effectiveCaps, canOpenSection, canDo, aiUserFrom } from '../src/shared/permissions.js';

const ids = (groups) => groups.flatMap((g) => g.items.map((i) => i.id));
const on = { settings: { aiAccess: { enabled: true } } };
const off = { settings: { aiAccess: { enabled: false } } };

test('typing ai / lock / mcp / muse / claude brings up "Lock AI" for an admin while AI is on, and "Unlock" while it is off', () => {
  for (const q of ['ai', 'lock', 'lock ai', 'mcp', 'muse', 'claude', 'turn off ai', 'disable']) {
    const r = ids(search(q, { state: on, role: 'admin' }));
    assert.ok(r.includes('qa-ai-lock'), `${q}: ${r.join(',')}`);
    assert.ok(!r.includes('qa-ai-unlock'), q);
  }
  const top = search('lock', { state: on, role: 'admin' }).find((g) => g.key === 'actions').items[0];
  assert.equal(top.id, 'qa-ai-lock', '"lock" puts it first');
  assert.ok(ids(search('ai', { state: off, role: 'admin' })).includes('qa-ai-unlock'));
  assert.ok(ids(search('cut off ai', { state: on, role: 'admin' })).includes('qa-ai-cutoff'));
  assert.deepEqual(QUICK_ACTIONS.find((q) => q.id === 'qa-ai-lock').action, { type: 'ai-lock', on: false });
});

test('only an admin sees the lock: an editor searching "lock ai" gets nothing that switches AI for the school', () => {
  for (const role of [{ role: 'editor', preset: 'full' }, { role: 'editor', preset: 'messagesSchedule' }, { role: 'editor', preset: 'view' }]) {
    const r = ids(search('lock ai', { state: on, role }));
    assert.ok(!r.some((id) => id.startsWith('qa-ai-')), JSON.stringify(role));
  }
});

test('every preset may connect its own AI, and a View-only AI still cannot change anything', () => {
  for (const p of ASSIGNABLE_PRESETS) assert.ok(PRESETS[p].caps.includes('ai.connect'), p);
  const view = { id: 'v', role: 'editor', preset: 'view' };
  assert.ok(canOpenSection(view, 'ai'), 'View only can open Connect an AI');
  const ai = aiUserFrom(view, { id: 'k1', mode: 'change' }, { allowAverages: false });
  assert.equal(canDo(ai, 'POST', '/api/announcements'), false);
  assert.equal(canDo(ai, 'PUT', '/api/schedule/weekly'), false);
  // an admin can still take AI away from one person
  assert.ok(!effectiveCaps({ role: 'editor', preset: 'view', overrides: { deny: ['ai.connect'] } }).includes('ai.connect'));
});

test('"Messages and schedule" (principal / office): messages, the schedule and the screen; not slides, media, people or the look', () => {
  const p = { role: 'editor', preset: 'messagesSchedule' };
  assert.ok(ASSIGNABLE_PRESETS.includes('messagesSchedule'));
  for (const s of ['home', 'announcements', 'schedule', 'custom-days', 'ai', 'history', 'health']) assert.ok(canOpenSection(p, s), s);
  for (const s of ['slides', 'images', 'roster', 'chazan', 'team', 'themes', 'daily-letter']) assert.equal(canOpenSection(p, s), false, s);
  assert.ok(canDo(p, 'POST', '/api/announcements', { display: 'banner' }));
  assert.equal(canDo(p, 'POST', '/api/announcements', { display: 'takeover' }), false, 'full-screen takeovers stay with people given that');
  assert.ok(canDo(p, 'PUT', '/api/schedule/dates/2026-12-01'));
  assert.ok(canDo(p, 'POST', '/api/screen/pause'));
  assert.equal(canDo(p, 'PUT', '/api/slides'), false);
  assert.equal(canDo(p, 'GET', '/api/roster'), false, 'no student names');
});
