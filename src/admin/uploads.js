/**
 * Every upload of the admin goes through here. On the Pi and on Windows the file is simply sent, and the server makes it ready. The cloud
 * version has no program for that, so there this page does it before sending: turned the right way up, made to fit the screen, JPEG, and
 * nothing of what the phone wrote into it (place, time). The server checks what arrives (cloud/native/app/swaps/cloudUploads.mjs).
 */
import { hasLine } from '../shared/liveLine.js';
import { getCsrfToken } from './components/look/kit.jsx';
import { fileKind, notForTv, LIMITS } from '../shared/pictureFile.js';
import { uploadBox } from '../shared/screenSize.js';
import { isPdfBuffer, PDF_MAX_BYTES } from '../shared/pdfPages.js';

const UNREADABLE = 'That picture could not be read. Try another one.';
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

/** Sends one request; throws what the server says. One that is refused because the server is busy is tried again. */
async function send(method, url, body, fallback, tries = 1) {
  const res = await fetch(url, { method, headers: { 'X-CSRF-Token': getCsrfToken(), ...(body && !(body instanceof Blob) && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}) }, credentials: 'same-origin', body: body && !(body instanceof Blob) && !(body instanceof FormData) ? JSON.stringify(body) : body });
  if (res.ok) return res.json().catch(() => ({}));
  if (tries > 1 && [429, 502, 503].includes(res.status)) { await wait(Math.min(60, Number(res.headers.get('retry-after')) || 4) * 1000); return send(method, url, body, fallback, tries - 1); }
  const data = await res.json().catch(() => ({}));
  throw Object.assign(new Error(data.error || fallback || `Upload failed (${res.status})`), { status: res.status });
}
const form = (parts) => { const f = new FormData(); for (const [k, v, name] of parts) if (v) { if (name) f.append(k, v, name); else f.append(k, v); } return f; };

// ── Making a picture ready ──────────────────────────────────────────────────
/** The picture as the browser shows it: a phone's "turn me this way" is already done. */
async function open(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode();
    if (!img.naturalWidth || !img.naturalHeight) throw new Error('empty');
    return img;
  } catch { throw new Error(UNREADABLE); } finally { setTimeout(() => URL.revokeObjectURL(url), 60_000); }
}
/** Draws a part of `from` on a new canvas of w x h, in halves, because one big step makes a picture jagged. */
function draw(from, [x, y, sw, sh], w, h, { clear = false } = {}) {
  let src = from; let part = [x, y, sw, sh];
  const step = (cw, ch) => {
    const c = document.createElement('canvas'); c.width = cw; c.height = ch;
    const g = c.getContext('2d', { alpha: clear }); if (!g) throw new Error(UNREADABLE);
    if (!clear) { g.fillStyle = '#000'; g.fillRect(0, 0, cw, ch); }
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.drawImage(src, ...part, 0, 0, cw, ch);
    if (src !== from) src.width = 0; // gives the memory back now (iPhones have little)
    src = c; part = [0, 0, cw, ch];
  };
  while (part[2] > w * 2 && part[3] > h * 2) step(Math.max(w, Math.ceil(part[2] / 2)), Math.max(h, Math.ceil(part[3] / 2)));
  step(w, h);
  return src;
}
const fit = (w, h, box) => { const k = Math.min(1, box.width / w, box.height / h); return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))]; };
const cover = (w, h, cw, ch, top = 0.5) => { const k = Math.min(w / cw, h / ch); return [(w - cw * k) / 2, (h - ch * k) * top, cw * k, ch * k]; };
const toFile = (canvas, type = 'image/jpeg', quality = 0.85) => new Promise((ok, no) => { canvas.toBlob((b) => (b ? ok(b) : no(new Error(UNREADABLE))), type, quality); });

/** The colour most of the picture has, counted as sharp does it on the Pi: 16 steps per colour, the fullest one wins. */
export function mainColor(rgba) {
  const n = new Uint32Array(4096); let best = 0;
  for (let i = 0; i + 3 < rgba.length; i += 4) { const k = ((rgba[i] >> 4) << 8) | ((rgba[i + 1] >> 4) << 4) | (rgba[i + 2] >> 4); if (++n[k] > n[best]) best = k; }
  return `rgb(${(best >> 8) * 16 + 8},${((best >> 4) & 15) * 16 + 8},${(best & 15) * 16 + 8})`;
}
/** The blurred copy of 64 x 36 behind a picture while it loads: made very small and big again (not every browser can blur a canvas). */
function blurred(c, w, h) { return toFile(draw(draw(c, cover(w, h, 64, 36), 8, 5), [0, 0, 8, 5], 64, 36), 'image/jpeg', 0.6); }

/** What the server needs for one picture. `from`: an <img> or a canvas. */
async function ready(from, w, h, box) {
  const [cw, ch] = fit(w, h, box); const c = draw(from, [0, 0, w, h], cw, ch);
  const [sw, sh] = fit(cw, ch, { width: 200, height: 200 }); const small = draw(c, [0, 0, cw, ch], sw, sh);
  const color = mainColor(small.getContext('2d').getImageData(0, 0, sw, sh).data);
  return { media: await toFile(c), blur: await blurred(c, cw, ch), color };
}
/** What the file is, from its first bytes. An iPhone photo (HEIC) and the like are refused with what to do about it. */
async function kindOf(file) {
  const first = new Uint8Array(await file.slice(0, 64).arrayBuffer()); const no = notForTv(first);
  if (no) throw new Error(no);
  return fileKind(first);
}
const checkedKind = async (file) => { if (!['jpeg', 'png', 'webp'].includes(await kindOf(file))) throw new Error('Use a JPEG, PNG or WebP picture.'); };

/** The box pictures are made to fit into, as the server of the Pi works it out. */
const screenBox = async () => { const s = await (await fetch('/api/state', { credentials: 'same-origin' })).json(); return uploadBox(s.screenDisplay, s.settings?.orientation); };

// ── The uploads ─────────────────────────────────────────────────────────────
/** A GIF, a video or a PDF: begin, bring the bytes, finish. What went wrong on the way is thrown away on the server too. */
async function inSteps(start, bring) {
  const { id } = await send('POST', '/api/upload/begin', start);
  try { await bring(id); return await send('POST', `/api/upload/${id}/finish`, form(await bring.last?.() ?? []), undefined, 3); } catch (e) { send('POST', `/api/upload/${id}/cancel`).catch(() => {}); throw e; }
}
async function bigFile(file, kind) {
  if (file.size > LIMITS.bigBytes) throw new Error('File too large. Maximum size is 50 MB.');
  let blur = null;
  if (kind === 'gif') { const img = await open(file); blur = await blurred(img, img.naturalWidth, img.naturalHeight); }
  const bring = (id) => send('PUT', `/api/upload/${id}/file`, file.slice(0, file.size, 'application/octet-stream'), undefined, 3);
  bring.last = () => [['blur', blur, 'blur.jpg']];
  return inSteps({ kind, bytes: file.size }, bring);
}
async function pdf(file, box) {
  if (file.size > PDF_MAX_BYTES) throw new Error(`This PDF is too big. The limit is ${Math.round(PDF_MAX_BYTES / 1048576)} MB.`);
  const { openPdf } = await import('./pdfReader.js'); // big: only fetched by somebody who adds a PDF
  const doc = await openPdf(new Uint8Array(await file.arrayBuffer()));
  try {
    return await inSteps({ kind: 'pages', pages: doc.pages }, async (id) => {
      let waiting = []; let bytes = 0;
      const flush = async (next) => { if (waiting.length) await send('POST', `/api/upload/${id}/pages?from=${next - waiting.length}`, form(waiting.map((b) => ['page', b, 'page.jpg'])), undefined, 4); waiting = []; bytes = 0; };
      for (let n = 1; n <= doc.pages; n++) {
        const page = await toFile(await doc.draw(n, box));
        if (waiting.length === LIMITS.pagesAtOnce || bytes + page.size > 6e6) await flush(n);
        waiting.push(page); bytes += page.size;
      }
      await flush(doc.pages + 1);
    });
  } finally { doc.close(); }
}

/** A picture, GIF, video or PDF for the library -> what POST /api/upload answers. `box` = the screen's size (uploadBox), when the caller knows it. */
export async function uploadMedia(file, screen) {
  if (!hasLine()) return send('POST', '/api/upload', form([['media', file]]));
  const kind = await kindOf(file);
  if (['gif', 'mp4', 'webm'].includes(kind)) return bigFile(file, kind);
  const box = screen ?? await screenBox();
  if (isPdfBuffer(new Uint8Array(await file.slice(0, 1024).arrayBuffer()))) return pdf(file, box);
  if (!kind) throw new Error('Allowed: JPEG, PNG, WebP, GIF, MP4, WebM, PDF');
  const img = await open(file); const p = await ready(img, img.naturalWidth, img.naturalHeight, box);
  return send('POST', '/api/upload', form([['media', p.media, 'picture.jpg'], ['blur', p.blur, 'blur.jpg'], ['color', p.color]]), undefined, 3);
}
/** The photo of a rebbi or guest: 800 pixels, and a small square one that keeps the upper part (the face). */
export async function uploadSpeakerPhoto(file) {
  const fallback = 'The picture could not be added.';
  if (!hasLine()) return send('POST', '/api/shiurim/photo', form([['photo', file]]), fallback);
  await checkedKind(file);
  const img = await open(file); const [w, h] = [img.naturalWidth, img.naturalHeight];
  const full = await toFile(draw(img, [0, 0, w, h], ...fit(w, h, { width: LIMITS.photo, height: LIMITS.photo })), 'image/jpeg', 0.84);
  const thumb = await toFile(draw(img, cover(w, h, LIMITS.thumb, LIMITS.thumb, 0.25), LIMITS.thumb, LIMITS.thumb), 'image/jpeg', 0.78);
  return send('POST', '/api/shiurim/photo', form([['photo', full, 'photo.jpg'], ['thumb', thumb, 'thumb.jpg']]), fallback);
}
/** The logo: an SVG as it is; a picture at most 1024 pixels, and what is see-through stays see-through. */
export async function uploadLogo(file) {
  const LOGO_BYTES = 2 * 1024 * 1024; const tooBig = 'Logo must be under 2 MB.';
  const kind = hasLine() ? await kindOf(file) : null;
  if (!['jpeg', 'png', 'webp'].includes(kind)) { if (file.size > LOGO_BYTES) throw new Error(tooBig); return send('POST', '/api/logo', form([['logo', file]]), 'Logo upload failed.'); }
  const img = await open(file); const [w, h] = [img.naturalWidth, img.naturalHeight];
  const c = draw(img, [0, 0, w, h], ...fit(w, h, { width: 1024, height: 1024 }), { clear: kind !== 'jpeg' });
  let out = await toFile(c, kind === 'jpeg' ? 'image/jpeg' : 'image/png', 0.9);
  if (out.size > LOGO_BYTES) out = await toFile(c, 'image/webp', 0.9); // a browser that can not make one gives a PNG again
  if (out.size > LOGO_BYTES) throw new Error(tooBig);
  return send('POST', '/api/logo', form([['logo', out, `logo.${out.type.slice(6)}`]]), 'Logo upload failed.');
}
