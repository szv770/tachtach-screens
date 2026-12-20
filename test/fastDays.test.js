// Fast day rail card (src/shared/fastDays.js). Owner 2026-12-20 (Micki): show when the fast starts and ends.
process.env.TZ = 'America/New_York';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fastOn, fastCardFor } from '../src/shared/fastDays.js';

const at = (y, m, d, h, mi = 0) => new Date(y, m - 1, d, h, mi);

test('fastOn: the six fasts, including the Shabbos moves', () => {
  assert.equal(fastOn('2026-12-20')?.id, 'teves');           // 10 Teves 5787
  assert.equal(fastOn('2026-09-21')?.id, 'yk');              // 10 Tishri 5787
  assert.equal(fastOn('2027-08-12')?.id, 'av');              // 9 Av 5787 (Thursday)
  assert.equal(fastOn('2027-07-22')?.id, 'tammuz');          // 17 Tammuz 5787
  assert.equal(fastOn('2027-03-22')?.id, 'esther');          // 13 Adar II 5787 (leap year)
  assert.equal(fastOn('2026-09-14')?.id, 'gedalya');         // 3 Tishri 5787
  assert.equal(fastOn('2026-12-19'), null);
  assert.equal(fastOn('2027-03-23'), null);                  // Purim
  // 9 Av 5785 fell on Shabbos 2025-08-02: the fast is Sunday 10 Av
  assert.equal(fastOn('2025-08-02'), null);
  assert.equal(fastOn('2025-08-03')?.id, 'av');
  // 13 Adar 5785 was Thursday 2025-03-13 (no move); 13 Adar 5784 (Adar II) Sat 2024-03-23 -> Thursday 2024-03-21
  assert.equal(fastOn('2025-03-13')?.id, 'esther');
  assert.equal(fastOn('2024-03-23'), null);
  assert.equal(fastOn('2024-03-21')?.id, 'esther');
});

const asara = { alotHaShachar: '5:45 AM', sunset: '5:34 PM', tzeit7083deg: '6:00 PM', fastBegins: '5:45 AM', fastEnds: '6:00 PM' };
const plain = { alotHaShachar: '5:44 AM', sunset: '5:34 PM', tzeit7083deg: '6:00 PM' };

test('minor fast: the day before says tomorrow with both times; on the day until it ends; then gone', () => {
  const before = fastCardFor(at(2026, 12, 19, 21), { today: plain, tomorrow: asara });
  assert.equal(before.when, 'tomorrow'); assert.equal(before.begins, '5:45 AM'); assert.equal(before.ends, '6:00 PM');
  const day = fastCardFor(at(2026, 12, 20, 9), { today: asara, tomorrow: plain });
  assert.equal(day.when, 'today'); assert.equal(day.began, true); assert.equal(day.he, 'עשרה בטבת');
  assert.equal(fastCardFor(at(2026, 12, 20, 18, 1), { today: asara, tomorrow: plain }), null);
});

test('Tisha B\'Av: the day before begins at that evening\'s shkia, ends next night', () => {
  const eve = { sunset: '8:00 PM', tzeit7083deg: '8:24 PM', fastBegins: '8:00 PM' };
  const day = { sunset: '7:59 PM', tzeit7083deg: '8:23 PM', fastEnds: '8:23 PM' };
  const c = fastCardFor(at(2027, 8, 11, 14), { today: eve, tomorrow: day });
  assert.equal(c.when, 'tonight'); assert.equal(c.begins, '8:00 PM'); assert.equal(c.ends, '8:23 PM'); assert.equal(c.began, false);
  assert.equal(fastCardFor(at(2027, 8, 11, 21), { today: eve, tomorrow: day }).began, true);
});

test('Yom Kippur with a calculated source (no tags): candle lighting to nightfall', () => {
  const c = fastCardFor(at(2026, 9, 20, 10), { today: { candleLighting: '7:01 PM', sunset: '7:19 PM' }, tomorrow: { tzeit7083deg: '8:00 PM' } });
  assert.equal(c.id, 'yk'); assert.equal(c.begins, '7:01 PM'); assert.equal(c.ends, '8:00 PM');
});
