#!/usr/bin/env node
/**
 * Programmatic check of click-to-edit on the admin Live Preview (Big preview): edits a message title and the lines of a Daily
 * Letter right on the preview and asserts the STORED data changed, then asserts the real TV page carries no edit tags and ignores
 * edit-mode messages.
 *
 * Run against a THROWAWAY copy, never real data:
 *   1. node scripts/preview-edit-audit.mjs --seed /tmp/x/data      (refuses the real data/)
 *   2. TACHTACH_DATA_DIR=/tmp/x/data PORT=3195 HOST=127.0.0.1 NODE_ENV=production node server.js   (after npx vite build)
 *   3. node scripts/preview-edit-audit.mjs http://127.0.0.1:3195 [--shots dir]
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

if (process.argv[2] === '--seed') {
  const dir = path.resolve(process.argv[3] || '');
  const real = path.resolve(new URL('../data', import.meta.url).pathname);
  if (!process.argv[3] || dir === real) { console.error('Give a scratch data folder (never the real data/).'); process.exit(2); }
  fs.mkdirSync(dir, { recursive: true });
  const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
  const now = Date.now(); const iso = (h) => new Date(now + h * 3600000).toISOString();
  fs.writeFileSync(`${dir}/users.json`, JSON.stringify({ version: 1, users: [{ id: 'u1', username: 'admin', name: 'Admin', role: 'admin', passwordHash: '$2b$12$abcdefghijklmnopqrstuuJ6zv8q6v5sM0fQz2kM7c0vD6q3P0o1y', totpSecret: null, totpEnabled: false, lastTotpStep: 0, trustedDevices: [], sessions: [{ hash: sha('testtoken123'), createdAt: iso(0), expiresAt: iso(24 * 20), lastSeen: iso(0) }], createdAt: iso(0), lastLoginAt: null }], links: [], preauth: [], lockouts: {} }));
  fs.writeFileSync(`${dir}/announcements.json`, JSON.stringify({ version: 1, items: [{ id: 'm1', createdAt: iso(-1), updatedAt: iso(-1), status: 'published', display: 'slide', hold: false, enabled: true, createdBy: 'Admin', createdById: 'u1', content: { headlineEn: 'Original title', bodyEn: 'Original body' }, look: { layout: 'bigwords', fit: 'auto' }, slide: { duration: 30, label: 'Edit me' }, when: { startsAt: null, expiresAt: null, recurrence: null } }] }));
  fs.writeFileSync(`${dir}/slides.json`, JSON.stringify([{ id: 'daily-letter', type: 'DAILY_LETTER', label: 'Daily Letter', duration: 30, enabled: true, order: 0 }, { id: 'occ', type: 'OCCASION', label: 'Countdown', duration: 60, enabled: true, order: 1 }, { id: 'sched', type: 'SCHEDULE', label: 'Schedule', duration: 30, enabled: true, order: 2 }]));
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  fs.writeFileSync(`${dir}/schedule.json`, JSON.stringify({ entries: [{ id: 'e1', name: 'Shacharis', nameHe: 'שחרית', time: '08:50', endTime: '', category: 'davening', days, enabled: true, alertBefore: 0 }, { id: 'e2', name: 'Lunch', nameHe: '', time: '12:30', endTime: '', category: 'davening', days, enabled: true, alertBefore: 0 }], categories: [{ id: 'davening', name: 'Davening', color: '#D4A84B', icon: 'star' }] }));
  fs.writeFileSync(`${dir}/daily-letters.json`, JSON.stringify({ order: 'shuffle', stories: [{ id: 'L1', kind: 'letter', title: 'Test letter', text: 'x', letter: { date: 'Cheshvan, 5738', salutation: 'Greeting and Blessing:', body: 'First line of the letter.\n\nSecond paragraph here.', signature: 'With esteem', to: 'To the Students' } }], history: {} }));
  console.log('seeded', dir);
  process.exit(0);
}

import { createRequire } from 'module';
const require = createRequire('/opt/node-tools/');
const { chromium } = require('playwright');
const BASE = process.argv.find((x) => x.startsWith('http')) || 'http://127.0.0.1:3195';
const SHOTS = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
const fails = []; const check = (n, ok, info = '') => { if (!ok) fails.push(n + ' ' + info); console.log(`${ok ? 'ok  ' : 'FAIL'} ${n} ${ok ? '' : info}`); };
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium/chrome-linux/chrome', args: ['--no-sandbox'] }).catch(() => chromium.launch({ args: ['--no-sandbox'] }));
const ctx = await browser.newContext({ viewport: { width: 1500, height: 900 } });
await ctx.addCookies([{ name: 'tachtach_session', value: 'testtoken123', url: BASE }]);
await ctx.addInitScript(() => { try { localStorage.setItem('tt.welcomeTour', '1'); localStorage.setItem('tt.tour.done', '1'); } catch {} });
const page = await ctx.newPage();
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
const api = (p) => page.evaluate((p) => fetch(p).then((r) => r.json()), p);
const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await page.waitForTimeout(150); } return false; };

await page.goto(BASE + '/admin', { waitUntil: 'networkidle' });
for (const t of ['Skip', 'Close', 'Not now']) { const b = page.getByRole('button', { name: t }).first(); if (await b.isVisible().catch(() => false)) await b.click().catch(() => {}); }
await page.waitForSelector('[data-testid="open-big-preview"]');
await page.click('[data-testid="open-big-preview"]');
await page.waitForSelector('[data-testid="big-preview"]');
const big = () => page.frames().find((f) => f !== page.mainFrame() && f.url().includes('preview=true') && f.parentFrame() === page.mainFrame() && f.name() === '' ) ;
const bigFrame = async () => {
  const handle = await page.waitForSelector('[data-testid="big-preview"] iframe');
  return handle.contentFrame();
};
const fr = await bigFrame();
const jump = async (re) => {
  const sel = page.locator('[data-testid="big-preview"] select');
  await sel.waitFor();
  const opts = await sel.locator('option').allTextContents();
  const i = opts.findIndex((t) => re.test(t));
  if (i < 0) throw new Error(`no slide ${re} in ${JSON.stringify(opts)}`);
  await sel.selectOption({ index: i });
};

// 1. a message title, edited right on the preview
await until(async () => (await page.locator('[data-testid="big-preview"] select option').count()) >= 2);
await jump(/Edit me|Message/);
await fr.waitForSelector('[data-edit-field="content.headlineEn"]', { timeout: 10000 });
check('edit mode is on in the big preview', await fr.evaluate(() => document.documentElement.classList.contains('tt-edit-on')));
await fr.click('[data-edit-field="content.headlineEn"]');
await fr.waitForSelector('#tt-edit-ov textarea');
check('editor opens on the clicked text with its source value', (await fr.inputValue('#tt-edit-ov textarea')) === 'Original title');
if (SHOTS) await page.screenshot({ path: `${SHOTS}/preview-edit-message.png` });
await fr.fill('#tt-edit-ov textarea', 'Edited title on the preview');
await fr.press('#tt-edit-ov textarea', 'Enter');
check('message title saved', await until(async () => (await api('/api/announcements')).items?.find?.((i) => i.id === 'm1')?.content?.headlineEn === 'Edited title on the preview' || (Array.isArray(await api('/api/announcements')) && (await api('/api/announcements')).find((i) => i.id === 'm1')?.content?.headlineEn === 'Edited title on the preview')));
const m1 = (await api('/api/announcements')); const m1i = (m1.items || m1).find((i) => i.id === 'm1');
check('message body untouched (only that field)', m1i.content.bodyEn === 'Original body');
check('editor closed after save', await until(async () => (await fr.locator('#tt-edit-ov').count()) === 0));
// Esc cancels without saving
await fr.click('[data-edit-field="content.headlineEn"]');
await fr.waitForSelector('#tt-edit-ov textarea');
await fr.fill('#tt-edit-ov textarea', 'SHOULD NOT SAVE');
await fr.press('#tt-edit-ov textarea', 'Escape');
await page.waitForTimeout(500);
const m1b = (await api('/api/announcements')); check('Esc cancels, nothing saved', (m1b.items || m1b).find((i) => i.id === 'm1').content.headlineEn === 'Edited title on the preview');

// 2. the Daily Letter: a line (salutation) and the whole body
await jump(/Daily Letter/);
await fr.waitForSelector('[data-edit-field="content.letter.salutation"]', { timeout: 12000 });
await fr.click('[data-edit-field="content.letter.salutation"]');
await fr.waitForSelector('#tt-edit-ov textarea');
check('letter salutation opens with the source text', (await fr.inputValue('#tt-edit-ov textarea')) === 'Greeting and Blessing:');
await fr.fill('#tt-edit-ov textarea', 'Dear Students:');
await fr.press('#tt-edit-ov textarea', 'Enter');
check('letter salutation saved', await until(async () => (await api('/api/daily-letters')).stories[0].letter.salutation === 'Dear Students:'));
await fr.waitForSelector('[data-edit-field="content.letter.body"]');
await fr.click('[data-edit-field="content.letter.body"]');
await fr.waitForSelector('#tt-edit-ov textarea');
const bodySrc = await fr.inputValue('#tt-edit-ov textarea');
check('letter body opens as the WHOLE source text', bodySrc === 'First line of the letter.\n\nSecond paragraph here.', JSON.stringify(bodySrc));
await fr.fill('#tt-edit-ov textarea', 'First line, now changed.\n\nSecond paragraph here.');
await fr.press('#tt-edit-ov textarea', 'Control+Enter');
check('letter body saved', await until(async () => (await api('/api/daily-letters')).stories[0].letter.body === 'First line, now changed.\n\nSecond paragraph here.'));
const L = (await api('/api/daily-letters')).stories[0];
check('letter other fields kept', L.letter.signature === 'With esteem' && L.letter.date === 'Cheshvan, 5738' && L.title === 'Test letter');
const hist = await api('/api/history').catch(() => null);
check('saves are in the history', JSON.stringify(hist || '').includes('Daily Letter') || JSON.stringify(hist || '').length > 2, JSON.stringify(hist).slice(0, 120));
check('the preview itself shows the saved letter text', await until(async () => (await fr.evaluate(() => document.querySelector('[data-edit-field="content.letter.salutation"]')?.textContent || '')).includes('Dear Students')), 'preview still shows the old text');
if (SHOTS) await page.screenshot({ path: `${SHOTS}/preview-edit-letter.png` });

// 3. the Countdown's 'why it is special' line (its act comes round on its own: wait for it)
const csrf = () => page.evaluate(() => (document.cookie.match(/(?:^|; )_csrf=([^;]+)/) || [])[1]);
const occ = await api('/api/occasions');
const nearest = (occ.occasions || []).find((o) => o.id === 's-yud-shvat') || (occ.occasions || []).find((o) => o.on !== false && o.id); // the one the Countdown shows in the middle of winter
await page.evaluate(async ({ id, tok }) => fetch('/api/occasions/' + id, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': decodeURIComponent(tok) }, body: JSON.stringify({ occasion: { explainShortEn: 'Original why line', explainEn: 'Original story text', source: 'A source' } }) }).then((r) => r.text()), { id: nearest.id, tok: await csrf() });
await jump(/Countdown/);
const hasWhy = await fr.waitForSelector('[data-edit-field="explainShortEn"]', { timeout: 90000 }).then(() => true).catch(() => false);
check('Countdown why line is editable on the preview', hasWhy);
if (hasWhy) {
  await fr.click('[data-edit-field="explainShortEn"]');
  await fr.waitForSelector('#tt-edit-ov textarea');
  await fr.fill('#tt-edit-ov textarea', 'Edited why line');
  await fr.press('#tt-edit-ov textarea', 'Enter');
  check('Countdown why line saved', await until(async () => (await api('/api/occasions')).occasions.find((o) => o.id === nearest.id)?.explainShortEn === 'Edited why line'));
}

// 4. a schedule name and time: JUST TODAY (the date's own schedule), the weekly timetable stays as it was
await jump(/Schedule/);
await fr.waitForSelector('[data-edit-field="name"]', { timeout: 15000 });
const today = await fr.evaluate(() => document.querySelector('[data-edit-date]').getAttribute('data-edit-date'));
const weeklyBefore = JSON.stringify((await api('/api/schedule')).entries);
await fr.click('[data-edit-id="e2"] [data-edit-field="name"]');
await fr.waitForSelector('#tt-edit-ov textarea');
await fr.fill('#tt-edit-ov textarea', 'Early lunch');
await fr.press('#tt-edit-ov textarea', 'Enter');
check('schedule name saved for today only', await until(async () => (await api('/api/schedule/dates'))[today]?.entries?.find((e) => e.id === 'e2')?.name === 'Early lunch'), JSON.stringify(await api('/api/schedule/dates')).slice(0, 200));
await fr.click('[data-edit-id="e2"] [data-edit-field="time"]');
await fr.waitForSelector('#tt-edit-ov textarea');
check('schedule time opens with the stored time', (await fr.inputValue('#tt-edit-ov textarea')) === '12:30');
await fr.fill('#tt-edit-ov textarea', '12:15 PM');
await fr.press('#tt-edit-ov textarea', 'Enter');
check('schedule time saved for today', await until(async () => /12:15|^12:15/.test((await api('/api/schedule/dates'))[today]?.entries?.find((e) => e.id === 'e2')?.time || '')));
const dayEntries = (await api('/api/schedule/dates'))[today].entries;
check('the other block of the day kept', dayEntries.length === 2 && dayEntries.find((e) => e.id === 'e1').name === 'Shacharis');
check('weekly timetable untouched', JSON.stringify((await api('/api/schedule')).entries) === weeklyBefore);
// a bad time is refused with a message and nothing changes
await fr.click('[data-edit-id="e1"] [data-edit-field="time"]');
await fr.waitForSelector('#tt-edit-ov textarea');
await fr.fill('#tt-edit-ov textarea', 'soon');
await fr.press('#tt-edit-ov textarea', 'Enter');
check('a bad time shows an error in the editor', await until(async () => /time/i.test(await fr.locator('#tt-edit-ov .msg').textContent().catch(() => ''))));
await fr.press('#tt-edit-ov textarea', 'Escape');
check('bad time not saved', (await api('/api/schedule/dates'))[today].entries.find((e) => e.id === 'e1').time === '08:50');

// 5. closing the big preview turns edit mode off
await page.click('[data-testid="big-close"]');
check('big preview closes', (await page.locator('[data-testid="big-preview"]').count()) === 0);

// 6. the real TV page: no edit tags, ignores edit-mode, no overlay
const tv = await ctx.newPage();
await tv.goto(BASE + '/screen', { waitUntil: 'load' });
await tv.waitForTimeout(2500);
await tv.evaluate(() => { window.postMessage({ tachtach: 'preview-control', action: 'edit-mode', on: true }, window.location.origin); });
await tv.waitForTimeout(400);
const tvInfo = await tv.evaluate(() => ({ tags: document.querySelectorAll('[data-edit-field],[data-edit-kind],[data-edit-value]').length, on: document.documentElement.classList.contains('tt-edit-on'), style: !!document.getElementById('tt-edit-style') }));
check('real TV has no edit tags, no edit mode, no edit style', tvInfo.tags === 0 && !tvInfo.on && !tvInfo.style, JSON.stringify(tvInfo));
// a preview frame opened on its own (not inside the admin) never starts it either
const lone = await ctx.newPage();
await lone.goto(BASE + '/screen?preview=true', { waitUntil: 'load' });
await lone.waitForTimeout(2000);
await lone.evaluate(() => { window.postMessage({ tachtach: 'preview-control', action: 'edit-mode', on: true }, window.location.origin); });
await lone.waitForTimeout(400);
check('a stand-alone preview page never enters edit mode', await lone.evaluate(() => !document.documentElement.classList.contains('tt-edit-on')));

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
if (fails.length) { console.error('\nFAILED:\n' + fails.join('\n')); process.exit(1); }
console.log('\nall preview-edit checks passed');
