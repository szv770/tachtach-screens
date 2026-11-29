// "Who is chazan today, and a sleek calendar PDF": the rotation TachTach decides, as a printable month grid or a 4-week list.
// Pure builder + the real route (scratch data). The PDF itself is made by headless Chromium on the box; here TACHTACH_PDF=off
// checks the fallback (the same page with a Print button), and one test renders a real PDF when a browser is available.
import test from 'node:test';
import assert from 'node:assert/strict';

const { calendarRange, chazanCalendarHtml, hebrewDateLabel, CALENDAR_SPEC } = await import('../src/shared/chazanCalendar.js');

const slots = (s, m, a, how = {}) => [['Shacharis', s], ['Mincha', m], ['Maariv', a]].filter(([, id]) => id !== undefined).map(([tefila, id]) => ({ tefila, id, how: how[tefila] || (id ? 'rotation' : 'pick') }));
const NAMES = { a1: 'Moshe Cohen', b2: 'Dovid Levi', c3: 'Yossi <Katz>' };
const nameFor = (id) => NAMES[id] || '';

test('ranges: this month, next month (across the year end), the next 4 weeks, a chosen month; anything else is refused', () => {
  const nov = calendarRange('this', '2026-11-29');
  assert.deepEqual([nov.kind, nov.from, nov.to, nov.gridFrom, nov.gridTo, nov.title], ['month', '2026-11-01', '2026-11-30', '2026-11-01', '2026-12-05', 'November 2026']);
  const jan = calendarRange('next', '2026-12-15');
  assert.deepEqual([jan.from, jan.to, jan.title, jan.slug], ['2027-01-01', '2027-01-31', 'January 2027', '2027-01']);
  assert.equal(jan.gridFrom, '2026-12-27', 'the grid starts on the Sunday before the 1st');
  const four = calendarRange('next4', '2026-11-29');
  assert.deepEqual([four.kind, four.from, four.to], ['weeks', '2026-11-29', '2026-12-26']);
  const feb = calendarRange('2027-02', '2026-11-29');
  assert.deepEqual([feb.from, feb.to], ['2027-02-01', '2027-02-28']);
  for (const bad of ['', 'month', '2027-13', '2027-1', '27-02', '2027-02-01', '../x', 'this ']) assert.equal(calendarRange(bad, '2026-11-29'), null, bad);
  assert.ok(CALENDAR_SPEC.test('2030-12'));
  assert.equal(hebrewDateLabel('2026-12-06'), '26 Kislev');
});

test('month grid: names in the right cells, swaps / covers marked, days with no chazan said plainly, names escaped, today outlined', () => {
  const range = calendarRange('this', '2026-11-29');
  const days = [
    { date: '2026-11-29', dow: 0, off: '', slots: slots('a1', 'b2', 'c3', { Mincha: 'swap' }) },
    { date: '2026-11-30', dow: 1, off: '', slots: slots('b2', null, 'a1', { Maariv: 'cover' }) },
    { date: '2026-11-28', dow: 6, off: 'Shabbos', slots: [] },
  ];
  const html = chazanCalendarHtml({ range, days, nameFor, siteName: 'Mesivta Lobby', todayISO: '2026-11-29', madeOn: new Date('2026-11-29T12:00:00Z'), lockedUntil: '2026-12-01' });
  assert.match(html, /<h1>November 2026<\/h1>/);
  assert.match(html, /Mesivta Lobby/);
  assert.match(html, /Moshe Cohen/);
  assert.match(html, /Dovid Levi<span class="mark" title="swapped">⇄<\/span>/);
  assert.match(html, /Moshe Cohen<span class="mark" title="covering">✱<\/span>/);
  assert.match(html, /to be picked/);
  assert.match(html, /No chazan · Shabbos/);
  assert.match(html, /Yossi &lt;Katz&gt;/, 'names are escaped');
  assert.doesNotMatch(html, /Yossi <Katz>/);
  assert.match(html, /class="day today"/);
  assert.match(html, /Days after Tue, Dec 1 are planned/);
  assert.match(html, /@page \{ size: letter landscape/);
  assert.equal((html.match(/<tr>/g) || []).length, 1 + 5, 'header row + 5 week rows for November 2026');
  assert.doesNotMatch(html, /<script/, 'the PDF version has no script');
  assert.match(html, /Rosh Chodesh/, 'Rosh Chodesh Kislev (Nov 11 2026) is marked');
});

test('4-week list and the print-button fallback', () => {
  const range = calendarRange('next4', '2026-11-29');
  const days = [{ date: '2026-11-29', dow: 0, off: '', slots: slots('a1', 'b2', 'c3') }, { date: '2026-12-05', dow: 6, off: 'Shabbos', slots: [] }];
  const html = chazanCalendarHtml({ range, days, nameFor, todayISO: '2026-11-29', printButton: true, note: 'This box could not make the PDF itself.' });
  assert.match(html, /The next 4 weeks/);
  assert.match(html, /Sunday, Nov 29/);
  assert.match(html, /<td colspan="3" class="h">No chazan · Shabbos<\/td>/);
  assert.match(html, /size:letter portrait/);
  assert.match(html, /Print \/ Save as PDF/);
  assert.match(html, /could not make the PDF itself/);
  assert.match(html, /<script>/, 'the fallback page has its print button script (the route adds the CSP nonce)');
});

// ── the real route ───────────────────────────────────────────────────────────
process.env.TACHTACH_PDF = 'off';
const { startApp } = await import('./helpers/realApp.js');
const app = await startApp();
test.after(() => app.close());
const admin = await app.login('admin');
const full = await app.login('full');
const msgs = await app.login('messages');
const view = await app.login('view');
await app.storage.writeJSON('roster.json', { people: [{ id: 'p_moshe01', first: 'Moshe', last: 'Cohen', month: 'Kislev', day: 3 }, { id: 'p_dovid02', first: 'Dovid', last: 'Levi', month: 'Kislev', day: 4 }, { id: 'p_yossi03', first: 'Yossi', last: 'Katz', month: 'Kislev', day: 5 }] });
assert.equal((await admin.call('PUT', '/api/chazan/order', { addAll: true })).status, 200);

test('GET /api/chazan/calendar: the people who run the rotation get it; Messages only and View only do not; bad ranges are refused', async () => {
  const r = await full.get('/api/chazan/calendar?range=this&format=html');
  assert.equal(r.status, 200, r.text.slice(0, 200));
  assert.match(r.headers['content-type'], /text\/html/);
  assert.match(r.text, /Chazan rotation/);
  assert.match(r.text, /Moshe Cohen|Dovid Levi|Yossi Katz/, 'the names come from the Bochurim list');
  assert.match(r.text, /<script nonce="/, 'the print button script carries the page nonce');
  assert.equal(r.headers['cache-control'], 'no-store');
  assert.equal((await msgs.get('/api/chazan/calendar?range=this')).status, 403);
  assert.equal((await view.get('/api/chazan/calendar?range=this')).status, 403);
  for (const bad of ['range=lastyear', 'range=2026-13', 'range=1999-01', 'range=2099-01']) assert.equal((await admin.get(`/api/chazan/calendar?${bad}`)).status, 400, bad);
  assert.equal((await admin.get('/api/chazan/calendar?range=next4&format=html')).status, 200);
});

test('when this box cannot make a PDF it answers the print page instead of failing', async () => {
  const r = await admin.get('/api/chazan/calendar?range=next');
  assert.equal(r.status, 200);
  assert.match(r.headers['content-type'], /text\/html/);
  assert.match(r.text, /could not make the PDF itself/);
});

test('a real PDF when a browser is available (skipped otherwise)', async (t) => {
  const { findBrowserExecutable } = await import('../src/fetchers/browserFetch.js');
  if (!findBrowserExecutable()) return t.skip('no Chromium on this machine');
  delete process.env.TACHTACH_PDF;
  try {
    const r = await admin.get('/api/chazan/calendar?range=this');
    assert.equal(r.status, 200);
    assert.match(r.headers['content-type'], /application\/pdf/);
    assert.equal(r.buf.subarray(0, 5).toString(), '%PDF-');
    assert.match(r.headers['content-disposition'], /chazan-\d{4}-\d{2}\.pdf/);
  } finally { process.env.TACHTACH_PDF = 'off'; }
});
