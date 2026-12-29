/** Chabad.org does not answer while the Rambam site does: the builder stops instead of asking hundreds of times (real Pi, 2026-12-29: 444 of 661 failed). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, runFetch, packFromState } from '../src/server/packBuilder.js';

test('answers of the Rambam site do not hide that Chabad.org is silent', async () => {
  let asked = 0; const state = emptyState();
  const ctx = { getPage: async () => { asked++; return null; }, torahCalc: async () => ({ rambam1: { displayEn: 'Repentance 1', displayHe: 'א' } }) };
  const r = await runFetch({ from: '2027-01-01', to: '2027-03-31', sections: ['chumash', 'tanya', 'rambam1'], state, ctx, sleep: async () => {}, today: '2027-01-01' });
  assert.equal(r.status, 'blocked'); assert.equal(r.failed, 12); assert.ok(asked <= 36, `${asked} asked`);
});
test('Tehillim: only the days of Psalm 119 count as missing', () => {
  const state = emptyState(); for (const d of ['2027-01-04', '2027-01-05']) state.days[d] = { tehillim: { en: 'x', he: 'y' } };
  const { report } = packFromState(state, { from: '2027-01-01', to: '2027-01-31', sections: ['tehillim'] });
  assert.equal(report.sections.tehillim.of, 2); assert.equal(report.sections.tehillim.missing, 0);
});
