/** The real admin page in a real Chrome against the local cloud version: sign in, press a button that saves, look again after a nap. Skipped where there is no Chrome. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { startCloud, PASSWORD } from './lib.mjs';

const chrome = ['/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/lib/chromium/chromium'].find((p) => fs.existsSync(p));

test('a person signs in and saves with a button of the admin page', { skip: chrome ? false : 'no Chrome on this machine', timeout: 90_000 }, async (t) => {
  const puppeteer = createRequire(import.meta.url)('puppeteer-core');
  const cloud = await startCloud({ https: true });
  const school = await cloud.addSchool({ host: 'one.test' });
  const { port } = await cloud.mf.ready;
  const page0 = `https://one.test:${port}`;
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', `--host-resolver-rules=MAP one.test 127.0.0.1, MAP * ~NOTFOUND`, '--ignore-certificate-errors', '--no-proxy-server', '--disable-background-networking', '--disable-component-update', '--no-first-run'] });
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
