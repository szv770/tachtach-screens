/** What a TV shows while it has no connection: src/shared/offlineDay.js, and the page's clock then (serverClock.js). Everything here is made up. */
process.env.TZ = 'America/New_York';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const { offlineState, calculatedDay, lastUpdated } = await import('../src/shared/offlineDay.js');
const { isShabbosNow, withoutShabbosSlides } = await import('../src/shared/shabbosMode.js');
const { zmanMinutes } = await import('../src/shared/dayNight.js');
const { videoRestNow } = await import('../src/shared/videoLayout.js');
const { zmanimFresh, screenModeFor, phaseOf, shabbosPageState } = await import('../src/shared/shabbosPage.js');
const { zmanimPageRows } = await import('../src/shared/zmanimPage.js');
const { locationFor, localHebrewDate } = await import('../src/shared/localData.js');

const place = { zip: '33139', timezone: 'America/New_York' }; const spot = { name: 'Madeup', zip: '33139', lat: 25.7873, lon: -80.1564 };
const loc = locationFor({ location: place }, { weather: { location: spot } });
const at = (day, time) => new Date(`${day}T${time}:00`);
const row = (type, o = {}) => ({ id: type.toLowerCase(), type, enabled: true, ...o });
/** A state as the school gives it on `day` at 9:00. Its zmanim are marked, so that "told" and "calculated" can be told apart. */
function told(day, over = {}) {
  const t = at(day, '09:00').toISOString(); const next = new Date(at(day, '12:00').getTime() + 864e5).toISOString().slice(0, 10);
  return {
    settings: { location: place, ...over.settings }, freeze: { active: null },
    slides: ['ZMANIM', 'LIMUDIM', 'HAYOM_YOM', 'DAILY_QUOTE', 'WEATHER', 'WEB_PAGE', 'VIDEO_SLIDE', 'IMAGE_SLIDE', 'SCHEDULE', 'RSS_SLIDE', 'PARSHA_TIDBITS'].map((x) => row(x)),
    cache: {
      zmanim: { today: { ...calculatedDay(day, loc), told: day }, tomorrow: { ...calculatedDay(next, loc), told: next }, fetchedAt: t },
      hebrewDate: { ...localHebrewDate(day), forDate: day, fetchedAt: t }, omer: { count: null, fetchedAt: t }, parsha: { name: 'Told', hebrew: '', date: '2026-11-07', fetchedAt: t },
      limudim: { chumash: 'c', tehillim: 'x', tanya: 't', fetchedAt: t }, rambam1: { displayEn: 'r', fetchedAt: t }, rambam3: { displayEn: 'r', fetchedAt: t }, seferHamitzvot: { displayEn: 'r', fetchedAt: t },
      hayomYom: { en: 'h', forDate: day, fetchedAt: t }, dailyQuote: { text: 'q', fetchedAt: t }, parshaTidbits: { items: [1], fetchedAt: t }, weather: { location: spot, current: { temp: 70 }, fetchedAt: t }, ...over.cache,
    },
  };
}
const types = (s) => s.slides.filter((x) => x.enabled).map((x) => x.type);
const off = (state, day, time, from = '2026-11-03') => offlineState(state, { now: at(day, time).getTime(), heardAt: at(from, '09:00').getTime() });

test('the same day: what is of today stays as it was told, only what needs the internet leaves', () => {
  const s = told('2026-11-03'); const o = off(s, '2026-11-03', '10:00');
  assert.equal(o.cache.zmanim, s.cache.zmanim); assert.equal(o.cache.limudim, s.cache.limudim); assert.equal(o.cache.hebrewDate, s.cache.hebrewDate); assert.equal(o.settings, s.settings);
  assert.deepEqual(types(o), types(s).filter((x) => !['WEB_PAGE', 'VIDEO_SLIDE'].includes(x)));
  assert.equal(off(s, '2026-11-03', '14:00').cache.weather.current, undefined, 'weather of five hours ago is not "now"');
  assert.equal(offlineState(null, {}), null);
});
test('the next day: the times that were told for it, a calculated date, and nothing of yesterday', () => {
  const o = off(told('2026-11-03'), '2026-11-04', '10:00');
  assert.equal(o.cache.zmanim.today.told, '2026-11-04'); assert.ok(o.cache.zmanim.tomorrow.sunset); assert.ok(zmanimFresh(o.cache.zmanim.fetchedAt, at('2026-11-04', '10:00')));
  assert.equal(o.cache.hebrewDate.hebrewDay, localHebrewDate('2026-11-04').hebrewDay); assert.equal(o.cache.parsha.name, 'Told', 'the same week');
  assert.equal(o.cache.hayomYom, null); assert.equal(o.cache.rambam1, null); assert.equal(o.cache.limudim.chumash, undefined); assert.ok(o.cache.limudim.tehillim, 'Tehillim goes by the day of the month');
  assert.deepEqual(types(o), ['ZMANIM', 'LIMUDIM', 'IMAGE_SLIDE', 'SCHEDULE', 'PARSHA_TIDBITS']);
  assert.equal(o.settings.dataSource, undefined);
  assert.equal(off(told('2026-11-03'), '2026-11-04', '08:00').slides.some((x) => x.type === 'RSS_SLIDE'), true, 'news of less than a day');
});
test('day 3 and later: calculated, not signed with the name of the feed; the week that is over takes its parsha along', () => {
  const o = off(told('2026-11-03'), '2026-11-05', '10:00');
  assert.equal(o.cache.zmanim.today.told, undefined); assert.equal(o.settings.dataSource, 'local');
  assert.deepEqual(o.cache.zmanim.today, calculatedDay('2026-11-05', loc));
  const week = off(told('2026-11-03'), '2026-11-09', '10:00'); assert.notEqual(week.cache.parsha.name, 'Told'); assert.ok(week.cache.parsha.name); assert.ok(!types(week).includes('PARSHA_TIDBITS'));
});
test('Shabbos without internet since Tuesday: the rules begin and end within a minute or so of the real feed, and the end is never early', () => {
  const o = off(told('2026-11-03'), '2026-11-06', '12:00'); const z = o.cache.zmanim;
  assert.equal(zmanMinutes(z.today.sunset) - zmanMinutes(z.today.candleLighting), 18);
  const slides = [row('WEB', { hideOnShabbos: true }), row('SCHEDULE')]; const candles = zmanMinutes(z.today.candleLighting); const time = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  assert.equal(withoutShabbosSlides(slides, at('2026-11-06', time(candles - 1)), z.today).length, 2); assert.equal(withoutShabbosSlides(slides, at('2026-11-06', time(candles)), z.today).length, 1);
  const s = off(told('2026-11-03'), '2026-11-07', '12:00'); const end = zmanMinutes(s.cache.zmanim.today.restEnds); const fresh = zmanimFresh(s.cache.zmanim.fetchedAt, at('2026-11-07', '12:00'));
  assert.ok(end > zmanMinutes(s.cache.zmanim.today.tzeit7083deg)); assert.ok(end - zmanMinutes(s.cache.zmanim.today.sunset) >= 34, 'Shabbos ends at 8.5 degrees');
  assert.equal(videoRestNow(at('2026-11-07', time(end - 1)), s.cache.zmanim.today, fresh), true); assert.equal(videoRestNow(at('2026-11-07', time(end)), s.cache.zmanim.today, fresh), false);
  assert.equal(screenModeFor(at('2026-11-07', '12:00'), s.cache.zmanim.today, { shabbos: { during: 'off' } }, { fresh }), 'off', 'a school whose screen is off on Shabbos stays off');
  assert.ok(zmanimPageRows(s.cache.zmanim, at('2026-11-07', '12:00'), {}).rows.some((r) => r.restEnds));
  // the second evening of a Yom Tov in a row is not an end
  assert.equal(calculatedDay('2026-09-12', loc).restEnds, undefined, 'Rosh Hashana, first day'); assert.ok(calculatedDay('2026-09-13', loc).restEnds);
});
test('sunset, candle lighting and one end of Shabbos against times of the real feed that the project keeps for comparison', () => {
  const { sets } = JSON.parse(fs.readFileSync(new URL('./fixtures/zmanim-parity.json', import.meta.url), 'utf8')); let candles = 0;
  for (const s of sets) for (const [day, z] of Object.entries(s.days)) {
    const c = calculatedDay(day, { lat: s.lat, lon: s.lon, timezone: s.timezone, elevation: 0, candleMinutes: s.candleMinutes });
    if (z.sunset) assert.ok(Math.abs(zmanMinutes(c.sunset) - zmanMinutes(z.sunset)) <= 1, `${s.zip} ${day} sunset`);
    if (z.candleLighting && c.candleLighting) { candles++; assert.ok(Math.abs(zmanMinutes(c.candleLighting) - zmanMinutes(z.candleLighting)) <= 1, `${s.zip} ${day} candles`); }
  }
  const end = zmanMinutes(calculatedDay('2026-12-19', loc).restEnds) - zmanMinutes('6:11 PM'); assert.ok(end >= 0 && end <= 2, `the feed said 6:11 PM (test/zmanimPage.test.js), ours is ${end} minutes later`);
  const o = off(told('2026-11-03', { cache: { zmanim: { ...told('2026-11-03').cache.zmanim, candleGap: 20 } } }), '2026-11-06', '10:00').cache.zmanim.today;
  assert.equal(zmanMinutes(o.sunset) - zmanMinutes(o.candleLighting), 20, 'a town where the feed says 20 minutes');
  assert.ok(candles > 0);
});
test('times that can not be worked out are not shown, and the rules get a window that is too long, not too short', () => {
  for (const cache of [{ weather: null }, { weather: { location: { ...spot, zip: '10001' }, fetchedAt: null } }, { weather: { location: { ...spot, lat: 51.5, lon: 0 } } }]) {
    const s = told('2026-11-03', { cache }); const o = off(s, '2026-11-06', '10:00'); const g = o.cache.zmanim.guard;
    assert.equal(o.cache.zmanim.today, null, JSON.stringify(cache)); assert.ok(!types(o).includes('ZMANIM'));
    assert.deepEqual(zmanimPageRows(o.cache.zmanim, at('2026-11-06', '10:00'), {}).rows, []);
    const real = calculatedDay('2026-11-06', loc); const end = calculatedDay('2026-11-07', loc).restEnds;
    assert.ok(zmanMinutes(g.candleLighting) < zmanMinutes(real.candleLighting)); assert.ok(zmanMinutes(off(s, '2026-11-07', '10:00').cache.zmanim.guard.restEnds) > zmanMinutes(end));
    assert.equal(phaseOf(at('2026-11-07', '12:00'), g, { fresh: false }).exact, false);
    // what the school chose for Shabbos itself still counts, as the page calls it (App.jsx)
    for (const during of ['off', 'sign', 'rotate']) {
      const mode = (day, time) => { const { zmanim: z } = off(s, day, time).cache; return screenModeFor(at(day, time), z.guard || z.today, { shabbos: { during } }, { fresh: zmanimFresh(z.fetchedAt, at(day, time)) }); };
      const rest = during === 'rotate' ? 'normal' : during;
      assert.deepEqual([mode('2026-11-06', '12:00'), mode('2026-11-06', '18:00'), mode('2026-11-07', '11:00'), mode('2026-11-07', '23:30')], ['normal', rest, rest, 'normal'], during);
    }
    const page = shabbosPageState(at('2026-11-07', '12:00'), { zmanim: o.cache.zmanim.guard, fresh: false, settings: {}, variant: 'sign' }); assert.doesNotMatch(JSON.stringify(page), /\d:\d\d/, 'the window is never shown as a time');
  }
  // the place of the zip is used when the weather is of another town, but not the place of an old zip
  const geo = { zip: spot.zip, lat: spot.lat, lon: spot.lon }; const other = { location: { ...spot, zip: '10001', lat: 40.7, lon: -74 } };
  assert.ok(off(told('2026-11-03', { cache: { weather: other, geo } }), '2026-11-06', '10:00').cache.zmanim.today);
  assert.equal(off(told('2026-11-03', { cache: { weather: other, geo: { ...geo, zip: '10001' } } }), '2026-11-06', '10:00').cache.zmanim.today, null);
  // the day after a last answer without times the ones for "tomorrow" still count, wherever the school is
  assert.ok(off(told('2026-11-03', { cache: { weather: null } }), '2026-11-04', '10:00').cache.zmanim.today);
  const nothing = offlineState({ slides: [], settings: {}, cache: {} }, { now: at('2026-11-07', '16:00').getTime(), heardAt: 0 });
  assert.equal(isShabbosNow(at('2026-11-07', '22:00'), nothing.cache.zmanim.guard), true); assert.equal(isShabbosNow(at('2026-11-06', '15:30'), nothing.cache.zmanim.guard), true);
});
test('a school that shows only web pages gets the zmanim page, not an empty wall', () => {
  const s = told('2026-11-03'); s.slides = [row('WEB_PAGE'), row('ZMANIM', { enabled: false })];
  assert.deepEqual(types(off(s, '2026-11-05', '10:00')), ['ZMANIM']);
});
test('"Last updated"', () => {
  assert.equal(lastUpdated(at('2026-11-03', '09:40').getTime(), at('2026-11-03', '12:00').getTime()), 'Last updated 9:40 AM');
  assert.equal(lastUpdated(at('2026-11-03', '21:05').getTime(), at('2026-11-05', '12:00').getTime()), 'Last updated Tuesday, 9:05 PM');
  assert.equal(lastUpdated(at('2026-11-03', '09:40').getTime(), at('2026-11-20', '12:00').getTime()), 'Last updated November 3, 9:40 AM');
});

test('the clock of a stick that starts from its own copy', async () => {
  const c = await import('../src/shared/serverClock.js'); const copy = (saved, device) => ({ ok: true, headers: new Headers({ 'x-tt-saved': String(saved), 'x-tt-device': String(device) }) });
  const now = Date.now(); const H = 3600e3; const near = (x, y) => assert.ok(Math.abs(x - y) < 1000, `${x - y}`);
  c.learnServerTime(copy(now - 5 * H, now - 5 * H)); assert.equal(c.lastHeard(), 0, 'a copy is no answer');
  c.learnFromCopy(copy(now - 5 * H, now - 5 * H - 60_000)); assert.equal(c.timeUnknown(), false); near(c.serverNow(), now + 60_000); assert.equal(c.fromCopy(), true); assert.equal(c.lastHeard(), now - 5 * H);
  c.learnFromCopy(copy(now + 2 * H, now + 2 * H)); assert.equal(c.timeUnknown(), true, 'the clock stands before the last answer'); near(c.serverNow(), now);
  c.learnFromCopy(copy(now - H, now - 30 * 864e5), { sameSession: false }); assert.equal(c.timeUnknown(), true, 'it was a month behind: is it right now? nobody knows');
  for (const h of [3, -3, -26]) { c.learnFromCopy(copy(now - 27 * H, now - 27 * H + h * H), { sameSession: false }); assert.equal(c.timeUnknown(), true, `${h} h off before the power cut: on Shabbos that is too much`); }
  c.learnFromCopy(copy(now - 27 * H, now - 27 * H + 9 * 60_000), { sameSession: false }); assert.equal(c.timeUnknown(), false, 'a few minutes off: everything goes on'); near(c.serverNow(), now - 9 * 60_000);
  { const real = Date.now; c.learnFromCopy(copy(now + 60 * 60_000, now + 60 * 60_000)); try { Date.now = () => real() + 2 * H; assert.equal(c.timeUnknown(), true, 'a clock that went back is late for good, not only until it is past the last answer'); } finally { Date.now = real; } }
  c.learnFromCopy(copy(now + 5 * H, now - H), { sameSession: false }); assert.equal(c.timeUnknown(), true, 'it was wrong and may have been reset');
  c.learnFromCopy(copy(now + 5 * H, now - H), { sameSession: true }); assert.equal(c.timeUnknown(), false, 'only the page was loaded again'); near(c.serverNow(), now + 6 * H);
  // In the cloud's pages `Date` itself is put right (cloud/native/page/clock.js): from the copy it must not be put right a second time.
  const said = []; globalThis.__ttClock = { device: () => now - 60_000, learn: (at, zone) => said.push([at, zone]) };
  try {
    const r = copy(now - 5 * H, now - 5 * H - 60_000); r.headers.set('x-tt-zone', 'America/Chicago'); c.learnFromCopy(r);
    assert.deepEqual(said, [[now, 'America/Chicago']]); near(c.serverNow(), now); assert.equal(c.fromCopy(), true);
    c.learnServerTime(new Response('', { headers: { 'x-tt-now': String(now), 'x-tt-zone': 'America/Chicago' } })); assert.equal(c.fromCopy(), false, 'online again'); assert.equal(c.lastHeard(), now);
  } finally { delete globalThis.__ttClock; }
  c.learnServerTime({ ok: true, headers: new Headers({ 'x-tt-now': String(now) }) }); near(c.serverNow(), now); assert.equal(c.fromCopy(), false); assert.equal(c.timeUnknown(), false);
});
