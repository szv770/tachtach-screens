/**
 * add_picture: put a picture on the TV as a slide.
 *
 * The picture comes from an https address (fetched by the box with safeFetch: only public addresses, every redirect re-checked,
 * size and time capped) or as base64 data (small pictures only). Either way it goes through the SAME upload route the admin's
 * Media page uses (POST /api/upload: type sniff, pixel budget, shrink to the screen's size, blur placeholder, media gate), and the
 * slide is saved with PUT /api/slides, so access (media + slides), limits, the "by AI" History line and Undo all apply.
 */
import crypto from 'node:crypto';
import { apiOk, ToolError, result, clip } from './common.js';
import { safeFetch, resolvePublic } from '../../safeFetch.js';
import { readHeader } from '../../imageLimits.js';
import { cloudUploads } from '../../cloudUploads.js';
import { MAX_PICTURE_BYTES, MAX_BASE64_CHARS } from '../../../shared/pictureLimits.js';

const FETCH_TIMEOUT_MS = 20_000;

/** What the bytes really are (the claimed type is never trusted). */
export function sniffImage(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: 'image/png', ext: 'png' };
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  if (/^GIF8[79]a/.test(buf.subarray(0, 6).toString('latin1'))) return { mime: 'image/gif', ext: 'gif' };
  return null;
}
const WRONG_TYPE = 'That is not a JPEG, PNG, WebP or GIF picture.';

/** Decode base64 (also a data: URL), refusing anything over the size cap. */
export function decodeBase64(text) {
  const s = String(text || '').replace(/^data:[^;,]*;base64,/i, '').replace(/\s+/g, '');
  if (!s) throw new ToolError('imageBase64 is empty.');
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(s)) throw new ToolError('imageBase64 is not valid base64.');
  if (s.length > MAX_BASE64_CHARS) throw new ToolError(`That picture is too big to send as data (the most is ${MAX_PICTURE_BYTES / 1024 / 1024} MB). Use imageUrl instead, or send a smaller picture.`);
  return Buffer.from(s, 'base64');
}

function checkSource(args) {
  const given = [args.imageUrl, args.imageBase64].filter((v) => v !== undefined && v !== '');
  if (given.length !== 1) throw new ToolError('Give exactly one of imageUrl (an https address) or imageBase64 (the picture itself, small).');
  if (args.imageUrl !== undefined) {
    let u;
    try { u = new URL(args.imageUrl); } catch { throw new ToolError('imageUrl is not a web address.'); }
    if (u.protocol !== 'https:') throw new ToolError('imageUrl must start with https://');
    if (u.username || u.password) throw new ToolError('Addresses with a login in them are not allowed.');
    return u;
  }
  return null;
}

async function plan(ctx, args) {
  const out = { ok: false, warnings: [], errors: [], sentence: '' };
  for (const cap of ['media.upload', 'slides.edit']) {
    if (!ctx.caps.includes(cap)) { out.errors.push(`Adding a picture needs the "${cap === 'media.upload' ? 'Add pictures and videos' : 'Change the slides'}" access, which the person who made this connection does not have.`); return out; }
  }
  let url; let size = '';
  try {
    url = checkSource(args);
    if (url) await resolvePublic(url.hostname);            // only public addresses; the real fetch re-checks every hop
    else {
      const buf = decodeBase64(args.imageBase64);
      const kind = sniffImage(buf);
      if (!kind) throw new ToolError(WRONG_TYPE);
      const h = cloudUploads ? cloudUploads.asItIs(buf) : await readHeader(buf);
      size = ` (${h.width}x${h.height}, ${kind.ext.toUpperCase()}, ${Math.round(buf.length / 1024)} KB)`;
    }
  } catch (e) {
    if (e instanceof ToolError) { out.errors.push(e.message); return out; }
    if (e?.clientSafe || e?.status) { out.errors.push(e.message); return out; }
    throw e;
  }
  const seconds = args.seconds ?? 10;
  const where = (args.position || 'last') === 'first' ? 'the START of the rotation (it shows next)' : 'the END of the rotation';
  out.ok = true;
  out.sentence = `Add a picture slide${args.label ? ` “${clip(args.label, 60)}”` : ''}${url ? ` from ${url.hostname}` : size} at ${where}, ${seconds} seconds each time, ${args.fullscreen ? 'using the whole screen (side column hidden)' : 'with the usual side column'}, picture ${args.displayMode === 'fill' ? 'cropped to fill' : args.displayMode === 'stretch' ? 'stretched' : 'shown whole'}.`;
  if (url) out.warnings.push('The picture is downloaded from that address only when you add it, so it cannot be checked until then; if it is not a real picture nothing is added.');
  out.warnings.push('The picture stays in the rotation until someone switches it off or removes it (set_slide_enabled), and it joins the TV straight away.');
  return out;
}

async function fetchPicture(url) {
  let res;
  try {
    res = await safeFetch(url.toString(), { httpsOnly: true, maxBytes: MAX_PICTURE_BYTES, timeoutMs: FETCH_TIMEOUT_MS, maxRedirects: 3, headers: { accept: 'image/jpeg,image/png,image/webp,image/gif,*/*;q=0.5', 'user-agent': 'TachTach-Screens picture fetch' } });
  } catch (e) {
    throw new ToolError(e?.clientSafe || e?.status ? e.message : 'The picture could not be downloaded from that address (it may be too big, slow, or not a picture).');
  }
  if (!res.ok) throw new ToolError(`That address answered with an error (${res.status}).`);
  return res.body;
}

export const addPicture = {
  plan,
  async apply(ctx, args) {
    const p = await plan(ctx, args);
    if (!p.ok) throw new ToolError(p.errors.join(' '));
    const url = checkSource(args);
    const buf = url ? await (ctx.fetchImage || fetchPicture)(url) : decodeBase64(args.imageBase64);
    if (buf.length > MAX_PICTURE_BYTES) throw new ToolError('That picture is too big.');
    const kind = sniffImage(buf);
    if (!kind) throw new ToolError(WRONG_TYPE);

    const up = await ctx.upload('/api/upload', { field: 'media', filename: `ai-${crypto.randomBytes(4).toString('hex')}.${kind.ext}`, contentType: kind.mime, buffer: buf });
    if (up.status !== 201 || !up.body?.id) throw new ToolError(up.body?.error || (up.status === 403 ? 'That is not allowed for this connection.' : `The screen could not accept that picture (error ${up.status}).`));
    const m = up.body;

    const row = {
      id: crypto.randomUUID(),
      type: 'IMAGE_SLIDE',
      mediaId: m.id,
      mediaType: m.mediaType,
      imageUrl: `/uploads/${m.filename}`,
      blurUrl: m.blurFilename ? `/uploads/${m.blurFilename}` : undefined,
      dominantColor: m.dominantColor,
      displayMode: args.displayMode || 'fit',
      edgeTreatment: (args.displayMode || 'fit') === 'fit' ? 'blur' : undefined,
      fullscreen: !!args.fullscreen,
      label: args.label || undefined,
      enabled: true,
      duration: args.seconds ?? 10,
      isGif: m.mediaType === 'gif',
    };
    try {
      const list = await apiOk(ctx, 'GET', '/api/slides');
      const next = Array.isArray(list) ? [...list] : [];
      if (args.position === 'first') next.unshift(row); else next.push(row);
      await apiOk(ctx, 'PUT', '/api/slides', next);
    } catch (e) {
      await ctx.api('DELETE', `/api/media/${encodeURIComponent(m.id)}`).catch(() => {}); // do not leave the file behind
      throw e;
    }
    return result({ done: true, slideId: row.id, what: p.sentence, undo: 'If this was a mistake: read_history, then undo_change with its undoId (or switch it off with set_slide_enabled).' });
  },
};
