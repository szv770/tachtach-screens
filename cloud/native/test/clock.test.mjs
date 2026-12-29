/** Whatever the stick or phone thinks: a page of the cloud version lives in the time and zone of the school. A real Chrome in Jerusalem, seven minutes fast, for a school in New York. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { startCloud, madeUpSchool, tick } from './lib.mjs';

const chrome = ['/opt/pw-browsers/chromium', '/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/lib/chromium/chromium'].find((p) => fs.existsSync(p));
const skip = chrome ? false : 'no Chrome on this machine';
const MIN = 60_000; const OFF = 7 * MIN; const HOST = 'clock.test';

let cloud; let school; let admin; let browser; let at;
test.before(async () => {
  if (!chrome) return;
  cloud = await startCloud({ https: true }); const token = randomBytes(32).toString('hex');
  const slides = [{ id: 'z', type: 'ZMANIM', enabled: true, duration: 60, order: 0 }];
  school = await cloud.addSchool({ host: HOST, docs: { ...(await madeUpSchool({ adminToken: token })), 'slides.json': slides } });
  admin = school.browser({ jar: new Map([['__Host-tachtach_session', token]]) }); await admin.get('/api/state');
  at = `https://${HOST}:${(await cloud.mf.ready).port}`;
  browser = await createRequire(import.meta.url)('puppeteer-core').launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', `--host-resolver-rules=MAP ${HOST} 127.0.0.1, MAP * ~NOTFOUND`, '--ignore-certificate-errors', '--no-proxy-server', '--disable-background-networking', '--disable-component-update', '--no-first-run'] });
});
test.after(async () => { await browser?.close(); await cloud?.stop(); cloud?.remove(); });

/**
 * A TV of the school on a device that lies seven minutes ahead in Jerusalem. `moment`: what time it really is (null = now); then the school
 * itself says so too, by the one header the page learns it from. `silent`: the school does not answer.
 */
async function tv({ moment = null, path = '/screen', silent = false } = {}) {
  const page = await (await browser.createBrowserContext()).newPage(); page.problems = []; page.silent = silent;
  page.on('pageerror', (e) => page.problems.push(e.message)); page.on('console', (m) => { if (/Content Security/i.test(m.text())) page.problems.push(m.text()); });
  const pass = school.browser(); // the pairing of a TV, without the QR code: test/screens.test.mjs
  const { ticket } = await pair(); assert.equal((await pass.post('/tv/join', { ticket })).status, 200);
  await page.setCookie({ name: '__Host-tt_screen', value: pass.jar.get('__Host-tt_screen'), url: at, path: '/', secure: true, httpOnly: true });
  await page.emulateTimezone('Asia/Jerusalem'); await page.setViewport({ width: 1920, height: 1080 });
  const shift = moment === null ? 0 : moment - Date.now();
  await page.evaluateOnNewDocument((ms) => { const Real = Date; const now = () => Real.now() + ms; window.Date = class extends Real { constructor(...a) { super(...(a.length ? a : [now()])); } static now() { return now(); } }; }, shift + OFF);
  await page.setRequestInterception(true);
  page.on('request', async (r) => {
    if (!r.url().endsWith('/api/state')) return r.continue();
    if (page.silent) return undefined;
    if (moment === null) return r.continue();
    const a = await pass.get('/api/state'); return r.respond({ status: a.status, contentType: 'application/json', headers: { 'x-tt-now': String(Date.now() + shift), 'x-tt-zone': a.headers.get('x-tt-zone') }, body: a.text });
  });
  await page.goto(at + path, { waitUntil: 'domcontentloaded' }); return page;
}
let n = 0;
async function pair() {
  const r = await cloud.mf.dispatchFetch(`https://${HOST}/tv-line`, { headers: { upgrade: 'websocket', 'cf-connecting-ip': `198.51.100.${++n}`, origin: `https://${HOST}` } });
  const got = []; r.webSocket.accept(); r.webSocket.addEventListener('message', (e) => { if (e.data !== 'pong') got.push(JSON.parse(e.data)); });
  const wait = async (type) => { for (let i = 0; i < 300; i++) { const m = got.find((x) => x.type === type); if (m) return m; await tick(10); } throw new Error(`no ${type}`); };
  const { code, words } = await wait('code'); const a = await admin.post('/api/screens/connect', { code, words, name: `Made-up TV ${n}` }); assert.equal(a.status, 201, a.text); return wait('go');
}
const text = (page) => page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
const shows = (page, re, timeout = 20_000) => page.waitForFunction((s) => new RegExp(s, 'i').test(document.body.innerText.replace(/\s+/g, ' ')), { timeout, polling: 50 }, re.source).catch(async () => assert.fail(`${re} is not on the screen: ${(await text(page)).slice(0, 500)}`));
const wall = (page) => page.evaluate(() => { const d = new Date(); return { hm: `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`, day: `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`, zone: Intl.DateTimeFormat().resolvedOptions().timeZone, words: d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }), at: Date.now() }; });

for (const [name, moment, before, after] of [
  ['midnight', '2026-12-30T04:59:45Z', ['23:59', '2026-12-29', /11:59/, /Tuesday/], ['0:00', '2026-12-30', /12:00/, /Wednesday/]],
  ['the hour that is skipped in March', '2027-03-14T06:59:45Z', ['1:59', '2027-3-14', /1:59/, /March 14/], ['3:00', '2027-3-14', /3:00/, /March 14/]],
  ['the hour that comes twice in November', '2026-11-01T05:59:45Z', ['1:59', '2026-11-1', /1:59/, /November 1/], ['1:00', '2026-11-1', /1:00/, /November 1/]],
]) {
  test(`a TV with another zone and a wrong clock over ${name}: the hour and the day are the school's`, { skip, timeout: 60_000 }, async () => {
    const start = Date.now(); const page = await tv({ moment: Date.parse(moment) });
    await page.waitForFunction(() => document.querySelector('#root')?.innerText.length > 30, { timeout: 12_000 });
    if (Date.now() - start < 12_000) { const w = await wall(page); assert.deepEqual([w.hm, w.day, w.zone], [before[0], before[1], 'America/New_York']); await shows(page, before[2], 2000); }
    await tick(Math.max(0, 16_500 - (Date.now() - start)));
    const w = await wall(page); assert.deepEqual([w.hm, w.day], [after[0], after[1]]);
    await shows(page, after[2], 3000); await shows(page, after[3], 3000);
    assert.deepEqual(page.problems, []); await page.browserContext().close();
  });
}

test('started again before the school answers: zone and time are right at once, remembered; another zone in Settings arrives by itself', { skip, timeout: 90_000 }, async () => {
  const page = await tv(); await page.waitForFunction(() => document.querySelector('#root')?.innerText.length > 30, { timeout: 15_000 });
  assert.ok(Math.abs((await wall(page)).at - Date.now()) < 2500, 'seven minutes corrected');
  page.silent = true; await page.reload({ waitUntil: 'domcontentloaded' });
  const w = await wall(page); assert.equal(w.zone, 'America/New_York'); assert.ok(Math.abs(w.at - Date.now()) < 2500, 'still corrected, and nobody told it');
  page.silent = false; await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForFunction(() => document.querySelector('#root')?.innerText.length > 30, { timeout: 15_000 }); await tick(1500);
  const born = await page.evaluate(() => { window.stillHere = true; return true; }); assert.ok(born);
  const r = await admin.patch('/api/settings', { location: { zip: '00000', locationId: '00000', timezone: 'America/Los_Angeles' } }); assert.ok(r.status < 300, r.text);
  await page.waitForFunction(() => Intl.DateTimeFormat().resolvedOptions().timeZone === 'America/Los_Angeles', { timeout: 15_000, polling: 100 });
  const la = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit' }).format(Date.now()).replace(/ .*/, '');
  await shows(page, new RegExp(la.replace(/\d\d$/, '\\d\\d')), 35_000);
  await page.reload({ waitUntil: 'domcontentloaded' }); assert.equal((await wall(page)).zone, 'America/Los_Angeles');
  await admin.patch('/api/settings', { location: { zip: '00000', locationId: '00000', timezone: 'America/New_York' } });
  assert.deepEqual(page.problems, []); await page.browserContext().close();
});

test('the pages of the Pi know nothing of this', () => {
  for (const f of ['screen', 'admin']) assert.doesNotMatch(fs.readFileSync(new URL(`../../../dist/src/${f}/index.html`, import.meta.url), 'utf8'), /clock-|data-zone/);
});
