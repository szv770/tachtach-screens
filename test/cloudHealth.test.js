import test from 'node:test';
import assert from 'node:assert/strict';
import { goneTvs, tvWords, tvsHeadline, GONE_MS } from '../src/shared/cloudHealth.js';
import { buildHealth } from '../src/shared/health.js';
import { makeSchoolDate, makeSchoolIntl } from '../cloud/native/src/schoolTime.mjs';
import { learnServerTime, serverNow } from '../src/shared/serverClock.js';

const NOW = Date.parse('2026-10-19T12:00:00Z'); const MIN = 60_000; const iso = (min) => new Date(NOW - min * MIN).toISOString();
const tv = (o) => ({ id: 'a', name: 'Hallway', online: false, lastSeenAt: iso(40), joinedAt: iso(9999), picture: 'unknown', pictureAt: null, ...o });
const awake = () => false;

test('a TV is missing after a quarter of an hour, only while the screen was meant to be on all that time', () => {
  assert.deepEqual(goneTvs([tv()], awake, NOW), ['a']);
  assert.deepEqual(goneTvs([tv({ lastSeenAt: iso(14) })], awake, NOW), []);
  assert.deepEqual(goneTvs([tv({ online: true })], awake, NOW), []);
  assert.deepEqual(goneTvs([tv({ lastSeenAt: null })], awake, NOW), ['a'], 'never seen: counted from when it was connected');
  assert.deepEqual(goneTvs([tv({ lastSeenAt: null, joinedAt: null })], awake, NOW), [], 'nothing is known, nothing is claimed');
  assert.deepEqual(goneTvs([tv()], () => true, NOW), [], 'the screen is dark now');
  assert.deepEqual(goneTvs([tv()], (t) => t < NOW - GONE_MS + 5 * MIN, NOW), [], 'the day began ten minutes ago');
  assert.deepEqual(goneTvs([tv()], (t) => t < NOW - GONE_MS - MIN, NOW), ['a']);
  assert.deepEqual(goneTvs(undefined, awake, NOW), []);
});

test('words for one TV and for all', () => {
  assert.match(tvWords(tv({ online: true, picture: 'ok', waiting: true }), NOW), /Not answering/); assert.match(tvsHeadline([tv({ online: true, waiting: true })]), /not answering/); assert.equal(tvsHeadline([tv({ online: true, waiting: true }), tv({ online: true })]), 'All 2 TVs are on');
  assert.equal(tvWords(tv(), NOW), 'Off · last seen 40 min ago'); assert.equal(tvWords(tv({ lastSeenAt: null }), NOW), 'Off');
  assert.equal(tvWords(tv({ online: true, picture: 'ok', pictureAt: NOW - 3 * MIN }), NOW), 'On · picture checked 3 min ago');
  assert.match(tvWords(tv({ online: true, picture: 'frozen' }), NOW), /stands still/); assert.match(tvWords(tv({ online: true }), NOW), /not checked yet/);
  assert.deepEqual([[], [tv()], [tv(), tv({ online: true })], [tv({ online: true }), tv({ online: true })]].map(tvsHeadline), ['No TV is connected yet', 'Your TV is off', '1 of 2 TVs is on', 'All 2 TVs are on']);
});

const facts = (o) => ({ cloud: true, screen: { online: true }, cache: {}, process: { uptimeSec: 5 }, screens: [tv(), tv({ id: 'b', name: 'Office', online: true, picture: 'frozen' })], gone: ['a'], jobs: [{ id: 'zmanim', ok: NOW - 5 * MIN, fails: 0 }], storage: { bytes: 2e6, limitBytes: 8e6, biggest: { name: 'slides.json', bytes: 1.5e6 } }, clock: { screenSkewMs: 9e6 }, ...o });
test('health of a school in the cloud: its TVs, its lists, its timed work, and nothing about a box', () => {
  const h = buildHealth(facts(), NOW); const by = (id) => h.checks.find((c) => c.id === id);
  assert.equal(by('tv-a').status, 'bad'); assert.equal(by('tv-b').status, 'bad');
  assert.deepEqual(by('tv-b').fix, { action: 'reload-tv', id: 'b', label: 'Load the TV page again', needs: 'screen.control' });
  assert.match(by('timed-work').summary, /5 min ago/); assert.match(by('storage').summary, /2\.0 MB in all.*"Slides" with 1\.5 MB; one list can have 8 MB/);
  assert.ok(!h.checks.some((c) => ['Screen', 'This computer'].includes(c.group)), h.checks.map((c) => c.id).join());
  assert.doesNotMatch(JSON.stringify(h), /Raspberry|\bPi\b|\bdisk\b|certificate|watchdog|roll back|bash|npm|Linux|restart|\bserver\b/i);
  const stuck = buildHealth(facts({ jobs: [{ id: 'weather', ok: NOW - 300 * MIN, fails: 4 }, { id: 'feed:x', ok: null, fails: 3 }] }), NOW).checks.find((c) => c.id === 'timed-work');
  assert.equal(stuck.status, 'warn'); assert.match(stuck.summary, /Weather \(last worked 5 hours ago\), A news feed \(has not worked yet\)/);
  assert.equal(buildHealth(facts({ screens: [], gone: [] }), NOW).checks.find((c) => c.id === 'screen-online').go, 'screens');
});

test('the school\'s Date and Intl on a device with another zone and another clock', () => {
  const was = process.env.TZ;
  try {
    for (const zone of ['Asia/Jerusalem', 'UTC', 'America/New_York', 'Pacific/Auckland']) {
      process.env.TZ = zone; let now = Date.parse('2027-03-14T06:59:59Z');
      const D = makeSchoolDate('America/New_York', Date, () => now); const I = makeSchoolIntl('America/New_York');
      assert.deepEqual([new D().getHours(), new D().getDay(), D.now()], [1, 0, now], zone); now += 1000; assert.equal(new D().getHours(), 3, 'spring');
      assert.equal(new D('2027-03-14T12:00:00').getTime(), Date.parse('2027-03-14T16:00:00Z'), zone); assert.equal(new D('2027-03-26T02:30:00').getTime(), Date.parse('2027-03-26T06:30:00Z'), `${zone}: an hour that Jerusalem skips`);
      assert.equal(new D('March 14, 2027 12:00').getTime(), Date.parse('2027-03-14T16:00:00Z'), zone); assert.equal(new D('2027-03-14T12:00:00Z').getTime(), Date.parse('2027-03-14T12:00:00Z'));
      assert.equal(new D(2026, 10, 1, 0, 0).getTime(), Date.parse('2026-11-01T04:00:00Z')); assert.equal(new I.DateTimeFormat('en-US', { hour: 'numeric' }).format(new D(2026, 10, 1, 9)), '9 AM');
    }
  } finally { if (was === undefined) delete process.env.TZ; else process.env.TZ = was; }
});

test('what the school says goes to the clock of the page where there is one; else only the countdowns move', () => {
  const r = (at) => ({ headers: new Headers(at ? { 'x-tt-now': String(at), 'x-tt-zone': 'America/New_York' } : {}) });
  const told = []; globalThis.__ttClock = { learn: (...a) => told.push(a) };
  try { learnServerTime(r(5e12)); learnServerTime(r(0)); } finally { delete globalThis.__ttClock; }
  assert.deepEqual(told, [[5e12, 'America/New_York']]); assert.ok(Math.abs(serverNow() - Date.now()) < 50);
});
