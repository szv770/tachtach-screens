/**
 * The chazan rotation as a printable calendar (one clean HTML page, turned into a PDF by the server).
 *
 * Pure (server + tests). The days come from `assignments()` in chazan.js, so the calendar shows exactly what TachTach
 * decided: who leads each davening, swaps, covers, days without a chazan. Nothing here invents a name.
 *
 *   calendarRange(spec, todayISO)  'this' | 'next' | 'next4' | 'YYYY-MM'  ->  { kind, from, to, gridFrom, gridTo, title, slug }
 *   chazanCalendarHtml({...})      ->  a complete HTML document (print CSS, landscape month grid or a 4-week table)
 */
import { addDays, dowOf, isISO, isRoshChodesh, TEFILOS, DAY_SHORT, DAY_NAMES } from './chazan.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const CALENDAR_SPEC = /^(this|next|next4|\d{4}-(0[1-9]|1[0-2]))$/;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const monthStart = (y, m) => `${y}-${String(m).padStart(2, '0')}-01`;
const lastOfMonth = (y, m) => addDays(m === 12 ? monthStart(y + 1, 1) : monthStart(y, m + 1), -1);

/** Which dates a request covers. Returns null for a spec it does not understand. */
export function calendarRange(spec, todayISO) {
  if (!CALENDAR_SPEC.test(String(spec || '')) || !isISO(todayISO)) return null;
  if (spec === 'next4') {
    const from = todayISO;
    const to = addDays(from, 27);
    return { kind: 'weeks', from, to, gridFrom: from, gridTo: to, title: 'The next 4 weeks', slug: `next-4-weeks-${from}` };
  }
  let [y, m] = todayISO.split('-').map(Number);
  if (spec === 'next') { m += 1; if (m > 12) { m = 1; y += 1; } }
  if (/^\d{4}-\d{2}$/.test(spec)) [y, m] = spec.split('-').map(Number);
  const from = monthStart(y, m);
  const to = lastOfMonth(y, m);
  return {
    kind: 'month', from, to,
    gridFrom: addDays(from, -dowOf(from)),        // the Sunday on or before the 1st
    gridTo: addDays(to, 6 - dowOf(to)),           // the Shabbos on or after the last day
    title: `${MONTHS[m - 1]} ${y}`, slug: `${y}-${String(m).padStart(2, '0')}`,
  };
}

let heFmt = null;
/** "15 Kislev" for a date (the Hebrew calendar in English letters). */
export function hebrewDateLabel(iso) {
  try {
    if (!heFmt) heFmt = new Intl.DateTimeFormat('en-u-ca-hebrew', { timeZone: 'UTC', day: 'numeric', month: 'long' });
    const [y, m, d] = iso.split('-').map(Number);
    return heFmt.format(new Date(Date.UTC(y, m - 1, d, 12)));
  } catch { return ''; }
}

const offText = (off) => (!off ? 'No chazan' : /^no chazan/i.test(off) ? esc(off) : `No chazan · ${esc(off)}`);
const SHORT = { Shacharis: 'Shach.', Mincha: 'Mincha', Maariv: 'Maariv' };
const MARK = { swap: '⇄', cover: '✱' };

/** One davening line: label + name (+ a small mark for a swap / cover; 'to be picked' when nobody is set yet). */
function slotLine(s, nameFor) {
  const name = s.id ? nameFor(s.id) : '';
  const who = name ? esc(name) : '<span class="tbd">to be picked</span>'; // the screen's own wording (ChazanSlide)
  const mark = MARK[s.how] ? `<span class="mark" title="${s.how === 'swap' ? 'swapped' : 'covering'}">${MARK[s.how]}</span>` : '';
  return `<div class="slot"><span class="tef">${SHORT[s.tefila] || esc(s.tefila)}</span><span class="who">${who}${mark}</span></div>`;
}

function dayCell(d, { inMonth, today, nameFor }) {
  const [, , dd] = d.date.split('-').map(Number);
  const rc = isRoshChodesh(d.date);
  const slots = d.slots || []; // every davening that runs, exactly as the screen lists them
  const classes = ['day', inMonth ? '' : 'out', d.date === today ? 'today' : '', d.dow === 6 ? 'shabbos' : ''].filter(Boolean).join(' ');
  const body = !inMonth ? '' : slots.length
    ? slots.map((s) => slotLine(s, nameFor)).join('')
    : `<div class="none">${offText(d.off)}</div>`;
  return `<td class="${classes}" data-date="${d.date}"><div class="top"><span class="num">${dd}</span><span class="heb">${esc(hebrewDateLabel(d.date))}${rc ? ' · Rosh Chodesh' : ''}</span></div>${body}</td>`;
}

const CSS = `
  @page { size: letter landscape; margin: 0.35in; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body { font-family: "Manrope", "Rubik", "Noto Sans", "DejaVu Sans", "Helvetica Neue", Arial, sans-serif; color: #1b1d22; background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .sheet { padding: 0; }
  header { display: flex; align-items: flex-end; justify-content: space-between; border-bottom: 2px solid #1b1d22; padding-bottom: 6px; margin-bottom: 8px; }
  .kicker { font-size: 9pt; letter-spacing: .14em; text-transform: uppercase; color: #6b6f78; font-weight: 700; }
  h1 { margin: 2px 0 0; font-size: 22pt; font-weight: 800; letter-spacing: -.01em; }
  .site { font-size: 10pt; color: #3a3d44; text-align: right; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; }
  th { font-size: 8pt; text-transform: uppercase; letter-spacing: .12em; color: #6b6f78; font-weight: 700; padding: 3px 4px; text-align: left; border-bottom: 1px solid #c9ccd2; }
  td.day { vertical-align: top; border: 1px solid #d9dce1; padding: 4px 5px 5px; overflow: hidden; }
  td.out { background: #f6f7f8; }
  td.out .num, td.out .heb { color: #b3b7be; }
  td.shabbos { background: #fbf8f1; }
  td.today { outline: 2px solid #1b1d22; outline-offset: -2px; }
  .top { display: flex; align-items: baseline; justify-content: space-between; gap: 4px; margin-bottom: 3px; }
  .num { font-size: 12pt; font-weight: 800; }
  .heb { font-size: 6.5pt; color: #6b6f78; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .slot { display: flex; align-items: baseline; gap: 5px; line-height: 1.25; margin-top: 2px; }
  .tef { flex: 0 0 auto; width: 4.7em; color: #7b7f88; font-weight: 700; font-size: 6pt; text-transform: uppercase; letter-spacing: .02em; }
  .who { flex: 1 1 auto; min-width: 0; font-weight: 700; font-size: 7.6pt; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .mark { margin-left: 3px; font-weight: 700; color: #8a6d1e; }
  .tbd { color: #9a9ea6; font-weight: 600; font-style: italic; }
  .none { font-size: 7.4pt; color: #9a9ea6; font-style: italic; margin-top: 4px; }
  table.list td { border-bottom: 1px solid #e3e5e9; padding: 5px 6px; font-size: 9.5pt; vertical-align: top; }
  table.list tr.shabbos td { background: #fbf8f1; }
  table.list tr.today td { font-weight: 700; }
  table.list .d { font-weight: 800; white-space: nowrap; }
  table.list .h { color: #6b6f78; font-size: 8.5pt; white-space: nowrap; }
  footer { margin-top: 8px; display: flex; justify-content: space-between; gap: 12px; font-size: 7.5pt; color: #6b6f78; }
  .actions { margin: 0 0 10px; }
  .actions button { font: inherit; font-size: 11pt; font-weight: 700; padding: 8px 16px; border-radius: 8px; border: 1px solid #1b1d22; background: #1b1d22; color: #fff; cursor: pointer; }
  .actions p { margin: 6px 0 0; font-size: 10pt; color: #3a3d44; }
  @media print { .actions { display: none; } }
`;

/**
 * The whole document.
 * @param {{ range, days, nameFor(id), siteName?, todayISO, madeOn (Date), lockedUntil? (ISO), printButton?, note? }} o
 */
export function chazanCalendarHtml(o) {
  const { range, days = [], nameFor = () => '', siteName = '', todayISO = '', madeOn = new Date(), lockedUntil = '', printButton = false, note = '' } = o;
  const madeText = madeOn.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  let body;
  if (range.kind === 'month') {
    const byDate = new Map(days.map((d) => [d.date, d]));
    const rows = [];
    for (let d = range.gridFrom; d <= range.gridTo; d = addDays(d, 7)) {
      const cells = [];
      for (let i = 0; i < 7; i++) {
        const iso = addDays(d, i);
        cells.push(dayCell(byDate.get(iso) || { date: iso, dow: i, slots: [], off: '' }, { inMonth: iso >= range.from && iso <= range.to, today: todayISO, nameFor }));
      }
      rows.push(`<tr>${cells.join('')}</tr>`);
    }
    // the rows share the page height: 5 weeks get taller cells than 6
    const tall = `<style>td.day{height:${rows.length >= 6 ? '1.04in' : rows.length === 5 ? '1.26in' : '1.55in'}}</style>`;
    body = `${tall}<table class="grid"><thead><tr>${DAY_SHORT.map((n) => `<th>${n}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`;
  } else {
    const used = TEFILOS.filter((t) => days.some((d) => (d.slots || []).some((x) => x.tefila === t))); // e.g. no Maariv column when Maariv has no chazan
    const cols = used.length ? used : TEFILOS;
    const head = `<tr><th style="width:15%">Date</th><th style="width:13%">Hebrew date</th>${cols.map((t) => `<th>${t}</th>`).join('')}</tr>`;
    const rows = days.filter((d) => d.date >= range.from && d.date <= range.to).map((d) => {
      const cls = [d.dow === 6 ? 'shabbos' : '', d.date === todayISO ? 'today' : ''].filter(Boolean).join(' ');
      const [, m, dd] = d.date.split('-').map(Number);
      const rc = isRoshChodesh(d.date) ? ' · Rosh Chodesh' : '';
      const cell = (t) => {
        const s = (d.slots || []).find((x) => x.tefila === t);
        if (!s) return '<td class="h">—</td>';
        const nm = s.id ? nameFor(s.id) : '';
        return `<td>${nm ? esc(nm) : '<span class="tbd">to be picked</span>'}${MARK[s.how] ? ` <span class="mark">${MARK[s.how]}</span>` : ''}</td>`;
      };
      const offRow = !(d.slots || []).length;
      return `<tr class="${cls}" data-date="${d.date}"><td class="d">${DAY_NAMES[d.dow]}, ${MONTHS[m - 1].slice(0, 3)} ${dd}</td><td class="h">${esc(hebrewDateLabel(d.date))}${rc}</td>${offRow ? `<td colspan="${cols.length}" class="h">${offText(d.off)}</td>` : cols.map(cell).join('')}</tr>`;
    }).join('');
    body = `<style>@page{size:letter portrait}</style><table class="list"><thead>${head}</thead><tbody>${rows}</tbody></table>`;
  }
  const lockText = isISO(lockedUntil) ? (() => { const [y, m, d] = lockedUntil.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }); })() : '';
  const legend = `⇄ swapped &nbsp;·&nbsp; ✱ covering for someone who is away${lockText ? ` &nbsp;·&nbsp; Days after ${esc(lockText)} are planned and can still change with swaps and away dates` : ''}`;
  const actions = printButton ? `<div class="actions"><button type="button" id="print">Print / Save as PDF</button>${note ? `<p>${esc(note)}</p>` : ''}</div><script>document.getElementById('print').addEventListener('click', function () { window.print(); });</script>` : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Chazan · ${esc(range.title)}</title><style>${CSS}</style></head>
<body><div class="sheet">${actions}
<header><div><div class="kicker">Chazan rotation</div><h1>${esc(range.title)}</h1></div><div class="site">${esc(siteName)}</div></header>
${body}
<footer><span>${legend}</span><span>Made by TachTach on ${esc(madeText)}</span></footer>
</div></body></html>`;
}
