/** The real admin page in a real Chrome against the local cloud version: sign in, press a button that saves, look again after a nap. Skipped where there is no Chrome. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { startCloud, madeUpSchool, tick, PASSWORD } from './lib.mjs';

const chrome = ['/opt/pw-browsers/chromium', '/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/lib/chromium/chromium'].find((p) => fs.existsSync(p));

const launch = (host) => createRequire(import.meta.url)('puppeteer-core').launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', `--host-resolver-rules=MAP ${host} 127.0.0.1, MAP * ~NOTFOUND`, '--ignore-certificate-errors', '--no-proxy-server', '--disable-background-networking', '--disable-component-update', '--no-first-run'] });

test('a person signs in and saves with a button of the admin page', { skip: chrome ? false : 'no Chrome on this machine', timeout: 90_000 }, async (t) => {
  const cloud = await startCloud({ https: true });
  const school = await cloud.addSchool({ host: 'one.test' });
  const { port } = await cloud.mf.ready;
  const page0 = `https://one.test:${port}`;
  const browser = await launch('one.test');
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 900 });
    const problems = []; page.on('pageerror', (e) => problems.push(e.message)); page.on('response', (r) => { if (r.status() >= 400) problems.push(`${r.status()} ${r.request().method()} ${r.url()}`); });
    await page.goto(`${page0}/admin`, { waitUntil: 'load' });
    assert.match(page.url(), /\/login/);
    await page.type('#username', 'editor'); await page.type('#password', PASSWORD);
    await Promise.all([page.waitForNavigation({ timeout: 20_000 }), page.keyboard.press('Enter')]);
    await page.waitForFunction(() => document.querySelector('#root')?.innerText.length > 200, { timeout: 20_000 });
    assert.deepEqual((await page.cookies()).map((c) => [c.name, c.secure]).sort(), [['__Host-_csrf', true], ['__Host-tachtach_session', true]]);
    // The app's own button: its cookie reading, its token, the browser's own Origin.
    await page.goto(`${page0}/admin/account`, { waitUntil: 'load' });
    const button = await page.waitForFunction(() => [...document.querySelectorAll('button')].find((b) => /^Simple/.test(b.innerText.trim()) && b.getAttribute('aria-pressed') !== null), { timeout: 20_000 });
    const answer = page.waitForResponse((r) => r.request().method() === 'PATCH');
    await button.asElement().evaluate((b) => b.click());
    assert.equal((await answer).status(), 200);
    if (process.env.TT_SHOT) await page.screenshot({ path: process.env.TT_SHOT });
    await school.nap();
    const me = await page.evaluate(() => fetch('/api/me').then((r) => r.json()));
    assert.match(JSON.stringify(me), /"view":"simple"/, 'saved, and still signed in after the nap');
    t.diagnostic(`page problems: ${JSON.stringify([...new Set(problems)])}`);
    assert.deepEqual(problems.filter((p) => !/^40[14] /.test(p)), []);
  } finally { await browser.close(); await cloud.stop(); cloud.remove(); }
});

test('two open pages: what is saved in the admin is on the screen within a second, they ask nothing while nothing happens, and they come back after the engine restarted', { skip: chrome ? false : 'no Chrome on this machine', timeout: 150_000 }, async (t) => {
  const token = randomBytes(32).toString('hex'); const word = 'made-up-river-4821';
  let cloud = await startCloud({ https: true });
  const docs = { ...(await madeUpSchool({ adminToken: token })), 'live.json': { enabled: true, word, secret: randomBytes(32).toString('hex'), touchScreen: true, touchLive: true } };
  let school = await cloud.addSchool({ host: 'two.test', docs });
  const port = Number((await cloud.mf.ready).port); const at = `https://two.test:${port}`;
  const browser = await launch('two.test');
  const open = async (path, cookie) => {
    const page = await (await browser.createBrowserContext()).newPage(); page.asks = []; page.problems = [];
    page.on('request', (r) => page.asks.push(new URL(r.url()).pathname)); page.on('pageerror', (e) => page.problems.push(e.message));
    page.on('console', (m) => { if (/Content Security|WebSocket/i.test(m.text())) page.problems.push(m.text()); });
    if (cookie) await page.setCookie({ name: '__Host-tachtach_session', value: cookie, url: at, path: '/', secure: true, httpOnly: true });
    await page.goto(at + path, { waitUntil: 'load' }); return page;
  };
  const save = (page, headlineEn) => page.evaluate(async (h) => {
    const token = document.cookie.match(/__Host-_csrf=([^;]+)/)[1];
    const r = await fetch('/api/announcements', { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': decodeURIComponent(token) }, body: JSON.stringify({ kind: 'notice', display: 'takeover', content: { headlineEn: h } }) });
    return { status: r.status, text: (await r.text()).slice(0, 200) };
  }, headlineEn);
  const shows = (page, words, timeout) => page.waitForFunction((w) => document.body.innerText.toLowerCase().includes(w.toLowerCase()), { timeout, polling: 20 }, words);
  const lines = async () => (await school.probe('attached')).map((a) => a.grant.kind).sort();
  const both = async (ms) => { for (const end = Date.now() + ms; Date.now() < end; await tick(50)) if ((await lines()).join() === 'page,viewer') return; assert.fail(`lines: ${await lines()}`); };
  try {
    const admin = await open('/admin', token); const screen = await open(`/live/${word}`);
    await both(10_000); await tick(3000);
    const one = async (words) => { const start = Date.now(); const r = await save(admin, words); assert.ok(r.status < 300, r.text); await shows(screen, words, 5000); return Date.now() - start; };
    const ms = [await one('Made up first')]; await tick(2500); await school.nap(); ms.push(await one('Made up second')); t.diagnostic(`ms from the save to the words on the screen, awake and out of a nap: ${ms}`);
    for (const x of ms) assert.ok(x < 1000, String(ms));
    await tick(11_000); /* the slow cards take news together for ten seconds */ admin.asks.length = screen.asks.length = 0; const { born } = await school.probe('born');
    await tick(14_000);
    assert.deepEqual([admin.asks, screen.asks], [[], []], 'nothing was asked'); assert.notEqual((await school.probe('born')).born, born, 'the school slept with two real pages open');

    const { dir, masterKey } = cloud; await cloud.stop();
    cloud = await startCloud({ https: true, dir, masterKey, port }); const id = school.id;
    school = { ...school, probe: (what, arg) => cloud.probe(id, what, arg) };
    const back = Date.now(); await both(40_000); t.diagnostic(`both lines were back ${Date.now() - back} ms after the engine was`);
    await tick(1500); ms.push(await one('Made up third')); assert.ok(ms[2] < 1000, String(ms));
    if (process.env.TT_SHOT) await screen.screenshot({ path: process.env.TT_SHOT.replace('.png', '-live.png') });
    assert.deepEqual(screen.problems.concat(admin.problems).filter((p) => !/ERR_CONNECTION|failed: Error in connection|closed before/.test(p)), []);
  } finally { await browser.close(); await cloud.stop(); cloud.remove(); }
});

test('a screen with a wrong clock counts down and freezes by the clock of the school; a news feed is asked for once, and again when it is newer', { skip: chrome ? false : 'no Chrome on this machine', timeout: 150_000 }, async (t) => {
  const zone = 'America/New_York'; const MIN = 60_000; const hm = (ms) => new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ms);
  if (/^23:[345]/.test(hm(Date.now()))) return t.skip('not around midnight');
  const token = randomBytes(32).toString('hex'); const word = 'made-up-river-4821'; const cloud = await startCloud({ https: true });
  const feed = (words, at) => ({ 'rss-feeds.json': [{ id: 'f1', name: 'Made up', url: 'https://feed.test/x', enabled: true, refreshInterval: 'daily', lastFetched: at }], 'rss-cache/f1.json': { items: [{ title: words }], fetchedAt: at } });
  const slides = [{ id: 'n', type: 'RSS_SLIDE', enabled: true, duration: 2, order: 0, rssFeedId: 'f1' }, { id: 'sch', type: 'SCHEDULE', enabled: true, duration: 2, order: 1 }];
  const school = await cloud.addSchool({ host: 'clock.test', docs: { ...(await madeUpSchool({ adminToken: token })), 'live.json': { enabled: true, word, secret: randomBytes(32).toString('hex'), touchScreen: true, touchLive: true }, 'slides.json': slides, ...feed('First headline', '2026-01-01T06:00:00.000Z') } });
  const admin = school.browser({ jar: new Map([['__Host-tachtach_session', token]]) }); await admin.get('/api/state');
  const at = `https://clock.test:${(await cloud.mf.ready).port}`; const browser = await launch('clock.test');
  const open = async (off) => {
    const page = await (await browser.createBrowserContext()).newPage(); page.asks = []; page.on('request', (r) => page.asks.push(new URL(r.url()).pathname));
    await page.evaluateOnNewDocument((ms) => { const Real = Date; const now = () => Real.now() + ms; window.Date = class extends Real { constructor(...a) { super(...(a.length ? a : [now()])); } static now() { return now(); } }; }, off);
    await page.goto(`${at}/live/${word}`, { waitUntil: 'load' }); return page;
  };
  const shows = (page, words) => page.waitForFunction((w) => document.body.innerText.toLowerCase().includes(w.toLowerCase()), { timeout: 15_000, polling: 50 }, words);
  const feedAsks = (page) => page.asks.filter((p) => p === '/api/rss/cache/f1').length;
  try {
    const pages = { right: await open(0), behind: await open(-5 * MIN), ahead: await open(5 * MIN) };
    await shows(pages.right, 'First headline'); await tick(9000); assert.equal(feedAsks(pages.right), 1, 'once for all its showings');
    for (const [name, doc] of Object.entries(feed('Second headline', '2026-01-02T06:00:00.000Z'))) await school.probe('save', { name, json: JSON.stringify(doc) }); // the page never hears of this one
    await school.nap(); assert.ok((await admin.patch('/api/settings', { siteName: 'x' })).status < 300);
    await shows(pages.right, 'Second headline'); await tick(5000); assert.equal(feedAsks(pages.right), 2);

    const target = Math.ceil(Date.now() / MIN) * MIN + 3 * MIN; const day = new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'short' }).format(target).replace('Sat', 'Shabbos');
    assert.ok((await admin.put('/api/schedule/entries', [{ id: 'c', name: 'Made-up countdown', time: hm(target), days: [day], enabled: true, alertBefore: 9, countdownDisplay: 'takeover' }])).status < 300);
    for (const [name, page] of Object.entries(pages)) {
      await shows(page, 'Made-up countdown').catch(() => assert.fail(`${name}: no countdown`));
      const left = await page.evaluate(() => { const [, m, s] = document.querySelector('[data-stage=before]')?.parentElement.querySelector('.tt-num')?.innerText.match(/(\d+):(\d\d)/) ?? []; return m * 60 + Number(s); });
      const want = (target - Date.now()) / 1000; t.diagnostic(`${name}: shows ${left} s, really ${want.toFixed(1)} s`); assert.ok(Math.abs(left - want) < 3, `${name}: ${left} s instead of ${want}`);
    }
    assert.ok((await admin.post('/api/freeze', { mode: 'message', message: 'Made-up pause', duration: 'minutes', minutes: 2 })).status < 300);
    for (const [name, page] of Object.entries(pages)) await shows(page, 'Made-up pause').catch(() => assert.fail(`${name}: not frozen`));
  } finally { await browser.close(); await cloud.stop(); cloud.remove(); }
});

test('a TV and a phone: the square, the sign-in, the two words, a name, and the TV shows the screen; disconnected, it is back at the welcome', { skip: chrome ? false : 'no Chrome on this machine', timeout: 120_000 }, async (t) => {
  const cloud = await startCloud({ https: true }); const browser = await launch('three.test');
  try {
    const docs = await madeUpSchool(); docs['users.json'].users.find((u) => u.username === 'editor').overrides = { grant: ['screens.manage'], deny: [] };
    const school = await cloud.addSchool({ host: 'three.test', docs }); const { port } = await cloud.mf.ready; const at = `https://three.test:${port}`;
    const problems = []; const shot = async (page, name) => (process.env.TT_SHOTS ? await tick(3500) || page.screenshot({ path: `${process.env.TT_SHOTS}/${name}.png` }) : null);
    const open = async (viewport) => { const p = await (await browser.createBrowserContext()).newPage(); await p.setViewport(viewport); p.on('pageerror', (e) => problems.push(e.message)); p.on('console', (m) => { if (/Content Security|WebSocket/i.test(m.text())) problems.push(m.text()); }); return p; };
    const tv = await open({ width: 1920, height: 1080 }); await tv.goto(`${at}/tv`, { waitUntil: 'load' });
    await tv.waitForFunction(() => document.body.dataset.state === 'ready', { timeout: 10_000 }); await shot(tv, 'tv-welcome');
    const { code, words } = await tv.evaluate(() => ({ code: document.getElementById('code').textContent.replace(/\s/g, ''), words: document.getElementById('words').textContent }));
    /* the first-visit tour must not stand in front of the code */ const phone = await open({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await phone.goto(`${at}/connect#connect=${code}`, { waitUntil: 'load' }); assert.match(phone.url(), /\/login\?next=.*#connect=/);
    await phone.type('#username', 'editor'); await phone.type('#password', PASSWORD); await phone.keyboard.press('Enter');
    await phone.waitForSelector('[data-testid=screen-name]', { timeout: 20_000 }); assert.doesNotMatch(phone.url(), /#/); await shot(phone, 'phone-name');
    await phone.type('[data-testid=screen-name]', 'Hallway'); await phone.keyboard.press('Enter');
    await phone.waitForSelector('[data-testid=screen-words]'); await shot(phone, 'phone-words');
    const start = Date.now();
    await phone.evaluate((w) => [...document.querySelectorAll('[data-testid=screen-words]')].find((b) => b.textContent === w).click(), words);
    await tv.waitForFunction(() => location.pathname === '/screen', { timeout: 10_000 }); await phone.waitForSelector('[data-testid=screen-done]', { timeout: 20_000 }); t.diagnostic(`from the tap to "Connected" on the phone: ${Date.now() - start} ms`);
    await shot(phone, 'phone-done'); await phone.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Done').click());
    await phone.waitForSelector('[data-testid=screen-row][data-online=true]'); await tick(1500); await shot(phone, 'phone-list'); await shot(tv, 'tv-screen');
    await tv.reload({ waitUntil: 'load' }); assert.match(tv.url(), /\/screen$/, 'like after a power cut'); await tick(1500);
    await phone.evaluate(() => document.querySelector('[data-testid=screen-remove]').click()); await phone.waitForFunction(() => [...document.querySelectorAll('[role=dialog] button, [role=alertdialog] button')].some((b) => b.textContent === 'Disconnect'));
    await phone.evaluate(() => [...document.querySelectorAll('[role=dialog] button, [role=alertdialog] button')].find((b) => b.textContent === 'Disconnect').click());
    await tv.waitForFunction(() => document.body.dataset.state === 'ready', { timeout: 20_000 }); assert.match(tv.url(), /\/tv$/);
    await phone.waitForSelector('[data-testid=no-screens]', { timeout: 20_000 }); assert.deepEqual(problems.filter((p) => !/live-line.*404/.test(p)), [], "only the refusal after the disconnect"); assert.equal((await school.probe("timers")).open, 0);
  } finally { await browser.close(); await cloud.stop(); cloud.remove(); }
});
