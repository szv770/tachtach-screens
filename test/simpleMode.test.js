// Owner 2026-12-20: the admin is too much for the principal / office / teachers. Simple view = presentation only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { effectiveView, defaultView, isViewMode, simpleSections, SIMPLE_MAX, SIMPLE_LABEL } from '../src/shared/simpleMode.js';
import { canOpenSection, effectiveCaps, PRESETS } from '../src/shared/permissions.js';

const ed = (preset, extra = {}) => ({ role: 'editor', preset, ...extra });

test('defaults: Full for admin and Full editor, Simple for every other preset; a stored choice wins', () => {
  assert.equal(defaultView({ role: 'admin' }), 'full');
  assert.equal(defaultView(ed(undefined)), 'full', 'an old editor with no preset is a Full editor');
  assert.equal(effectiveView(ed('full')), 'full');
  for (const p of ['messagesSchedule', 'messages', 'view']) assert.equal(effectiveView(ed(p)), 'simple', p);
  assert.equal(effectiveView(ed('messagesSchedule', { view: 'full' })), 'full');
  assert.equal(effectiveView(ed('full', { view: 'simple' })), 'simple');
  assert.equal(effectiveView({ role: 'admin', view: 'simple' }), 'simple');
  assert.equal(effectiveView(ed('messages', { view: 'bogus' })), 'simple', 'a junk stored value falls back to the default');
  assert.ok(isViewMode('simple') && isViewMode('full') && !isViewMode('Simple') && !isViewMode(null) && !isViewMode(1));
});

test('which pages Simple shows for each preset', () => {
  assert.deepEqual(simpleSections(ed('messagesSchedule')), ['announcements', 'schedule']);
  assert.deepEqual(simpleSections(ed('messages')), ['announcements']);
  assert.deepEqual(simpleSections(ed('view')), []);
  const full = simpleSections(ed('full'));
  assert.equal(full.length, SIMPLE_MAX, 'capped');
  assert.deepEqual(full.slice(0, 3), ['announcements', 'schedule', 'images']);
  assert.equal(simpleSections(null).length, 0);
  // a person who also got Menu added
  assert.deepEqual(simpleSections(ed('messages', { overrides: { grant: ['menu.edit'] } })), ['announcements', 'menu']);
  assert.deepEqual(simpleSections(ed('view', { overrides: { grant: ['averages.edit'] } })), ['averages']);
});

test('Simple never shows a page the person cannot open, for any preset and any single grant', () => {
  const people = [{ role: 'admin' }, ...Object.keys(PRESETS).filter((p) => p !== 'admin').map((p) => ed(p))];
  for (const p of people) for (const k of simpleSections(p)) assert.ok(canOpenSection(p, k), `${p.preset || 'admin'} ${k}`);
  for (const k of Object.keys(SIMPLE_LABEL)) assert.equal(typeof SIMPLE_LABEL[k], 'string');
});

test('choosing a view never changes what the person can do', () => {
  for (const preset of ['full', 'messagesSchedule', 'messages', 'view']) {
    const a = ed(preset, { view: 'simple' });
    const b = ed(preset, { view: 'full' });
    assert.deepEqual(effectiveCaps(a), effectiveCaps(b), preset);
  }
});

// ── the real store and routes ────────────────────────────────────────────────
const { startApp } = await import('./helpers/realApp.js');
const app = await startApp();
test.after(() => app.close());
const admin = await app.login('admin');

test('publicUser carries view (their choice or null) and viewMode (what the menu uses)', async () => {
  const p = await app.login('messagesSchedule');
  assert.equal(p.user.view, null);
  assert.equal(p.user.viewMode, 'simple');
  const f = await app.login('full');
  assert.equal(f.user.viewMode, 'full');
  const me = await p.get('/api/me');
  assert.equal(me.body.user.viewMode, 'simple');
});

test('self: any signed-in person may pick their own view; a junk value is 400; no escalation', async () => {
  const p = await app.login('messages');
  const set = await p.call('PATCH', '/api/account', { view: 'full' });
  assert.equal(set.status, 200, set.text);
  assert.equal(set.body.user.view, 'full');
  assert.equal(set.body.user.viewMode, 'full');
  assert.deepEqual(set.body.user.caps, p.user.caps, 'caps are exactly what they were');
  for (const bad of ['everything', 'SIMPLE', 5, {}, []]) {
    const r = await p.call('PATCH', '/api/account', { view: bad });
    assert.equal(r.status, 400, JSON.stringify(bad));
  }
  const back = await p.call('PATCH', '/api/account', { view: null });
  assert.equal(back.body.user.view, null);
  assert.equal(back.body.user.viewMode, 'simple');
  // Full view does not open routes: a Messages-only person still cannot touch the schedule or the team.
  await p.call('PATCH', '/api/account', { view: 'full' });
  assert.equal((await p.call('PUT', '/api/schedule/week', { entries: [] })).status, 403);
  assert.equal((await p.get('/api/team')).status, 403);
  assert.equal((await p.call('PATCH', '/api/team/' + p.user.id, { view: 'full' })).status, 403, 'the team route stays admin-only');
});

test('self: the change needs the CSRF token like every other write', async () => {
  const p = await app.login('messages');
  const noCsrf = await app.request({ method: 'PATCH', url: '/api/account', body: { view: 'full' }, headers: { cookie: `tachtach_session=${p.token}` } });
  assert.equal(noCsrf.status, 403);
});

test('admin: sets someone else’s view in Team; junk is 400; role and access are untouched', async () => {
  const p = await app.login('messagesSchedule');
  const r = await admin.call('PATCH', `/api/team/${p.user.id}`, { view: 'full' });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.user.viewMode, 'full');
  assert.equal(r.body.user.preset, 'messagesSchedule');
  assert.deepEqual(r.body.user.caps, p.user.caps);
  assert.equal((await admin.call('PATCH', `/api/team/${p.user.id}`, { view: 'nope' })).status, 400);
  assert.equal((await admin.call('PATCH', `/api/team/${p.user.id}`, { view: null })).body.user.viewMode, 'simple');
  const list = await admin.get('/api/team');
  assert.ok(list.body.users.every((u) => 'viewMode' in u));
});
