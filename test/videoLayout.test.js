import test from 'node:test';
import assert from 'node:assert/strict';
import * as V from '../src/shared/videoLayout.js';
import { stripModel } from '../src/shared/stripModels.js';
import { createVideoLinkStore } from '../src/server/videoLinkStore.js';
import { SECRET_FILES } from '../src/server/dataPerms.js';
import { viewerState } from '../src/server/live.js';

const at = (h, m = 0, day = 23) => new Date(2026, 11, day, h, m); // Wed 23 Dec 2026

test('options: off by default, junk falls back', () => {
  assert.deepEqual(V.videoLayoutOptions({}), { ...V.VL_DEFAULTS, places: {} });
  const o = V.videoLayoutOptions({ videoLayout: { on: 1, rail: 'x', momentEvery: 0, from: '25:00', places: { MENU: 'big', IMAGE_SLIDE: 'strip', NOPE: 'strip' } } });
  assert.equal(o.on, false); assert.equal(o.rail, 'quietday'); assert.equal(o.momentEvery, 5); assert.equal(o.from, '');
  assert.deepEqual(o.places, { MENU: 'big' });
});

test('links: kinds, embed code, refusals', () => {
  const id = 'dQw4w9WgXcQ';
  for (const u of [`https://www.youtube.com/watch?v=${id}`, `https://youtu.be/${id}?t=3`, `https://youtube.com/live/${id}`, `<iframe width="5" src="https://www.youtube.com/embed/${id}?a=1&amp;b=2"></iframe>`]) {
    const l = V.parseVideoLink(u); assert.equal(l.kind, 'youtube', u); assert.equal(l.id, id);
    assert.ok(V.playerSrc(l, 'http://localhost:3000').startsWith(`https://www.youtube-nocookie.com/embed/${id}?`));
  }
  assert.equal(V.parseVideoLink('https://cdn.example.org/a/b.mp4?x=1').kind, 'file');
  assert.equal(V.parseVideoLink('https://player.example.org/live?key=abc').kind, 'page');
  assert.equal(V.parseVideoLink('https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ').kind, 'page', 'judged by the real host');
  for (const bad of ['', 'hello', 'http://example.org/a', 'javascript:alert(1)', 'https://u:p@example.org/', 'https://www.youtube.com/', `https://e.org/${'a'.repeat(2100)}`]) assert.equal(V.parseVideoLink(bad).ok, false, bad);
});

test('hours, including past midnight', () => {
  const o = (from, until) => ({ from, until });
  assert.ok(V.inVideoHours(o('', ''), 3));
  assert.ok(V.inVideoHours(o('07:00', '23:00'), 420)); assert.ok(!V.inVideoHours(o('07:00', '23:00'), 1380));
  assert.ok(V.inVideoHours(o('20:00', '02:00'), 60)); assert.ok(!V.inVideoHours(o('20:00', '02:00'), 600));
});

test('no video on Shabbos, and a wider window when the zmanim are missing or old', () => {
  const z = { candleLighting: '5:15 PM', restEnds: '6:12 PM', tzeit7083deg: '6:05 PM' };
  assert.ok(!V.videoRestNow(at(17, 0, 25), z, true)); assert.ok(V.videoRestNow(at(17, 20, 25), z, true));
  assert.ok(V.videoRestNow(at(12, 0, 26), z, true)); assert.ok(!V.videoRestNow(at(20, 0, 26), z, true));
  assert.ok(V.videoRestNow(at(16, 0, 25), null, false)); assert.ok(V.videoRestNow(at(21, 0, 26), z, false)); assert.ok(!V.videoRestNow(at(12), null, false));
});

test('player: a strange site is taken off the page to be silent, the others are muted or paused', () => {
  const m = V.playerMode;
  assert.equal(m({ kind: 'page' }), 'play'); assert.equal(m({ kind: 'page', covered: 'short' }), 'stop');
  assert.equal(m({ kind: 'page', covered: 'short', keepSound: true }), 'play'); assert.equal(m({ kind: 'page', covered: 'long', keepSound: true }), 'stop');
  assert.equal(m({ kind: 'youtube', covered: 'short' }), 'mute'); assert.equal(m({ kind: 'youtube', covered: 'long' }), 'pause'); assert.equal(m({ kind: 'youtube', sound: false }), 'mute');
});

test('frames: one box changes per step, ids unique, sides keep, every box seen', () => {
  for (let n = 0; n <= 9; n++) for (let w = 0; w <= 4; w++) {
    const items = [...Array.from({ length: n }, (_, i) => ({ id: `s${i}` })), ...Array.from({ length: w }, (_, i) => ({ id: `w${i}`, wide: true }))];
    const f = V.buildFrames(items);
    assert.equal(new Set(f.map((x) => x.id)).size, f.length, `${n}/${w} unique`);
    assert.deepEqual([...new Set(f.flatMap((x) => x.cells))].sort(), items.map((x) => x.id).sort());
    f.forEach((x, i) => {
      const y = f[(i + 1) % f.length];
      if (x.cells.length === 2 && y.cells.length === 2) x.cells.forEach((c, k) => { if (y.cells.includes(c)) assert.equal(y.cells.indexOf(c), k, `${n}/${w} side`); });
      if (!w && n > 2) assert.equal(x.cells.filter((c) => y.cells.includes(c)).length, 1, `${n} one stays`);
    });
  }
});

test('plan + order: strip, a big moment when due, then on where the strip was', () => {
  const opts = V.videoLayoutOptions({ videoLayout: { places: { MENU: 'off' } } });
  const slides = [{ id: 'a', type: 'ZMANIM' }, { id: 'b', type: 'WEATHER' }, { id: 'm', type: 'MENU' }, { id: 'p', type: 'IMAGE_SLIDE', duration: 30 }, { id: 'l', type: 'DAILY_LETTER', duration: 0 }, { id: 'o', type: 'OCCASION' }, { id: 'o~2', type: 'OCCASION' }];
  const plan = V.buildPlan(slides, opts, (s) => ({ kind: 'say', text: s.id }));
  assert.equal(plan.strip, 6); assert.equal(plan.big, 2);
  assert.ok(plan.list.every((x) => x.id.length <= 64));
  assert.deepEqual(plan.list.slice(6).map((x) => [x.vlBig, x.duration]), [['short', 10], ['long', 0]]);
  const mem = {}; const min = 60000; let i = 0; const seen = [];
  for (let k = 0; k < 14; k++) { i = V.nextIndex(plan, i, mem, k * min, 5 * min); seen.push(i); }
  assert.deepEqual(seen.filter((x) => x >= 6), [6, 7]);
  const p = seen.indexOf(6); assert.equal(seen[p + 1], (seen[p - 1] + 1) % 6);
  const empty = V.buildPlan([], opts, () => null);
  assert.equal(empty.strip, 1); assert.equal(V.nextIndex(empty, 0, {}, 0, 1), 0);
});

test('places: a letter or full-screen message is big, a normal one is a box, a hot day adds a big turn', () => {
  const o = V.videoLayoutOptions({});
  assert.equal(V.placeOf({ type: 'ANNOUNCEMENT', _ann: { look: { layout: 'letter' } } }, o), 'big');
  assert.equal(V.placeOf({ type: 'ANNOUNCEMENT', _ann: { look: {} } }, o), 'strip');
  assert.equal(V.placeOf({ type: 'OCCASION' }, o), 'strip'); assert.equal(V.placeOf({ type: 'OCCASION' }, o, true), 'both');
});

test('day line: now with time left, next in time order with zmanim', () => {
  const r = V.dayLine({ entries: [{ name: 'Seder', start: 600, end: 720 }, { name: 'Lunch', start: 780, end: null }], zmanim: [{ en: 'Chatzos', v: 740 }, { en: 'Late', v: 30 }], nowMins: 660 });
  assert.equal(r.now.left, 60); assert.equal(r.now.fraction, 0.5); assert.deepEqual(r.next.map((x) => x.name), ['Chatzos', 'Lunch']);
  assert.equal(V.dayLine({ entries: [{ name: 'Night', start: 1400, end: 60 }], nowMins: 1430 }).now.left, 70);
  assert.deepEqual(V.dayLine({ nowMins: 5 }), { now: null, next: [] });
});

const ctx = (x = {}) => ({ now: at(12), nowMins: 720, dateISO: '2026-12-23', tz: 'America/New_York', cache: {}, settings: {}, entries: [], ...x });
test('boxes: nothing to show = no box, for every kind, and broken data never throws', () => {
  for (const type of ['LIMUDIM', 'ZMANIM', 'CHAZAN', 'BIRTHDAYS', 'OCCASION', 'WEATHER', 'DAILY_WORD', 'MENU', 'SHIURIM', 'SPEAKER', 'RSS_SLIDE', 'HAYOM_YOM', 'DAILY_STORY', 'DAILY_QUOTE', 'PARSHA_TIDBITS', 'PIRKEI_AVOS', 'AVERAGES', 'MIVTZAH_LEADERBOARD', 'SCHEDULE', 'GOOGLE_PHOTOS_SLIDE', 'ANNOUNCEMENT', 'VL_NOTE', 'WHAT']) {
    assert.equal(stripModel({ id: 'x', type }, ctx()), null, type);
    assert.equal(stripModel({ id: 'x', type }, ctx({ cache: { weather: { hours: 4 }, hayomYom: 7, limudim: [] }, roster: { people: 'no' }, averages: { students: 3 }, shiurim: 1 })), null, type);
  }
});
test('boxes: content', () => {
  const w = stripModel({ type: 'WEATHER' }, ctx({ cache: { weather: { hours: Array.from({ length: 10 }, (_, i) => ({ time: `2026-12-23T${12 + i}:00`, temp: 70 + i, code: 1, isDay: true })) } } }));
  assert.deepEqual(w.hours.map((h) => h.at), ['12 PM', '2 PM', '4 PM', '6 PM']);
  const m = stripModel({ type: 'ANNOUNCEMENT', _ann: { content: { headlineEn: 'Bus at 9', bodyEn: 'Front door' }, look: {} } }, ctx());
  assert.equal(m.text, 'Bus at 9'); assert.equal(m.sub, 'Front door');
  const r = stripModel({ type: 'RSS_SLIDE', rssFeedId: 'f' }, ctx({ feeds: { f: [{ title: '<b>Hi</b> there' }] }, rssFeeds: [{ id: 'f', name: 'News' }] }));
  assert.equal(r.rows[0].text, 'Hi there');
  assert.equal(stripModel({ type: 'MIVTZAH_LEADERBOARD' }, ctx({ cache: { mivtzah: { leaderboard: [{ full_name: 'Test One', total_points: 1200 }] } } })).rows[0].value, '1,200');
});

test('the link store: secret file, answers never hold the address, a removed link leaves nothing behind', async () => {
  assert.ok(SECRET_FILES.includes('video-link.json'));
  const writes = []; const events = []; let doc = null;
  const s = createVideoLinkStore({ read: async () => doc, write: async (d) => { writes.push(d); doc = d; }, emit: (t, d) => events.push([t, d]) });
  assert.equal((await s.save('nope')).ok, false); assert.equal(writes.length, 0);
  await s.save('https://player.example.org/live?key=SECRET');
  assert.deepEqual(await s.status(), { set: true, kind: 'page', host: 'player.example.org' });
  await s.clear(); s.reload();
  assert.equal(writes.length, 3, 'cleared twice so the .bak copy holds no address'); assert.ok(!JSON.stringify(events).includes('SECRET'));
  assert.deepEqual(await s.status(), { set: false, kind: null, host: null });
});
test('live viewers are not told about the video link', () => {
  assert.equal('videoLink' in viewerState({ settings: {}, videoLink: { set: true, kind: 'page' } }), false);
});

const view2 = (v) => v.post('/api/video-link/setup', { on: true });
test('real app: only the TV reads the address; admins write it, others and AI paths cannot', async (t) => {
  const h = await import('./helpers/realApp.js');
  const app = await h.startApp();
  t.after(() => app.close());
  const { token } = await app.login('admin');
  const viewer = await app.login('view');
  const P = await import('../src/shared/permissions.js');
  assert.equal(P.LOOK_SETTING_KEYS.includes('videoLayout'), true);
  const url = 'https://player.example.org/live?key=SECRETKEY';
  const put = await app.request({ method: 'PUT', url: '/api/video-link', body: { url }, token });
  assert.equal(put.status, 200); assert.ok(!JSON.stringify(put.body ?? put.text).includes('SECRETKEY'));
  const st = await app.request({ url: '/api/state', token });
  assert.ok(!JSON.stringify(st.body ?? st.text).includes('SECRETKEY')); 
  assert.equal((await app.request({ url: '/api/screen/video-link', token })).status, 404);
  assert.ok(JSON.stringify((await app.request({ url: '/api/screen/video-link', local: true }))).includes('SECRETKEY'));
  assert.equal((await app.request({ method: 'PUT', url: '/api/video-link', body: { url: 'http://x' }, token })).status, 400);
  assert.equal((await app.request({ method: 'POST', url: '/api/video-link/setup', body: { on: true }, token })).status, 200); assert.equal((await view2(viewer)).status, 403);
  assert.ok([403, 404].includes((await viewer.put('/api/video-link', { url })).status)); assert.equal((await viewer.get('/api/video-link')).status, 403);
  const hist = await app.request({ url: '/api/history', token }); assert.ok(!hist.text.includes('SECRETKEY'));
});
