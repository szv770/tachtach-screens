/** A real Chrome: the admin connects a (made-up) album, and the photos turn up on a screen that already stood open. Skipped where there is no Chrome. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import sharp from 'sharp';
import { startCloud, madeUpSchool } from './lib.mjs';

const chrome = ['/opt/pw-browsers/chromium', '/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/lib/chromium/chromium'].find((p) => fs.existsSync(p));
const launch = (host) => createRequire(import.meta.url)('puppeteer-core').launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', `--host-resolver-rules=MAP ${host} 127.0.0.1, MAP * ~NOTFOUND`, '--ignore-certificate-errors', '--no-proxy-server', '--disable-background-networking', '--disable-component-update'] });

test('an album from the admin page to a screen that is open', { skip: chrome ? false : 'no Chrome on this machine', timeout: 95_000 }, async () => {
  const half = (w, h) => sharp({ create: { width: w, height: h, channels: 3, background: '#2040c0' } }).composite([{ input: { create: { width: w, height: h / 2, channels: 3, background: '#d02020' } }, left: 0, top: 0 }]).jpeg().toBuffer();
  const big = await half(810, 1080); const small = await half(48, 64);
  const outside = async (request) => {
    const url = new URL(request.url);
    if (url.searchParams.has('name')) { const name = url.searchParams.get('name').replace(/\.$/, ''); const v4 = /^(A|1)$/.test(url.searchParams.get('type')); return Response.json({ Status: 0, TC: false, RD: true, RA: true, AD: false, CD: false, Question: [{ name, type: 1 }], Answer: v4 ? [{ name, type: 1, TTL: 60, data: '93.184.216.34' }] : [] }, { headers: { 'content-type': 'application/dns-json' } }); }
    if (url.hostname === 'photos.google.com') return new Response(`<script>[${Array.from({ length: 45 }, (_, i) => `["AF1QipMadeUpBrowser${i}x",["https://lh3.googleusercontent.com/pw/AP1Gmadeup${String(i).padStart(4, '0')}abcdefghijklmnopqrstuvwxyz",1,2]]`)}]</script>`);
    if (url.hostname === 'lh3.googleusercontent.com') return new Response(url.pathname.endsWith('=w64-h64') ? small : big);
    return new Response('nothing here', { status: 404 });
  };
  const token = randomBytes(32).toString('hex'); const word = 'made-up-river-4821'; const cloud = await startCloud({ https: true, outside, alarms: true });
  const school = await cloud.addSchool({ host: 'album.test', docs: { ...(await madeUpSchool({ adminToken: token })), 'slides.json': [{ id: 'other', type: 'SCHEDULE', enabled: true, duration: 5, order: 0 }], 'live.json': { enabled: true, word, secret: randomBytes(32).toString('hex'), touchScreen: true, touchLive: true } } });
  const at = `https://album.test:${(await cloud.mf.ready).port}`; const browser = await launch('album.test');
  try {
    const problems = []; const watch = (p) => { p.on('pageerror', (e) => problems.push(e.message)); p.on('console', (m) => { if (/Content Security|Refused/i.test(m.text())) problems.push(m.text()); }); };
    const visitor = await (await browser.createBrowserContext()).newPage(); watch(visitor); await visitor.setViewport({ width: 1280, height: 720 }); await visitor.goto(`${at}/live/${word}`, { waitUntil: 'load' });
    const page = await browser.newPage(); watch(page); await page.setViewport({ width: 1100, height: 1000 });
    await page.setCookie({ name: '__Host-tachtach_session', value: token, url: at, path: '/', secure: true, httpOnly: true });
    await page.goto(`${at}/admin/images?tab=photos`, { waitUntil: 'load' });
    const input = await page.waitForSelector('[data-testid=album-url]', { timeout: 20_000 });
    await input.type('https://photos.google.com/share/BROWSERALBUM0001');
    await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Connect album').click());
    const card = await (await page.waitForFunction(() => { const t = document.querySelector('[data-testid=album-card]')?.innerText; return /45 photos/.test(t) && !/Syncing/.test(t) ? t : null; }, { timeout: 40_000, polling: 300 })).jsonValue();
    assert.match(card, /Google's page showed 45 photos.*split it into two/s); assert.match(card, /On screen/);
    if (process.env.TT_SHOT) await page.screenshot({ path: process.env.TT_SHOT });
    const seen = await (await visitor.waitForFunction(() => { const i = [...document.querySelectorAll('img')].find((x) => x.src.includes('/google-photos/')); if (!i?.complete || !i.naturalWidth) return null; const back = [...document.querySelectorAll('div')].map((d) => d.style.backgroundImage).find((b) => b.startsWith('url("data:image/jpeg')); return back ? [i.naturalWidth, i.naturalHeight, back.length] : null; }, { timeout: 40_000, polling: 300 })).jsonValue();
    assert.deepEqual(seen.slice(0, 2), [810, 1080]); assert.ok(seen[2] < 4000, `the soft backdrop is small: ${seen[2]}`);
    if (process.env.TT_SHOT) { await new Promise((r) => { setTimeout(r, 1500); }); await visitor.screenshot({ path: process.env.TT_SHOT.replace('.png', '-screen.png') }); }
    // A screen that can not load one photo of it leaves the slide out instead of standing on an empty page.
    const poor = await (await browser.createBrowserContext()).newPage(); let asked = 0; await poor.setRequestInterception(true);
    poor.on('request', (r) => { if (/\/google-photos\/.+\.jpg/.test(r.url())) { asked++; r.abort(); } else r.continue(); });
    await poor.goto(`${at}/live/${word}`, { waitUntil: 'load' });
    for (let i = 0; i < 100 && asked < 8; i++) await new Promise((r) => { setTimeout(r, 200); });
    await poor.waitForFunction(() => !/Loading photos/.test(document.body.innerText), { timeout: 8000, polling: 200 }).catch(() => {}); const then = asked; assert.ok(then >= 8, `${then} asked`);
    assert.ok(!/Loading photos/.test(await poor.evaluate(() => document.body.innerText))); assert.ok(then < 40, 'it does not go through the whole album');
    assert.deepEqual(problems, []); assert.equal((await school.probe('timers')).open, 0);
  } finally { await browser.close(); await cloud.stop(); cloud.remove(); }
});
