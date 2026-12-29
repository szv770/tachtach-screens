/** The cards on the Health page, in a real browser: moving away from a Pi, and the backup of a cloud school. SHOTS=<folder> keeps pictures. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const { startApp } = await import('../../../test/helpers/realApp.js'); // first: it makes the throwaway folder
const pi = await startApp({ env: { TACHTACH_PDF: 'off' } });
const { madeUpSchool, PASSWORD, startCloud } = await import('./lib.mjs');
const { mover } = await import('../../../src/server/move.js');
const { countEntries } = await import('../../../src/shared/moveSchool.js');

const chrome = ['/opt/pw-browsers/chromium', '/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/lib/chromium/chromium'].find((p) => fs.existsSync(p));
const launch = (more = []) => createRequire(import.meta.url)('puppeteer-core').launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--no-proxy-server', '--disable-background-networking', '--no-first-run', ...more] });
const opts = { skip: chrome ? false : 'no Chrome on this machine', timeout: 90_000 };
const shot = async (page, sel, name) => { if (process.env.SHOTS) { await new Promise((r) => { setTimeout(r, 5000); }); await (await page.$(sel)).screenshot({ path: path.join(process.env.SHOTS, `${name}.png`) }); } };
const text = (page, sel) => page.$eval(sel, (e) => e.innerText);
const press = async (page, sel, password) => { await page.$eval(sel, (e) => e.click()); /* not by place: the opening picture is still in front */ await page.waitForSelector('input[autocomplete=current-password]'); await page.type('input[autocomplete=current-password]', password); };

test('on the Pi: paste, copy, compare, finish; then every page says where the school is', opts, async () => {
  const admin = await pi.login('admin'); fs.writeFileSync(path.join(pi.dir, 'something-new.json'), '{}');
  const counts = {}; let deaf = false; mover.wait = async () => {};
  mover.send = async (url, { headers, body }) => { const s = url.split('/').at(-1); if (s === 'doc') { const n = decodeURIComponent(headers['x-move-name']); counts[n] = countEntries(n, JSON.parse(body)); } if (deaf && s === 'finish') throw new Error('no answer'); return { status: 200, retryAfter: 0, body: Buffer.from(JSON.stringify(s === 'hello' ? { docs: {}, files: {} } : { docs: counts, areas: {}, live: true })) }; };
  const browser = await launch();
  try {
    const page = await browser.newPage(); await page.setViewport({ width: 420, height: 900 }); const problems = []; page.on('pageerror', (e) => problems.push(e.message)); page.setDefaultTimeout(12_000);
    await page.setExtraHTTPHeaders({ 'x-forwarded-for': '10.9.9.9' });
    await page.setRequestInterception(true); page.on('request', (r) => (/\/api\/system\/update/.test(r.url()) ? r.respond({ status: 503, body: '{}' }) : r.continue())); // that card would ask the code host on the internet
    const at = `http://127.0.0.1:${pi.port}`; await page.setCookie({ name: 'tachtach_session', value: admin.token, url: at });
    await page.goto(`${at}/admin/health`, { waitUntil: 'load' }); await page.waitForSelector('[data-testid=move-link]');
    await page.type('[data-testid=move-link]', `https://cloud.example/move#mv_${'A'.repeat(43)}`);
    assert.match(await text(page, '[data-testid=move-target]'), /cloud\.example/);
    await press(page, '[data-testid=move-copy]', 'Abcdefghij12'); await page.$eval('[role=dialog] form button[type=submit]', (e) => e.click());
    await page.waitForSelector('[data-testid=move-result]'); await shot(page, '[data-testid=move-card]', 'copied');
    assert.match(await text(page, '[data-testid=move-left]'), /something-new\.json/); assert.doesNotMatch(await page.content(), /mv_AAAA/);
    deaf = true; // the answer to Finish gets lost: the page says so, and Finish can be pressed again
    await press(page, '[data-testid=move-finish]', 'Abcdefghij12'); await shot(page, '[role=dialog]', 'finish'); await page.$eval('[role=dialog] form button[type=submit]', (e) => e.click());
    await page.waitForSelector('[data-testid=move-finishing]'); assert.match(await text(page, '[data-testid=move-error]'), /Press Finish again/); assert.equal(await page.$('[data-testid=move-copy]'), null); await shot(page, '[data-testid=move-card]', 'finishing');
    assert.ok(await page.$('[data-testid=move-undo]')); deaf = false;
    await press(page, '[data-testid=move-finish]', 'Abcdefghij12'); await page.$eval('[role=dialog] form button[type=submit]', (e) => e.click());
    await page.waitForFunction(() => /has moved to cloud\.example/.test(document.querySelector('[data-testid=move-card]')?.innerText || ''));
    await page.goto(`${at}/admin`, { waitUntil: 'load' }); await page.waitForSelector('[data-testid=move-banner]');
    assert.match(await text(page, '[data-testid=move-banner]'), /moved to cloud\.example/); assert.deepEqual(problems, []);
  } catch (e) { for (const p of await browser.pages()) console.log(await p.evaluate(() => document.querySelector('[role=dialog]')?.innerText)); throw e; } finally { await browser.close(); await pi.close(); }
});

test('in the cloud: the backup card downloads the locked file; no move card there', opts, async () => {
  const cloud = await startCloud({ https: true }); const token = 'made-up-session-for-the-backup-page';
  await cloud.addSchool({ host: 'one.test', docs: await madeUpSchool({ adminToken: token }) }); const at = `https://one.test:${(await cloud.mf.ready).port}`;
  const browser = await launch(['--host-resolver-rules=MAP one.test 127.0.0.1, MAP * ~NOTFOUND', '--ignore-certificate-errors']);
  try {
    const page = await browser.newPage(); const problems = []; page.on('pageerror', (e) => problems.push(e.message)); page.setDefaultTimeout(12_000);
    await page.setCookie({ name: '__Host-tachtach_session', value: token, url: at, path: '/', secure: true, httpOnly: true });
    await page.goto(`${at}/admin/health`, { waitUntil: 'load' }); await page.waitForSelector('[data-testid=backup-card] button');
    assert.equal(await page.$('[data-testid=move-card]'), null); await shot(page, '[data-testid=backup-card]', 'backup');
    await page.evaluate(() => { const real = URL.createObjectURL; URL.createObjectURL = (b) => { b.slice(0, 9).text().then((t) => { window.got = t; }); return real(b); }; });
    await press(page, '[data-testid=backup-card] button', PASSWORD);
    for (const f of await page.$$('input[autocomplete=new-password]')) await f.type('a long file password');
    await page.$eval('[role=dialog] form button[type=submit]', (e) => e.click()); await page.waitForFunction(() => window.got);
    assert.equal(await page.evaluate(() => window.got), 'TTBACKUP1'); assert.deepEqual(problems, []);
  } catch (e) { for (const p of await browser.pages()) console.log(await p.evaluate(() => document.querySelector('[role=dialog]')?.innerText)); throw e; } finally { await browser.close(); await cloud.stop(); cloud.remove(); }
});
