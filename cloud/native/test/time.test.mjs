/** The school's Date against real Node running in that zone (a second process with TZ set), across clock changes. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeSchoolDate, makeSchoolIntl, zoneOr } from '../src/schoolTime.mjs';

const FACTS = `(Date) => {
  const out = []; let s = 12345; const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
  const facts = (d) => [d.getTime(), d.getFullYear(), d.getMonth(), d.getDate(), d.getDay(), d.getHours(), d.getMinutes(), d.getSeconds(), d.getTimezoneOffset(), d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }), d.toLocaleDateString('en-US'), d.toString().replace(/ \\(.*/, ''), d.toDateString()].join('|');
  for (let i = 0; i < 1500; i++) {
    const t = Date.UTC(2020, 0, 1) + Math.floor(rnd() * 20 * 365 * 864e5); const d = new Date(t); out.push(facts(d));
    const e = new Date(t); e.setHours(Math.floor(rnd() * 24), Math.floor(rnd() * 60), 0, 0); out.push(facts(e)); e.setDate(e.getDate() + Math.floor(rnd() * 60) - 30); out.push(facts(e)); e.setMonth(e.getMonth() + 5); out.push(facts(e));
    out.push(facts(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0, 10)));
  }
  const z = (n) => String(n).padStart(2, '0');
  for (let y = 2025; y < 2030; y++) for (const m of [2, 3, 8, 9, 10]) for (let d = 1; d <= 31; d++) for (const h of [0, 1, 2, 3]) for (const mi of [0, 30]) {
    out.push(facts(new Date(y, m, d, h, mi))); out.push(facts(new Date(y + '-' + z(m + 1) + '-' + z(Math.min(d, 28)) + 'T' + z(h) + ':' + z(mi) + ':00')));
  }
  for (const x of ['2026-12-28', '2026-12-28T10:00:00Z', '2026-12-28T10:00:00-05:00', 'December 28, 2026', 'Dec 28, 2026 7:15 PM', '12/28/2026', 'Mon, 28 Dec 2026 10:00:00 GMT', '2026-07-04T09:00', '01-15-2026', '1-5-2026', '15-Jan-2026', '15 Jan 2026 10:00 UT', '15 Jan 2026 10:00 -0800', 'Jan 15 2026 10:00 EST']) out.push(x + ' ' + facts(new Date(x)));
  out.push(typeof Date(), String(new Date(NaN).getHours()), new Date('nonsense').toString(), String(new Date() instanceof Date));
  return out;
}`;

for (const tz of ['America/New_York', 'America/Los_Angeles', 'Asia/Jerusalem', 'Australia/Sydney', 'Europe/London', 'Asia/Kolkata']) {
  test(`same as real Node in ${tz}`, () => {
    const real = execFileSync(process.execPath, ['-e', `process.stdout.write((${FACTS})(Date).join('\\n'))`], { env: { PATH: process.env.PATH, TZ: tz }, maxBuffer: 1 << 28 }).toString().split('\n');
    const src = fileURLToPath(new URL('../src/schoolTime.mjs', import.meta.url));
    const ours = execFileSync(process.execPath, ['--input-type=module', '-e', `import { makeSchoolDate } from ${JSON.stringify(src)}; process.stdout.write((${FACTS})(makeSchoolDate(${JSON.stringify(tz)})).join('\\n'))`], { env: { PATH: process.env.PATH, TZ: 'UTC' }, maxBuffer: 1 << 28 }).toString().split('\n');
    assert.equal(ours.length, real.length);
    const wrong = real.flatMap((r, i) => (r === ours[i] ? [] : [`${r}  !=  ${ours[i]}`]));
    assert.deepEqual(wrong.slice(0, 5), [], `${wrong.length} of ${real.length} differ`);
  });
}

test('an unknown zone falls back, an explicit undefined still means the school', () => {
  assert.equal(zoneOr('Mars/Base'), 'America/New_York');
  assert.equal(zoneOr(undefined), 'America/New_York');
  assert.equal(zoneOr('Asia/Jerusalem'), 'Asia/Jerusalem');
  const D = makeSchoolDate('Asia/Jerusalem'); const I = makeSchoolIntl('Asia/Jerusalem');
  const at = new D('2027-01-15T12:00:00Z');
  assert.equal(at.toLocaleTimeString('en-US', { timeZone: undefined, hour: 'numeric' }), '2 PM');
  assert.equal(at.toLocaleTimeString('en-US', { timeZone: 'UTC', hour: 'numeric' }), '12 PM');
  assert.equal(new I.DateTimeFormat('en-US', { hour: 'numeric' }).format(at), '2 PM');
  assert.equal(I.DateTimeFormat().resolvedOptions().timeZone, 'Asia/Jerusalem');
  assert.ok(new Date() instanceof D, 'a date made by the engine counts too');
});
