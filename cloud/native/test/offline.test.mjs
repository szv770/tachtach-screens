/**
 * A paired TV whose internet goes away, in a real Chrome against the local cloud version: days without a connection, a power cut, a new
 * version meanwhile, a disconnect meanwhile, a full stick. Between the browser and the engine stands a small door that can be shut.
 * The page's clock is moved with a made-up shift (kept in localStorage, so it is still there after a reload). Skipped where there is no Chrome.
 */
process.env.TZ = 'America/New_York';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import https from 'node:https';
import tls from 'node:tls';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { startCloud, tick } from './lib.mjs';
const { calculatedDay } = await import('../../../src/shared/offlineDay.js');
const { localHebrewDate, localISO } = await import('../../../src/shared/localData.js');

const chrome = ['/opt/pw-browsers/chromium', '/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/lib/chromium/chromium'].find((p) => fs.existsSync(p));
let hasSsl = true; try { execFileSync('openssl', ['version'], { stdio: 'ignore' }); } catch { hasSsl = false; }
const skip = !chrome ? 'no Chrome on this machine' : !hasSsl ? 'no openssl on this machine' : false;
const H = 3600e3; const HOST = 'offline.test';
const spot = { name: 'Madeup', zip: '00000', lat: 25.7873, lon: -80.1564 }; const loc = { ...spot, timezone: 'America/New_York', elevation: 0, candleMinutes: null };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

/** The internet between the TV and the cloud. `net.shut`: nothing gets through, open connections break. Pictures it answers itself: `net.files`. */
async function internet() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-net-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', `/CN=${HOST}`, '-keyout', `${dir}/k`, '-out', `${dir}/c`], { stdio: 'ignore' });
  const net = { shut: false, to: 0, asks: [], files: new Map(), wrong: null }; const sockets = new Set();
  const server = https.createServer({ key: fs.readFileSync(`${dir}/k`), cert: fs.readFileSync(`${dir}/c`) }, (req, res) => {
    const p = req.url.split('?')[0]; net.asks.push(p);
    if (net.wrong) { res.writeHead(net.wrong).end('made-up trouble'); return; }
    if (net.files.has(p)) { res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' }).end(net.files.get(p)); return; }
    if (p.startsWith('/uploads/')) { res.writeHead(404).end(); return; }
    const up = https.request({ port: net.to, host: '127.0.0.1', method: req.method, path: req.url, headers: req.headers, rejectUnauthorized: false }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    up.on('error', () => res.destroy()); req.pipe(up);
  });
  server.on('upgrade', (req, a, head) => {
    const b = tls.connect({ port: net.to, host: '127.0.0.1', rejectUnauthorized: false }, () => { b.write(`${req.method} ${req.url} HTTP/1.1\r\n${req.rawHeaders.reduce((t, h, i) => t + (i % 2 ? `${h}\r\n` : `${h}: `), '')}\r\n`); b.write(head); a.pipe(b).pipe(a); });
    for (const [x, y] of [[a, b], [b, a]]) { x.on('error', () => y.destroy()); x.on('close', () => y.destroy()); }
  });
  server.on('connection', (s) => { if (net.shut) { s.destroy(); return; } sockets.add(s); s.on('error', () => {}); s.on('close', () => sockets.delete(s)); });
  server.on('tlsClientError', () => {});
  await new Promise((f) => server.listen(0, '127.0.0.1', f));
  net.port = server.address().port; net.close = () => { net.shut = true; for (const s of sockets) s.destroy(); }; net.open = () => { net.shut = false; };
  net.stop = () => { net.close(); server.close(); fs.rmSync(dir, { recursive: true, force: true }); };
  return net;
}

const text = (id, titleEn, o = {}) => ({ id, type: 'TEXT_SLIDE', titleEn, duration: 2, enabled: true, ...o });
function docs() {
  const day = localISO(new Date()); const next = localISO(new Date(Date.now() + 24 * H)); const t = new Date().toISOString(); const secret = randomBytes(32).toString('base64url');
  return { pass: `0123456789abcdef.${secret}`, all: {
    'settings.json': { location: { zip: '00000', locationId: '00000', timezone: 'America/New_York', lat: spot.lat, lon: spot.lon }, limudimItems: { tehillim: false } },
    'screens.json': { version: 1, screens: [{ id: '0123456789abcdef', name: 'Hallway', hash: createHash('sha256').update(secret).digest('hex'), ticket: null, by: null, joinedAt: t }] },
    'slides.json': [text('a', 'Everyday words'), text('b', 'Other words'), { id: 'l', type: 'LIMUDIM', duration: 2, enabled: true }, { id: 'w', type: 'WEB_PAGE', label: 'Site', embedUrl: 'https://made-up.test/', duration: 2, enabled: true }, { id: 'i', type: 'IMAGE_SLIDE', imageUrl: '/uploads/made-up.png', duration: 2, enabled: true, hideOnShabbos: true }],
    'cache.json': {
      zmanim: { today: calculatedDay(day, loc), tomorrow: calculatedDay(next, loc), fetchedAt: t }, hebrewDate: { ...localHebrewDate(day), forDate: day, fetchedAt: t }, weather: { location: spot, current: { temp: 71, code: 0, isDay: true }, today: {}, fetchedAt: t },
      limudim: { chumash: 'Madeup portion of today', chumashHe: '', fetchedAt: t },
    },
  } };
}
const TV = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tt-tv-'));

/** A TV with a pass, shown and with its copy made. `power()` = pull the plug and put it back: the same browser folder, a new process. */
async function setUp(o = {}) {
  const d = docs(); o.change?.(d.all); const net = await internet(); net.files.set('/uploads/made-up.png', PNG);
  const cloud = await startCloud({ https: true }); const school = await cloud.addSchool({ host: HOST, docs: d.all }); net.to = Number((await cloud.mf.ready).port);
  const at = `https://${HOST}:${net.port}`; const dir = TV(); const s = { cloud, school, net, at, errors: [], said: [] };
  const start = async () => {
    s.browser = await createRequire(import.meta.url)('puppeteer-core').launch({ executablePath: chrome, headless: true, userDataDir: dir, env: { ...process.env, TZ: 'America/New_York' }, args: ['--no-sandbox', `--host-resolver-rules=MAP ${HOST} 127.0.0.1, MAP * ~NOTFOUND`, '--ignore-certificate-errors', '--no-proxy-server', '--disable-background-networking', '--disable-component-update', '--no-first-run'] });
    const page = s.tv = await s.browser.newPage(); await page.setViewport({ width: 1920, height: 1080 }); page.on('pageerror', (e) => s.errors.push(e.message)); page.on('console', (m) => s.said.push(m.text()));
    await page.evaluateOnNewDocument(() => { // only the wall clock; timers and performance.now() stay real
      const Real = Date; let ms = 0; try { ms = Number(localStorage.getItem('made-up-shift')) || 0; } catch { /* an error page */ }
      window.__shift = (x) => { ms = x; localStorage.setItem('made-up-shift', String(x)); };
      const now = () => Real.now() + ms; window.Date = class extends Real { constructor(...a) { super(...(a.length ? a : [now()])); } static now() { return now(); } };
    });
    return page;
  };
  s.power = async () => { await s.browser.close(); return start(); };
  s.stop = async () => { await s.browser?.close().catch(() => {}); net.stop(); await s.cloud.stop(); cloud.remove(); fs.rmSync(dir, { recursive: true, force: true }); };
  s.shift = (ms) => s.tv.evaluate((x) => window.__shift(x), ms);
  s.boxes = () => s.tv.evaluate(async () => Object.fromEntries(await Promise.all((await caches.keys()).map(async (n) => [n, (await (await caches.open(n)).keys()).map((r) => new URL(r.url).pathname)]))));
  s.ready = (build) => s.tv.waitForFunction(async (b) => { b ||= document.documentElement.dataset.build; const n = `tt-tv-app-${b}`; return await caches.has(n) && !!(await (await caches.open(n)).match('/__done')) && !!(await (await caches.open('tt-tv-data')).match('/__stamp')); }, { timeout: 30_000, polling: 200 }, build ?? null);
  /** Every text the rotation shows in `ms`, and what the page says all the time. */
  s.watch = async (ms) => { const seen = new Set(); for (const end = Date.now() + ms; Date.now() < end; await tick(150)) for (const l of (await s.tv.evaluate(() => document.body.innerText)).split('\n')) if (l.trim()) seen.add(l.trim().toLowerCase()); return [...seen].join('\n'); };
  s.shows = (words, timeout = 15_000) => s.tv.waitForFunction((w) => document.body.innerText.toLowerCase().includes(w), { timeout, polling: 50 }, words.toLowerCase());
  try {
    await start(); await s.browser.setCookie?.({ name: '__Host-tt_screen', value: d.pass, domain: HOST, path: '/', secure: true, httpOnly: true, expires: Date.now() / 1000 + 9e6 });
    await s.tv.goto(`${at}/tv`, { waitUntil: 'load' }); assert.match(s.tv.url(), /\/screen$/); await s.shows('Everyday words'); await s.ready();
  } catch (e) { e.message += ` | ${JSON.stringify(await s.boxes().catch(String))} | ${s.said.slice(-8).join(' / ')} | ${net.asks.slice(-12)}`; await s.stop(); throw e; }
  return s;
}
/** As the admin's Disconnect leaves it (that button itself: screens.test.mjs, browser.test.mjs); after a nap, so that the app reads the list again. */
const disconnect = async (school) => { await school.probe('save', { name: 'screens.json', json: JSON.stringify({ version: 1, screens: [] }) }); await school.nap(); };
const sign = (tv) => tv.evaluate(() => document.querySelector('[data-testid=offline-sign]')?.innerText ?? null);

test('26 hours without internet, a reload, a power cut, Shabbos, and back', { skip, timeout: 170_000 }, async (t) => {
  const s = await setUp(); const { net } = s; const shot = async (name) => { if (process.env.TT_SHOTS) await s.tv.screenshot({ path: `${process.env.TT_SHOTS}/${name}.png` }); };
  try {
    // What lies on the stick: the program, the answers, the picture. Never the private link, not even when the page asks for it.
    await s.tv.evaluate(() => fetch('/api/screen/video-link').then((r) => r.text()));
    await s.tv.waitForFunction(async () => !!(await (await caches.open('tt-tv-media')).match('/uploads/made-up.png')), { timeout: 15_000, polling: 200 });
    const boxes = await s.boxes(); assert.equal(Object.keys(boxes).filter((n) => n.startsWith('tt-tv-app-')).length, 1);
    assert.deepEqual(boxes['tt-tv-data'].sort(), ['/__stamp', '/api/kiddush-levana/shown', '/api/state']); assert.doesNotMatch(JSON.stringify(boxes), /video|admin/);
    t.diagnostic(`bytes the browser counts for this TV: ${await s.tv.evaluate(async () => (await navigator.storage.estimate()).usage)}`);
    let seen = await s.watch(11_000); for (const w of ['everyday words', 'other words', 'madeup portion of today', '71°']) assert.ok(seen.includes(w), `online: ${w}`);

    net.close(); await tick(1000); await s.shift(26 * H); await tick(1500);
    seen = await s.watch(9000); assert.ok(seen.includes('everyday words') && seen.includes('other words'), seen); assert.ok(!seen.includes('madeup portion'), 'yesterday\'s study is not today\'s'); assert.ok(!seen.includes('71°'));
    const day = new Date(Date.now() + 26 * H); const he = localHebrewDate(localISO(day)); assert.ok(seen.includes(String(he.hebrew).split(' ')[0].toLowerCase()), `the Hebrew date of tomorrow (${he.hebrew}): ${seen}`);
    assert.match(await sign(s.tv), /^Last updated \w+day, \d+:\d\d [AP]M$/); assert.ok(!seen.includes('disconnected')); await shot('offline-26h');

    await s.tv.reload({ waitUntil: 'load' }); await s.shows('Everyday words'); assert.match(s.tv.url(), /\/screen$/); assert.match(await sign(s.tv), /^Last updated/);
    assert.ok(await s.tv.evaluate(() => [...document.images].length >= 0 && document.fonts.check('20px "Manrope Variable"')), 'its fonts are there');
    await s.tv.waitForFunction(() => [...document.images].some((i) => i.src.endsWith('/uploads/made-up.png') && i.naturalWidth > 0), { timeout: 15_000, polling: 50 });

    const again = await s.power(); await again.goto(`${s.at}/tv`, { waitUntil: 'load' }); await s.shows('Everyday words', 20_000); assert.match(again.url(), /\/screen$/, 'the address the stick opens leads to the screen');

    const sat = new Date(); sat.setDate(sat.getDate() + ((6 - sat.getDay() + 7) % 7 || 7)); sat.setHours(12, 0, 0, 0); const late = new Date(sat); late.setHours(23, 0);
    await s.shift(sat - Date.now()); await tick(5000); /* the slide that was on ends first */ const pictures = async (ms) => { let n = 0; for (const end = Date.now() + ms; Date.now() < end; await tick(150)) n += await s.tv.evaluate(() => [...document.images].filter((i) => i.src.endsWith('/uploads/made-up.png')).length); return n; };
    assert.equal(await pictures(8000), 0, 'a page that is hidden on Shabbos'); await s.shows('Everyday words');
    await s.shift(late - Date.now()); await tick(1500); assert.ok(await pictures(9000) > 0, 'and it is back at night');

    // A clock that was reset by the power cut: no time, no date, nothing that moves, until somebody says what time it is.
    await s.shift(-3 * 24 * H); await s.power(); await s.tv.goto(`${s.at}/tv`, { waitUntil: 'load' }); await s.tv.waitForSelector('[data-testid=no-time]', { timeout: 15_000 }); await shot('offline-no-time');
    assert.doesNotMatch(await s.tv.evaluate(() => document.body.innerText), /\d/);
    net.open(); await s.shows('Everyday words', 40_000); await s.shift(0); await s.tv.reload({ waitUntil: 'load' }); await s.shows('Madeup portion of today'); assert.equal(await sign(s.tv), null);
    assert.deepEqual(s.errors, []);
  } finally { await s.stop(); }
});

test('trouble that is not "no internet": a server error is, a refusal is not; the admin\'s worker and a preview do not mix with it', { skip, timeout: 90_000 }, async () => {
  const s = await setUp(); const { net } = s;
  try {
    net.wrong = 503; const r = await s.tv.reload({ waitUntil: 'load' }); assert.equal(r.status(), 200); await s.shows('Everyday words');
    net.wrong = null; await tick(200);
    // the admin's own worker beside it, and a preview (a frame in the admin): it gets neither the page nor the state from the copy
    const scopes = await s.tv.evaluate(async () => { await navigator.serviceWorker.register('/sw.js', { scope: '/admin/' }); return (await navigator.serviceWorker.getRegistrations()).map((x) => `${new URL(x.scope).pathname} ${new URL((x.active || x.waiting || x.installing).scriptURL).pathname}`).sort(); });
    assert.deepEqual(scopes, ['/admin/ /sw.js', '/screen /tv-sw.js', '/tv /tv-sw.js']);
    net.close(); const p = await s.browser.newPage(); await assert.rejects(p.goto(`${s.at}/screen?preview=true`), /ERR_/); await assert.rejects(p.goto(`${s.at}/live/word`), /ERR_/);
    await p.goto(`${s.at}/admin/`).catch(() => {}); assert.match(await p.evaluate(() => document.body.innerText), /Can't reach|no internet/i, 'the admin has its own page for this'); await p.close();
    net.open(); net.wrong = 404; const no = await s.tv.goto(`${s.at}/screen`, { waitUntil: 'load' }); assert.equal(no.status(), 404, 'a refusal is shown as it is');
    net.wrong = null; await s.tv.goto(`${s.at}/screen`, { waitUntil: 'load' }); await s.shows('Everyday words');
  } finally { await s.stop(); }
});

test('disconnected in the admin while it had no internet: the copy is wiped when it is reached again', { skip, timeout: 90_000 }, async () => {
  const s = await setUp(); const { net, school } = s;
  const gone = async () => { await s.tv.waitForFunction(() => location.pathname === '/tv', { timeout: 45_000, polling: 200 }); await tick(1500); assert.deepEqual(Object.keys(await s.boxes()), []); assert.deepEqual(await s.tv.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length), 0); };
  try {
    // a TV that stood on the whole time
    net.close(); await tick(500); await disconnect(school); await tick(1500); await s.shows('Everyday words'); net.open();
    await gone(); net.close(); await assert.rejects(s.tv.goto(`${s.at}/screen`), /ERR_/, 'nothing to show any more');
  } finally { await s.stop(); }
});
test('disconnected while its plug was out: the first page it opens says so', { skip, timeout: 90_000 }, async () => {
  const s = await setUp();
  try {
    await s.browser.close(); await disconnect(s.school); await s.power();
    await s.tv.goto(`${s.at}/tv`, { waitUntil: 'load' }); assert.match(s.tv.url(), /\/tv$/); await tick(1500); assert.deepEqual(Object.keys(await s.boxes()), []);
    s.net.close(); await assert.rejects(s.tv.goto(`${s.at}/screen`), /ERR_/);
  } finally { await s.stop(); }
});
