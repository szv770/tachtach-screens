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
