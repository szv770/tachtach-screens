/**
 * HTML -> PDF with the headless Chromium the server already uses for fetching (src/fetchers/browserFetch.js:
 * one browser at a time, its own temporary profile). Used for printable pages such as the chazan calendar.
 * Throws when no browser is available or it takes too long; callers then send the HTML with a Print button instead.
 * TACHTACH_PDF=off turns it off (the tests use that to check the fallback without launching a browser).
 */
const TIMEOUT_MS = 25_000;

export async function htmlToPdf(html, { landscape = true } = {}) {
  if (process.env.TACHTACH_PDF === 'off') throw Object.assign(new Error('PDF rendering is turned off.'), { code: 'PDF_OFF' });
  const { withBrowserPage } = await import('../fetchers/browserFetch.js');
  let timer;
  const work = withBrowserPage(async (page) => {
    await page.setJavaScriptEnabled(false); // a print page needs no script; nothing in it can run
    await page.setContent(html, { waitUntil: 'load', timeout: TIMEOUT_MS });
    return page.pdf({ printBackground: true, preferCSSPageSize: true, landscape });
  });
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error('Making the PDF took too long.'), { code: 'PDF_TIMEOUT' })), TIMEOUT_MS + 5_000); });
  try { return Buffer.from(await Promise.race([work, timeout])); } finally { clearTimeout(timer); }
}
