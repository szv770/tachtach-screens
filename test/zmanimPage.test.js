// Zmanim page rows (src/shared/zmanimPage.js): today's list stays until midnight, and 'Shabbos ends' shows from
// candle lighting on Friday and all Shabbos day. Owner 2026-12-20: on Friday night tzeis was gone from the screen.
process.env.TZ = 'America/New_York';

import test from 'node:test';
import assert from 'node:assert/strict';
import { zmanimPageRows, pickZmanimDays } from '../src/shared/zmanimPage.js';
import { restEndsRow } from '../src/shared/shabbosPage.js';

const at = (y, m, d, h, mi = 0) => new Date(y, m - 1, d, h, mi);
const fri = { alotHaShachar: '5:50 AM', sunrise: '7:15 AM', chatzot: '11:55 AM', candleLighting: '4:13 PM', sunset: '4:31 PM', tzeit7083deg: '5:12 PM' };
const sat = { alotHaShachar: '5:51 AM', sunrise: '7:16 AM', chatzot: '11:56 AM', sunset: '4:32 PM', tzeit7083deg: '5:13 PM' };
const sun = { alotHaShachar: '5:51 AM', sunrise: '7:16 AM', chatzot: '11:56 AM', sunset: '4:32 PM', tzeit7083deg: '5:13 PM' };
// 2026-12-18 is a Friday, 12-19 Shabbos, 12-20 Sunday (no Yom Tov).
const cacheFri = { today: fri, tomorrow: sat, fetchedAt: at(2026, 12, 18, 6).toISOString() };
const cacheSat = { today: sat, tomorrow: sun, fetchedAt: at(2026, 12, 19, 6).toISOString() };

test('Friday night after tzeis: still today\'s list, tzeis kept, Shabbos ends added (tomorrow 5:13 PM)', () => {
  const { rows } = zmanimPageRows(cacheFri, at(2026, 12, 18, 20), {});
  assert.ok(rows.some((r) => r.key === 'tzeit7083deg' && r.v === 17 * 60 + 12), 'tonight\'s tzeis still on the page');
  const end = rows.find((r) => r.key === 'restEnds');
  assert.ok(end, 'Shabbos ends row');
  assert.equal(end.en, 'Shabbos ends');
  assert.equal(end.he, 'צאת השבת');
  assert.equal(end.v, 1440 + 17 * 60 + 13);
  assert.equal(rows.at(-1).key, 'restEnds', 'sorted last');
});

test('Friday before candle lighting: no Shabbos ends row yet', () => {
  const { rows } = zmanimPageRows(cacheFri, at(2026, 12, 18, 14), {});
  assert.ok(!rows.some((r) => r.key === 'restEnds'));
});

test('Shabbos day: tzeis is relabelled Shabbos ends (no duplicate row); spelling setting honoured', () => {
  const { rows } = zmanimPageRows(cacheSat, at(2026, 12, 19, 11), { shabbos: { spelling: 'shabbat' } });
  const tz = rows.filter((r) => r.v === 17 * 60 + 13);
  assert.equal(tz.length, 1);
  assert.equal(tz[0].en, 'Shabbat ends');
  assert.ok(tz[0].restEnds);
});

test('an ordinary weekday evening after tzeis: today\'s list, no tomorrow switch, no Shabbos row', () => {
  const cacheSun = { today: sun, tomorrow: sun, fetchedAt: at(2026, 12, 20, 6).toISOString() };
  const { rows, today } = zmanimPageRows(cacheSun, at(2026, 12, 20, 22), {});
  assert.equal(today, sun);
  assert.ok(rows.every((r) => r.v < 1440));
  assert.ok(!rows.some((r) => r.key === 'restEnds'));
});

test('just after midnight with yesterday\'s cache: the cached tomorrow becomes today', () => {
  const p = pickZmanimDays(cacheFri, at(2026, 12, 19, 0, 20));
  assert.equal(p.today, sat);
  assert.equal(p.tomorrow, null);
});

test('stale zmanim (days old): no Shabbos ends row (fail safe)', () => {
  const old = { today: fri, tomorrow: sat, fetchedAt: at(2026, 12, 10, 6).toISOString() };
  const { rows } = zmanimPageRows(old, at(2026, 12, 18, 20), {});
  assert.ok(!rows.some((r) => r.key === 'restEnds'));
  assert.equal(restEndsRow(at(2026, 12, 18, 20), fri, sat, { fresh: false }), null);
});
