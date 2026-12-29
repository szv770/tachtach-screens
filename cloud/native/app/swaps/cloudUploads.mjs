/**
 * Instead of src/server/cloudUploads.js: /api/upload in the cloud version (sign-in, CSRF and the "Add pictures" permission come before it).
 *
 *   POST /api/upload                 one picture, made ready by the admin page (`media`, `blur`, `color`), or a small one as it is (AI)
 *   POST /api/upload/begin           { kind: 'gif' | 'mp4' | 'webm', bytes } or { kind: 'pages', pages } -> { id }
 *   PUT  /api/upload/:id/file        the GIF or video: the front door puts it straight into the bucket (src/files.mjs)
 *   POST /api/upload/:id/pages?from= up to six pages of a PDF, as JPEGs (`page`)
 *   POST /api/upload/:id/finish      looks at what came and only then puts it in the library (`blur` for a GIF)
 *   POST /api/upload/:id/cancel
 */
import crypto from 'node:crypto';
import { Router } from 'express';
import * as files from '../../../../src/server/fileStore.js';
import { readJSON, updateJSON } from '../../../../src/server/storage.js';
import { clientError } from '../../../../src/server/safeError.js';
import { LIMITS, fileKind, notForTv, gifSize } from '../../../../src/shared/pictureFile.js';
import { PDF_MAX_PAGES, pageFilename } from '../../../../src/shared/pdfPages.js';
import { taking, checked } from './sent.mjs';

const COMING = 'files-coming.json'; // what has begun and is not finished: { "<id>": { kind, bytes, by, at, sending, pages, done: { "<n>": [bytes, width, height] } } }
const MIN = 60_000; const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const MOST = 3; // begun by one person at the same time; that person's oldest one makes room for a fourth
/** Nobody goes on with it: no news for a quarter of an hour. A file that is on its way says nothing until it is there. */
const left = (c, now) => Math.abs(now - c.at) > (c.sending ? 60 : 15) * MIN;
const BIG = { gif: 'gif', mp4: 'video', webm: 'video' };
const blurName = (id) => `${id}-blur.jpg`;
const smallBlur = (buf) => checked(buf, { types: ['jpeg'], side: 64 }).clean;

const run = (fn) => async (req, res) => {
  try { await fn(req, res); } catch (e) {
    if (!e.clientSafe) console.error('[upload]', e.message);
    if (!res.headersSent) res.status(e.clientSafe ? e.status || 400 : 500).json({ error: e.clientSafe ? e.message : 'The file could not be saved. Please try again.' });
  }
};
const gone = () => Object.assign(clientError('That upload is not known any more. Start again.'), { status: 404 });
const find = async (id) => { const c = ID.test(id) ? (await readJSON(COMING))?.[id] : null; if (!c) throw gone(); return c; };
const namesOf = (id, c) => (c.kind === 'pages' ? Object.keys(c.done).map((n) => pageFilename(id, Number(n))) : [`${id}.${c.kind}`]);
/** Nobody can go on with it from now on. False when somebody else was faster. */
const take = async (id) => { let had = false; await updateJSON(COMING, (all) => { had = Object.hasOwn(all, id); const { [id]: _, ...rest } = all; return rest; }, () => ({})); return had; };
const drop = async (id, c) => { if (await take(id)) await files.remove('uploads', namesOf(id, c)); };

const finishing = new Set(); // between "nobody can go on with it" and "it is in the library"
/** The front door put a file into the bucket: was it cancelled, or did it make room, while it was on its way? Then it goes again (src/files.mjs). */
export async function fileCame(name) {
  const id = name.split('.')[0]; if (finishing.has(id) || Object.hasOwn((await readJSON(COMING)) ?? {}, id) || await files.has('uploads', name)) return true;
  await files.remove('uploads', name); return false;
}

const router = Router();

router.post('/', taking([{ name: 'media', maxCount: 1 }, { name: 'blur', maxCount: 1 }], { bytes: LIMITS.bytes }, async (req, res, sent) => {
  const [media] = sent('media'); const [blur] = sent('blur'); const id = crypto.randomUUID();
  if (!media) throw clientError('No file provided. Select a file first.');
  if (blur && blur.length > LIMITS.blurBytes) throw clientError('Upload rejected.');
  const p = blur ? checked(media, { types: ['jpeg'], side: LIMITS.side }) : cloudUploads.asItIs(media);
  const filename = `${id}.${p.type === 'jpeg' ? 'jpg' : p.type}`; const size = { width: p.width, height: p.height };
  await files.putAll('uploads', [{ name: filename, bytes: p.clean, ...size }, ...(blur ? [{ name: blurName(id), bytes: smallBlur(blur) }] : [])]);
  const color = /^rgb\(\d{1,3},\d{1,3},\d{1,3}\)$/.exec(String(req.body?.color ?? ''))?.[0];
  res.status(201).json({ id, filename, blurFilename: blur ? blurName(id) : undefined, ...size, dominantColor: color, mediaType: 'image' });
}));

router.post('/begin', run(async (req, res) => {
  const { kind, bytes, pages } = req.body ?? {}; const id = crypto.randomUUID();
  const whole = (n, most) => Number.isSafeInteger(n) && n > 0 && n <= most;
  if (kind === 'pages' ? !whole(pages, PDF_MAX_PAGES) : !Object.hasOwn(BIG, String(kind)) || !whole(bytes, LIMITS.bigBytes)) {
    throw Object.assign(clientError(kind === 'pages' ? `A PDF can have up to ${PDF_MAX_PAGES} pages.` : 'Use a GIF, MP4 or WebM of up to 50 MB.'), { status: Number(bytes) > LIMITS.bigBytes ? 413 : 400 });
  }
  await files.mustFit(kind === 'pages' ? pages * 500_000 : bytes); await files.firstList('uploads');
  const now = Date.now(); const by = req.user.id; let old = [];
  await updateJSON(COMING, (all) => {
    const begun = Object.entries(all).sort(([, a], [, b]) => a.at - b.at); const mine = begun.filter(([, c]) => c.by === by && !left(c, now));
    old = [...begun.filter(([, c]) => left(c, now)), ...mine.slice(0, Math.max(0, mine.length - MOST + 1))]; const gone = new Set(old.map(([k]) => k));
    return { ...Object.fromEntries(begun.filter(([k]) => !gone.has(k))), [id]: { kind, by, at: now, ...(kind === 'pages' ? { pages, done: {} } : { bytes }) } };
  }, () => ({}));
  for (const [k, c] of old) await files.remove('uploads', namesOf(k, c));
  res.status(201).json({ id });
}));

router.put('/:id/file', run(async (req, res) => {
  const c = await find(req.params.id); if (c.kind === 'pages') throw gone();
  await updateJSON(COMING, (all) => (Object.hasOwn(all, req.params.id) ? { ...all, [req.params.id]: { ...all[req.params.id], at: Date.now(), sending: true } } : all), () => ({}));
  res.set({ 'x-tt-in': `uploads/${req.params.id}.${c.kind}`, 'x-tt-bytes': String(c.bytes) }).status(204).end();
}));

router.post('/:id/pages', taking([{ name: 'page', maxCount: LIMITS.pagesAtOnce }], { bytes: LIMITS.pageBytes }, async (req, res, sent) => {
  const { id } = req.params; const c = await find(id); const from = Number(req.query.from); const got = sent('page');
  if (c.kind !== 'pages' || !got.length || !Number.isInteger(from) || from < 1 || from + got.length - 1 > c.pages) throw clientError('Upload rejected.');
  const list = got.map((b, i) => { const p = checked(b, { types: ['jpeg'], side: LIMITS.side }); return { n: from + i, name: pageFilename(id, from + i), bytes: p.clean, width: p.width, height: p.height }; });
  await files.mustFit(list.reduce((n, p) => n + p.bytes.length, 0));
  for (const p of list) await __host.files.put('uploads', p.name, p.bytes);
  let there = true;
  await updateJSON(COMING, (all) => {
    if (!Object.hasOwn(all, id)) { there = false; return all; }
    return { ...all, [id]: { ...all[id], at: Date.now(), done: { ...all[id].done, ...Object.fromEntries(list.map((p) => [p.n, [p.bytes.length, p.width, p.height]])) } } };
  }, () => ({}));
  if (!there) { await files.remove('uploads', list.map((p) => p.name)); throw gone(); }
  res.json({ success: true });
}));

router.post('/:id/finish', taking([{ name: 'blur', maxCount: 1 }], { bytes: LIMITS.blurBytes }, async (req, res, sent) => {
  const { id } = req.params; const c = await find(id);
  if (c.kind === 'pages') {
    if (Object.keys(c.done).length !== c.pages) throw clientError('Some pages did not arrive. Try again.');
    if (!(await take(id))) throw gone();
    const list = Array.from({ length: c.pages }, (_, i) => { const [bytes, width, height] = c.done[i + 1]; return { name: pageFilename(id, i + 1), bytes, width, height }; });
    await files.note('uploads', list);
    return res.status(201).json({ id, filename: list[0].name, pages: c.pages, width: list[0].width, height: list[0].height, mediaType: 'pdf', pageFilenames: list.map((p) => p.name) });
  }
  const name = `${id}.${c.kind}`; const there = await __host.files.look('uploads', name);
  if (!there) throw clientError('The file did not arrive. Try again.');
  const size = c.kind === 'gif' ? gifSize(there.first) : {};
  const wrong = there.size !== c.bytes || fileKind(there.first) !== c.kind ? notForTv(there.first) ?? 'That file is not a GIF, MP4 or WebM, or it did not arrive whole.'
    : !size ? 'That picture could not be read. Try another one.' : size.width * size.height > LIMITS.gifPixels ? 'That GIF is too large. Make it smaller and try again.' : null;
  if (wrong) { await drop(id, c); throw clientError(wrong); }
  const [blur] = sent('blur'); const small = c.kind === 'gif' && blur ? smallBlur(blur) : null;
  finishing.add(id);
  try {
    if (!(await take(id))) throw gone();
    if (small) await files.put('uploads', blurName(id), small);
    await files.note('uploads', [{ name, bytes: c.bytes, ...size }]);
  } finally { finishing.delete(id); }
  return res.status(201).json({ id, filename: name, ...(small ? { blurFilename: blurName(id) } : {}), ...size, mediaType: BIG[c.kind] });
}));

router.post('/:id/cancel', run(async (req, res) => { await drop(req.params.id, await find(req.params.id)); res.json({ success: true }); }));
router.use((_req, res) => res.status(404).json({ error: 'Not found' }));

export const cloudUploads = {
  router,
  /** A picture nobody could make ready (the AI connector has no browser): only a small one, and it is kept as it is. */
  asItIs(buf) {
    if (fileKind(buf) === 'gif') throw clientError('A GIF can only be added on the Media page.');
    const hint = ' Send a smaller copy, or add it on the Media page, which makes it smaller by itself.';
    if (buf.length > LIMITS.aiBytes) throw clientError(`That picture is too big (the most is ${LIMITS.aiBytes / 1e6} MB).${hint}`);
    return checked(buf, { side: LIMITS.aiSide, hint });
  },
  cleanLogo: (buf) => checked(buf, { side: 4096 }).clean,
};
