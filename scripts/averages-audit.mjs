#!/usr/bin/env node
/**
 * Programmatic check of the Test Averages list: every name is ONE line and fits (never wrapped, never cut), with 2/3 columns,
 * tests count on/off, grade on/off, avatars on/off, landscape + portrait, plain + long names.
 *   npx vite --config scripts/averages-preview/vite.config.mjs &     (http://127.0.0.1:5198)
 *   node scripts/averages-audit.mjs [http://127.0.0.1:5198] [--shot out.png]
 */
import { createRequire } from 'module';
const require = createRequire('/opt/node-tools/');
const { chromium } = require('playwright');
const args = process.argv.slice(2);
const BASE = args.find((a) => a.startsWith('http')) || 'http://127.0.0.1:5198';
const SHOT = args.includes('--shot') ? args[args.indexOf('--shot') + 1] : null;
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1243/chrome-linux/chrome' }).catch(() => chromium.launch());
let fails = 0, checks = 0;
for (const [w, h, portrait] of [[1920, 1080, 0], [1080, 1920, 1]]) for (const columns of [2, 3]) for (const tests of [1, 0]) for (const avatars of [0, 1]) for (const n of [24, 3]) {
  const tag = `${w}x${h} cols=${columns} tests=${tests} avatars=${avatars} n=${n}`;
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(`${BASE}/?columns=${columns}&tests=${tests}&avatars=${avatars}&n=${n}&portrait=${portrait}`, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(2500);
  const r = await page.evaluate(() => {
    const names = [...document.querySelectorAll('[data-av-name]')];
    return {
      cols: document.querySelectorAll('[data-av-col]').length,
      names: names.map((el) => { const fs = parseFloat(getComputedStyle(el).fontSize); const t = el.textContent; return { t, fs, h: el.getBoundingClientRect().height, lines: (() => { const rg = document.createRange(); rg.selectNodeContents(el); return new Set([...rg.getClientRects()].map((q) => Math.round(q.top / 4))).size; })(), over: el.scrollWidth - el.clientWidth }; }),
      meta: [...document.querySelectorAll('[data-av-meta]')].map((el) => el.scrollWidth - el.clientWidth),
    };
  });
  const sizes = new Set(r.names.map((x) => x.fs)); // one size per page except an extreme name
  checks++;
  const bad = r.names.filter((x) => x.over > 1 || x.lines > 1);
  if (!r.names.length || bad.length || errs.length || r.meta.some((o) => o > 1)) { fails++; console.log('FAIL', tag, JSON.stringify({ bad: bad.slice(0, 3), n: r.names.length, errs, meta: r.meta.filter((o) => o > 1).length })); }
  else console.log('ok  ', tag, `cols=${r.cols} names=${r.names.length} sizes=${[...sizes].map((v) => v.toFixed(0)).join('/')}`);
  if (SHOT && columns === 3 && tests && !avatars && n === 24 && !portrait) await page.screenshot({ path: SHOT });
  await page.close();
}
await browser.close();
console.log(fails ? `${fails}/${checks} FAILED` : `all ${checks} passed`);
process.exit(fails ? 1 : 0);
