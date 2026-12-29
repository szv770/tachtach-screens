/** The real admin page in a real Chrome makes the files ready and sends them: a phone photo lying on its side, a GIF, a video, a PDF, a logo, a speaker photo. Then the picture is on the screen of a visitor. Skipped where there is no Chrome. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import sharp from 'sharp';
import { startCloud, madeUpSchool, tick } from './lib.mjs';

const chrome = ['/opt/pw-browsers/chromium', '/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/lib/chromium/chromium'].find((p) => fs.existsSync(p));
const launch = (host) => createRequire(import.meta.url)('puppeteer-core').launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', `--host-resolver-rules=MAP ${host} 127.0.0.1, MAP * ~NOTFOUND`, '--ignore-certificate-errors', '--no-proxy-server', '--disable-background-networking', '--disable-component-update', '--no-first-run'] });
const JPX = Buffer.from('AAAADGpQICANCocKAAAAFGZ0eXBqcDIgAAAAAGpwMiAAAAAtanAyaAAAABZpaGRyAAAAEAAAABAAAwcHAAAAAAAPY29scgEAAAAAABAAAACsanAyY/9P/1EALwAAAAAAEAAAABAAAAAAAAAAAAAAABAAAAAQAAAAAAAAAAAAAwcBAQcBAQcBAf9SAAwAAAABAAQEBAAB/1wAEEBASEhQSEhQSEhQSEhQ/2QAJQABQ3JlYXRlZCBieSBPcGVuSlBFRyB2ZXJzaW9uIDIuNS40/5AACgAAAAAAKAAB/5PPtAgIH8fUAgTPtAgHL4CAgICAgICAgICAgP/Z', 'base64'); // 16 x 16, green, JPEG 2000: what scanners put into a PDF

/** Two pages: words in a font the PDF does not bring along, and a scanned picture. */
function pdf() {
  const page = (n, content) => `<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 300]/Contents ${n} 0 R/Resources<</Font<</F1 7 0 R>>/XObject<</I 8 0 R>>>>>>`;
  const stream = (dict, body) => Buffer.concat([Buffer.from(`<<${dict}/Length ${body.length}>>stream\n`), body, Buffer.from('\nendstream')]);
  const objects = [Buffer.from('<</Type/Catalog/Pages 2 0 R>>'), Buffer.from('<</Type/Pages/Kids[3 0 R 4 0 R]/Count 2>>'), Buffer.from(page(5)), Buffer.from(page(6)),
    stream('', Buffer.from('BT /F1 150 Tf 10 90 Td (MMM) Tj ET')), stream('', Buffer.from('400 0 0 300 0 0 cm /I Do')),
    Buffer.from('<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold>>'), stream('/Type/XObject/Subtype/Image/Width 16/Height 16/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/JPXDecode', JPX)];
  const parts = [Buffer.from('%PDF-1.5\n')]; const at = []; let n = parts[0].length;
  objects.forEach((o, i) => { at.push(n); const b = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), o, Buffer.from('\nendobj\n')]); parts.push(b); n += b.length; });
  parts.push(Buffer.from(`xref\n0 9\n0000000000 65535 f \n${at.map((x) => `${String(x).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size 9/Root 1 0 R>>\nstartxref\n${n}\n%%EOF`));
  return Buffer.concat(parts);
}

test('from the admin page to the screen', { skip: chrome ? false : 'no Chrome on this machine', timeout: 95_000 }, async (t) => {
  const token = randomBytes(32).toString('hex'); const word = 'made-up-river-4821'; const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-files-'));
  const cloud = await startCloud({ https: true });
  const school = await cloud.addSchool({ host: 'pics.test', docs: { ...(await madeUpSchool({ adminToken: token })), 'live.json': { enabled: true, word, secret: randomBytes(32).toString('hex'), touchScreen: true, touchLive: true } } });
  const at = `https://pics.test:${(await cloud.mf.ready).port}`; const browser = await launch('pics.test');
  const put = (name, bytes) => { fs.writeFileSync(path.join(dir, name), bytes); return path.join(dir, name); };
  try {
    const page = await browser.newPage(); await page.setViewport({ width: 1280, height: 1000 }); const problems = [];
    page.on('pageerror', (e) => problems.push(e.message)); page.on('console', (m) => { if (/Content Security|Refused/i.test(m.text())) problems.push(m.text()); }); page.on('response', (r) => { if (r.status() >= 400) problems.push(`${r.status()} ${r.url()}`); });
    const fetched = []; page.on('request', (r) => fetched.push(new URL(r.url()).pathname));
    await page.setCookie({ name: '__Host-tachtach_session', value: token, url: at, path: '/', secure: true, httpOnly: true });
    await page.goto(`${at}/admin/images`, { waitUntil: 'load' });
    const press = async (words) => (await page.waitForFunction((w) => [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === w && !b.disabled), { timeout: 15_000 }, words)).asElement().evaluate((b) => b.click());
    const add = async (f, words) => {
      const input = await page.waitForSelector('[data-testid=file-input]', { timeout: 20_000 });
      const answer = page.waitForResponse((r) => r.request().method() === 'POST' && (/\/api\/upload$/.test(r.url()) || /\/finish$/.test(r.url())), { timeout: 40_000 }).catch(async () => { throw new Error(`no answer for ${f}: ${await page.evaluate(() => document.querySelector('[role=alert]')?.innerText)}`); });
      await input.uploadFile(f); const r = await answer; assert.equal(r.status(), 201, await r.text()); const j = await r.json(); await press(words); return j;
    };
    const bytes = async (url) => Buffer.from(await page.evaluate(async (u) => { const b = new Uint8Array(await (await fetch(u)).arrayBuffer()); let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s); }, url), 'base64');
    const color = async (b, left, top) => [...await sharp(b).extract({ left, top, width: 1, height: 1 }).raw().toBuffer()].slice(0, 3);
    const near = (got, want, words) => assert.ok(got.every((x, i) => Math.abs(x - want[i]) < 40), `${words}: ${got}`);

    // 3000 x 2000 as the camera wrote it, red on the left; the phone was held upright: seen, red is on top.
    const lying = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#2040c0' } }).composite([{ input: { create: { width: 1000, height: 2000, channels: 3, background: '#d02020' } }, left: 0, top: 0 }]).withExif({ IFD0: { Make: 'Made-Up Phone 9' } }).withMetadata({ orientation: 6 }).jpeg().toBuffer(); assert.ok(lying.includes('Made-Up Phone'));
    const m = await add(put('photo.jpg', lying), 'Add to screen'); assert.deepEqual([m.width, m.height], [720, 1080], 'made to fit 1920 x 1080, upright');
    const shown = await bytes(`/uploads/${m.filename}`); assert.equal(shown.includes('Made-Up'), false); near(await color(shown, 360, 60), [208, 32, 32], 'red on top'); near(await color(shown, 360, 1000), [32, 64, 192], 'blue below'); near(m.dominantColor.match(/\d+/g).map(Number), [32, 64, 192], 'the main colour');
    const blur = await sharp(await bytes(`/uploads/${m.blurFilename}`)).metadata(); assert.deepEqual([blur.width, blur.height], [64, 36]);
    assert.ok(!fetched.some((f) => /pdf/i.test(f)), 'nothing of the PDF reader yet');

    const gif = await add(put('g.gif', await sharp({ create: { width: 90, height: 60, channels: 3, background: '#208040' } }).gif().toBuffer()), 'Keep in library'); assert.deepEqual([gif.mediaType, gif.width, !!gif.blurFilename], ['gif', 90, true]);
    const film = Buffer.alloc(300_000, 7); film.writeUInt32BE(24, 0); film.write('ftypisom', 4, 'latin1'); assert.equal((await add(put('v.mp4', film), 'Keep in library')).mediaType, 'video');
    const doc = await add(put('d.pdf', pdf()), 'Keep in library'); assert.deepEqual([doc.pages, doc.width, doc.height], [2, 1440, 1080]);
    const words = await bytes(`/uploads/${doc.pageFilenames[0]}`); const { channels } = await sharp(words).stats(); assert.ok(channels[0].min < 60 && channels[0].max > 240, 'black letters on white, from a font that is not in the PDF'); assert.ok(channels[0].mean < 215, `the letters are big: ${channels[0].mean}`);
    near(await color(await bytes(`/uploads/${doc.pageFilenames[1]}`), 700, 500), [20, 160, 60], 'the scanned page');
    // What a TV can not show is refused by the page itself, before anything is sent.
    const before = fetched.length;
    for (const [name, brand, say] of [['IMG_1.heic', 'heic', 'JPEG'], ['IMG_2.mov', 'qt  ', 'Save it as MP4 first']]) {
      const odd = Buffer.from(film); odd.write(brand, 8, 'latin1'); await (await page.waitForSelector('[data-testid=file-input]')).uploadFile(put(name, odd));
      await page.waitForFunction((w) => document.body.innerText.includes(w), { timeout: 10_000 }, say);
    }
    assert.deepEqual(fetched.slice(before).filter((f) => /\/api\/upload/.test(f)), []);
    if (process.env.TT_SHOT) await page.screenshot({ path: process.env.TT_SHOT });

    // The logo keeps what is see-through; the speaker photo comes in two sizes. Both through the pages' own code.
    await page.goto(`${at}/admin/logo`, { waitUntil: 'load' });
    (await page.waitForFunction(() => [...document.querySelectorAll('button')].find((b) => /^Logo\b/.test(b.innerText.trim()) && b.getAttribute('aria-expanded') !== null), { timeout: 15_000 })).asElement().evaluate((b) => { if (b.getAttribute('aria-expanded') === 'false') b.click(); });
    const logoInput = await page.waitForSelector('input[type=file][accept*=svg]', { timeout: 10_000 });
    { const answer = page.waitForResponse((r) => /\/api\/logo$/.test(r.url())); await logoInput.uploadFile(put('l.png', await sharp({ create: { width: 2000, height: 1000, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite([{ input: { create: { width: 900, height: 900, channels: 4, background: '#ffcc00' } }, left: 0, top: 0 }]).png().toBuffer())); const r = await answer; assert.equal(r.status(), 201); const logo = await bytes((await r.json()).url); const meta = await sharp(logo).metadata(); assert.deepEqual([meta.width, meta.height, meta.hasAlpha], [1024, 512, true]); }

    await page.goto(`${at}/admin/shiurim`, { waitUntil: 'load' });
    (await page.waitForFunction(() => document.querySelector('[data-testid=person-add]') ?? ([...document.querySelectorAll('[role=radio],[role=tab],button')].find((b) => /^(People|Rebbeim)/.test(b.innerText.trim()))?.click(), null), { timeout: 15_000, polling: 300 })).asElement().evaluate((b) => b.click());
    const face = await page.waitForSelector('input[aria-label="Choose a photo"]', { timeout: 10_000 }); const sent = page.waitForResponse((r) => /\/api\/shiurim\/photo$/.test(r.url())); await face.uploadFile(path.join(dir, 'photo.jpg')); const spk = await sent; assert.equal(spk.status(), 201, await spk.text()); const { id } = await spk.json();
    for (const [end, want] of [['', [533, 800]], ['-t', [160, 160]]]) { const b = await bytes(`/uploads/spk-${id}${end}.jpg`); const k = await sharp(b).metadata(); assert.deepEqual([k.width, k.height], want); near(await color(b, 20, 5), [208, 32, 32], 'upright'); }

    const visitor = await (await browser.createBrowserContext()).newPage(); await visitor.goto(`${at}/live/${word}`, { waitUntil: 'load' });
    const size = await (await visitor.waitForFunction((f) => { const i = [...document.querySelectorAll('img')].find((x) => x.src.includes(f)); return i?.complete && i.naturalWidth ? [i.naturalWidth, i.naturalHeight] : null; }, { timeout: 25_000 }, m.filename)).jsonValue(); assert.deepEqual(size, [720, 1080], 'on the screen');
    if (process.env.TT_SHOT) await visitor.screenshot({ path: process.env.TT_SHOT.replace('.png', '-screen.png') });
    assert.deepEqual(problems, []);
  } finally { await browser.close(); await cloud.stop(); cloud.remove(); fs.rmSync(dir, { recursive: true, force: true }); }
});
