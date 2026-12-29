/**
 * Turns the pages of a PDF into pictures, in this browser (cloud version; the Pi has a program for it). Loaded by uploads.js only when
 * somebody adds a PDF. The PDF is read in a worker of our own address, without eval and without fetching anything from anywhere else:
 * the few helper files (scanned pages, fonts a PDF does not bring along) are copied to /assets/pdfjs by vite.config.js.
 */
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { PDF_MAX_PAGES } from '../shared/pdfPages.js';

GlobalWorkerOptions.workerSrc = workerUrl;
const HELPERS = new URL('/assets/pdfjs/', window.location.href).href;
const LATE = 90_000;

const inTime = (p) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error('This PDF took too long to convert. Try a smaller one.')), LATE); })]).finally(() => clearTimeout(t)); };

/** { pages, draw(n, box) -> canvas, close() }. Throws what the person reads. */
export async function openPdf(data) {
  const task = getDocument({
    data, enableXfa: false, isEvalSupported: false, useWasm: false, stopAtErrors: false,
    maxImageSize: 40_000_000, // one picture inside; a bigger one stays empty instead of filling the memory
    canvasMaxAreaInBytes: 160_000_000, standardFontDataUrl: `${HELPERS}fonts/`, wasmUrl: HELPERS, useWorkerFetch: true, disableAutoFetch: true, verbosity: 0,
  });
  let doc;
  try { doc = await inTime(task.promise); } catch (e) {
    task.destroy();
    if (e?.name === 'PasswordException') throw new Error('This PDF is password protected. Remove the password and try again.');
    throw new Error(/took too long/.test(e?.message) ? e.message : 'This PDF could not be read. It may be damaged.');
  }
  const close = () => { task.destroy(); };
  if (!doc.numPages || doc.numPages > PDF_MAX_PAGES) { const n = doc.numPages; close(); throw new Error(n ? `This PDF has ${n} pages. The limit is ${PDF_MAX_PAGES}. Split it into smaller PDFs.` : 'This PDF has no pages that can be shown.'); }
  const canvas = document.createElement('canvas');
  return {
    pages: doc.numPages, close: () => { canvas.width = 0; close(); },
    async draw(n, box) {
      try {
        const page = await inTime(doc.getPage(n)); const one = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: Math.min(box.width / one.width, box.height / one.height) });
        canvas.width = Math.max(1, Math.floor(viewport.width)); canvas.height = Math.max(1, Math.floor(viewport.height));
        await inTime(page.render({ canvas, viewport, background: '#ffffff', intent: 'print' }).promise); // print: does not wait for the next picture of the screen, so it also goes on in a tab behind
        page.cleanup();
        return canvas;
      } catch (e) { throw new Error(/took too long/.test(e?.message) ? e.message : 'This PDF could not be converted. It may be damaged or use something unsupported.'); }
    },
  };
}
