/** The planner alone: pretend days in three cities, with Shabbos and both clock changes. No engine, no internet. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { planJobs } from '../app/plan.mjs';
import { makeSchoolDate } from '../src/schoolTime.mjs';
import { kiddushLevanaState } from '../../../src/shared/kiddushLevana.js';

const MIN = 60_000; const HOUR = 60 * MIN; const SPREAD = 17_000;
const CITIES = {
  'America/New_York': { lat: 40.67, lon: -73.94, forward: '2027-03-14', back: '2026-11-01' },
  'Asia/Jerusalem': { lat: 31.78, lon: 35.22, forward: '2027-03-26', back: '2026-10-25' },
  'Australia/Sydney': { lat: -33.87, lon: 151.21, forward: '2026-10-04', back: '2027-04-04' },
};
const madeUp = (zone) => ({
  settings: { location: { zip: '00000', locationId: '1', timezone: zone }, scheduler: { trackBTime: '04:20' } },
  cache: { weather: { location: { zip: '00000', lat: CITIES[zone]?.lat, lon: CITIES[zone]?.lon } } },
  feeds: [{ id: 'a', url: 'https://feeds.test/a', refreshInterval: 'hourly' }, { id: 'b', url: 'https://feeds.test/b' }],
  averages: { sheet: { url: 'https://docs.google.com/spreadsheets/d/made-up', auto: true } },
});
const wall = (zone) => { const f = new Intl.DateTimeFormat('en-CA', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }); return (ms) => f.format(ms).replace(', ', ' '); };

/** Rings the alarm the way src/school.mjs does. `works(id, now)` decides whether a job succeeds. Returns every wake and every run. */
function live({ zone, from, to, docs = madeUp(zone), marks = {}, works = () => true}) {
  const D = makeSchoolDate(zone); const wakes = []; const runs = [];
  let now = from;
  while (now < to) {
    wakes.push(now);
    const { due } = planJobs({ docs, marks, now, D, spread: SPREAD });
    for (const { id, key, fails } of due) {
      marks[id] = { ...marks[id], tried: now, triedKey: key, fails: fails + 1 };
      const ok = works(id, now); runs.push({ id, now, ok });
      if (ok) marks[id] = { ok: now, key };
    }
    const { next } = planJobs({ docs, marks, now: now + 5000, D, spread: SPREAD }); // the work takes a few seconds
    assert.ok(Number.isFinite(next), 'there is always a next alarm');
    now = Math.max(now + 5000 + MIN, next);
  }
  return { wakes, runs, marks };
}

for (const [zone, { forward, back }] of Object.entries(CITIES)) {
  for (const [name, change] of [['forward', forward], ['back', back]]) {
    test(`nine days in ${zone}, clocks going ${name}`, (t) => {
      const at = wall(zone); const D = makeSchoolDate(zone);
      const [y, m, d] = change.split('-').map(Number);
      const from = new D(y, m - 1, d - 5, 12, 10).getTime(); const to = new D(y, m - 1, d + 4, 12, 10).getTime();
      assert.equal(Math.abs((to - from) / HOUR - 9 * 24), 1, 'the clock really changes in these nine days');
      const { wakes, runs } = live({ zone, from, to });
      const days = [...new Set(runs.map((r) => at(r.now).slice(0, 10)))];
      assert.equal(days.length, 10);
      assert.ok(days.some((x) => new Date(`${x}T12:00:00Z`).getUTCDay() === 6), 'with a Shabbos');
      const of = (id, day) => runs.filter((r) => r.id === id && at(r.now).startsWith(day)).map((r) => at(r.now).slice(11));
      for (const day of days.slice(1, -1)) {
        assert.deepEqual(of('newDay', day), ['00:01'], `${day}: the new day starts once, right after midnight`);
        assert.deepEqual(of('dayData', day), ['00:01', '03:00', '04:20', '06:00', '09:00', '12:00', '15:00', '18:00', '21:00'], day);
        assert.deepEqual(of('zmanim', day), of('dayData', day), day);
        assert.deepEqual(of('cleanup', day), ['03:00'], day);
        assert.deepEqual(of('feed:b', day), ['06:00'], day);
        assert.equal(of('weather', day).length, day === forward && change === forward ? 40 : 41, `${day}: an hour that does not exist is skipped, one that comes twice counts once`);
        assert.ok([22, 23, 24].includes(of('feed:a', day).length), day);
      }
      const perDay = wakes.length / 9; t.diagnostic(`${perDay.toFixed(1)} wakes a day`);
      assert.ok(perDay <= 43, `${perDay.toFixed(1)} wakes a day`);
      for (const w of wakes) assert.ok(wakes.filter((x) => x >= w && x < w + HOUR).length <= 3, 'never more than three in an hour');
    });
  }
}

test('Kiddush Levana: the first and the last night are written down at the moment they open, once each', () => {
  const zone = 'America/New_York'; const docs = madeUp(zone);
  const from = Date.UTC(2027, 0, 5); const to = from + 30 * 24 * HOUR;
  const { runs } = live({ zone, from, to, docs });
  const mine = runs.filter((r) => r.id === 'kiddushLevana');
  const st = kiddushLevanaState(new Date(from), { lat: 40.67, lon: -73.94, timezone: zone, zmanim: null }, undefined);
  for (const night of [st.firstEvening, st.lastNight]) assert.equal(mine.filter((r) => r.now >= night.start && r.now < night.start + 2 * MIN).length, 1);
  assert.ok(mine.length <= 4);
});

test('asleep for five days: everything once, not five times', () => {
  const zone = 'America/New_York'; const D = makeSchoolDate(zone); const docs = madeUp(zone);
  const { marks } = live({ zone, from: Date.UTC(2027, 0, 4, 15), to: Date.UTC(2027, 0, 4, 20), docs });
  const later = Date.UTC(2027, 0, 9, 17);
  const first = planJobs({ docs, marks, now: later, D });
  assert.ok(['newDay', 'dayData', 'weather', 'feed:a', 'cleanup'].every((id) => first.due.filter((j) => j.id === id).length === 1));
  assert.ok(first.next <= later);
  for (const { id, key } of first.due) marks[id] = { ok: later, key };
  const again = planJobs({ docs, marks, now: later + MIN, D });
  assert.deepEqual(again.due, []); assert.ok(again.next > later + MIN);
});

test('a failing job waits longer each time up to its cap, joins the ordinary alarms, and never holds up the others', (t) => {
  const zone = 'America/New_York'; const from = Date.UTC(2027, 0, 4, 14, 0, 30); const broken = new Set(['weather', 'feed:b']);
  const { wakes, runs } = live({ zone, from, to: from + 24 * HOUR, works: (id) => !broken.has(id) });
  const gaps = (id) => { const t = runs.filter((r) => r.id === id).map((r) => r.now); return t.slice(1).map((x, i) => Math.round((x - t[i]) / MIN)); };
  assert.deepEqual(gaps('weather').slice(0, 3), [5, 10, 20]);
  assert.ok(gaps('weather').slice(3).every((g) => g >= 40 && g <= 91), `${gaps('weather')}`); assert.ok(gaps('weather').length >= 18, 'and it is never given up');
  assert.ok(gaps('feed:b').at(-1) >= 360 && gaps('feed:b').length <= 9, `${gaps('feed:b')}`);
  assert.ok(runs.filter((r) => r.id === 'averagesSheet').length >= 41, 'the others go on');
  assert.ok(wakes.length <= 50, `${wakes.length} wakes on a day with two dead sites`);
  const all = live({ zone, from, to: from + 24 * HOUR, works: () => false });
  t.diagnostic(`${wakes.length} wakes with two dead sites, ${all.wakes.length} without any internet`);
  assert.ok(all.wakes.length <= 50, `${all.wakes.length} wakes on a day without any internet`);
});

test('a change of place, address or switch counts at once, also while the old one was failing', () => {
  const zone = 'America/New_York'; const D = makeSchoolDate(zone); const now = Date.UTC(2027, 0, 4, 15, 10); const docs = madeUp(zone); const marks = {};
  for (const { id, key } of planJobs({ docs, marks, now, D }).due) marks[id] = { ok: now, key };
  const due = (change, m = marks) => { const next = structuredClone(docs); change(next); return planJobs({ docs: next, marks: m, now: now + MIN, D }).due.map((j) => j.id); };
  assert.deepEqual(due(() => {}), []);
  assert.deepEqual(due((d) => { d.settings.location.zip = '11111'; }), ['dayData', 'zmanim', 'weather']);
  assert.deepEqual(due((d) => { d.settings.weather = { units: 'C' }; }), ['weather']);
  assert.deepEqual(due((d) => { d.settings.dataSource = 'local'; }), ['dayData', 'zmanim']);
  assert.deepEqual(due((d) => { d.feeds[1].url = 'https://feeds.test/other'; }), ['feed:b']);
  assert.deepEqual(due((d) => { d.feeds.push({ id: 'new', url: 'https://feeds.test/new' }); }), ['feed:new']);
  assert.deepEqual(due((d) => { d.settings.siteName = 'Other'; d.settings.rail = {}; }), [], 'a setting that has nothing to do with it moves nothing');
  const failing = { ...marks, 'feed:b': { tried: now, fails: 9, triedKey: docs.feeds[1].url } };
  assert.deepEqual(due(() => {}, failing), []);
  assert.deepEqual(due((d) => { d.feeds[1].url = 'https://feeds.test/repaired'; }, failing), ['feed:b']);
});

test('switched-off parts, empty and damaged documents', () => {
  const now = Date.UTC(2027, 0, 4, 15); const ids = (docs) => Object.keys(planJobs({ docs, now }).keys);
  assert.deepEqual(ids({}), ['newDay', 'dayData', 'kiddushLevana', 'cleanup'], 'a school without a place asks for no weather and no zmanim');
  assert.deepEqual(ids({ settings: null, cache: null, feeds: 'x', averages: 7 }), ['newDay', 'dayData', 'kiddushLevana', 'cleanup']);
  const off = { settings: { location: { zip: '1' }, weather: { enabled: false }, kiddushLevana: { enabled: false }, scheduler: { trackBTime: '99:99' } }, feeds: [null, {}, { id: 'x' }], averages: { sheet: { url: 'https://x', auto: false } } };
  assert.deepEqual(ids(off), ['newDay', 'dayData', 'zmanim', 'cleanup']);
  assert.ok(Number.isFinite(planJobs({ docs: {}, now }).next));
});

test('a feed that was just fetched by the page is not fetched again', () => {
  const now = Date.UTC(2027, 0, 4, 15, 10); const docs = { settings: { location: { timezone: 'UTC' } }, feeds: [{ id: 'a', url: 'https://feeds.test/a', refreshInterval: 'hourly', lastFetched: new Date(now - 5000).toISOString() }] };
  assert.ok(!planJobs({ docs, now }).due.some((j) => j.id === 'feed:a'));
});

test("a person's own 'Sync now' ends the waiting after a long failure, for a feed and for the averages sheet", () => {
  const D = makeSchoolDate('UTC'); const now = Date.UTC(2027, 0, 4, 15, 10); const at = (ms) => new Date(ms).toISOString();
  const docs = (synced) => ({ settings: { location: { timezone: 'UTC' } }, feeds: [{ id: 'a', url: 'https://feeds.test/a', refreshInterval: 'hourly', lastFetched: synced }], averages: { sheet: { url: 'https://sheet', lastSync: synced } } });
  const stuck = (key) => ({ ok: now - 90 * HOUR, key, tried: now - MIN, triedKey: key, fails: 10 });
  const marks = { 'feed:a': stuck('https://feeds.test/a'), averagesSheet: stuck('https://sheet') };
  const due = (d, when) => planJobs({ docs: d, marks, now: when, D }).due.filter((j) => j.id in marks);
  const [before, after] = [docs(at(now - 90 * HOUR)), docs(at(now))];
  assert.deepEqual(due(before, now + 40 * MIN), [], 'without it: waiting');
  assert.deepEqual(due(before, now + 81 * MIN).map((j) => j.id), ['averagesSheet', 'feed:a'], 'but an hourly job never waits much more than an hour');
  assert.deepEqual(due(after, now + MIN), [], 'just done');
  assert.deepEqual(due(after, now + 21 * MIN).map((j) => j.id), ['averagesSheet'], 'the next half hour');
  assert.deepEqual(due(after, now + 51 * MIN), [{ id: 'averagesSheet', key: 'https://sheet', fails: 0 }, { id: 'feed:a', key: 'https://feeds.test/a', fails: 0 }], 'the next hour, and it counts from zero again');
  const moved = docs(at(now)); moved.feeds[0].url = 'https://feeds.test/new'; assert.deepEqual(due(moved, now + MIN).map((j) => j.key), ['https://feeds.test/new'], 'another address is still due at once');
  assert.deepEqual(due(docs(at(now + 900 * HOUR)), now + 81 * MIN).length, 2, 'a time in the future means nothing');
});

test('two feeds with one id (a file edited by hand) do not keep a school awake', () => {
  const zone = 'America/New_York'; const docs = madeUp(zone); docs.feeds = [{ id: 'x' }, { id: 'x', url: 'https://feeds.test/1' }, { id: 'x', url: 'https://feeds.test/2' }];
  const from = Date.UTC(2027, 0, 4, 15); const { wakes } = live({ zone, from, to: from + 24 * HOUR, docs });
  assert.ok(wakes.length <= 44, `${wakes.length} wakes`);
});

test('photo albums: new or asked for = at once, a part done goes on at the next alarm, off = no job, otherwise a few times a day', () => {
  const zone = 'America/New_York'; const D = makeSchoolDate(zone); const now = Date.parse('2027-01-13T15:10:00Z'); const url = 'https://photos.google.com/share/made-up';
  const plan = (album, marks = {}) => planJobs({ docs: { settings: {}, albums: [{ id: 'a', url, enabled: true, ...album }] }, marks, now, D }); const due = (p) => p.due.some((j) => j.id === 'album:a');
  const { keys } = plan({}); const key = keys['album:a']; const ok = { 'album:a': { ok: now - MIN, key } };
  assert.ok(due(plan({}))); assert.ok(!due(plan({}, ok))); assert.ok(due(plan({ syncAsked: 'x' }, ok))); assert.ok(due(plan({ maxPhotos: 5 }, ok))); assert.equal(plan({ enabled: false }).keys['album:a'], undefined);
  assert.ok(due(plan({}, { 'album:a': { key, more: true } }))); assert.ok(!due(plan({}, { 'album:a': { key, more: true, tried: now - MIN, triedKey: key, fails: 1 } })), 'after a crash it waits its turn');
  const day = Date.parse('2027-01-13T05:30:00Z'); const runs = (refreshInterval) => live({ zone, from: day, to: day + 24 * HOUR, docs: { settings: {}, albums: [{ id: 'a', url, refreshInterval }] } }).runs.filter((r) => r.id === 'album:a').length;
  assert.deepEqual([runs(15), runs(30), runs(undefined), runs(360), runs(1440)].map((x) => x - 1), [8, 8, 8, 4, 1], 'and once at the start');
});
