/**
 * What a picture or video file really is, read from its first bytes, without a picture program (Cloudflare has none; the Pi uses sharp).
 * Pure, works on Uint8Array and Buffer, and never trusts a length in the file: anything odd is "not a picture" (null), never a crash or
 * an endless loop (test/pictureFile.test.js feeds it broken files).
 *
 * readPicture() also gives a copy without what a phone writes into a picture: where it was taken, when, by which phone, comments, small
 * previews. Only the pixels, the colour profile and "turn me this way" stay.
 */
const be16 = (b, i) => (b[i] << 8) | b[i + 1];
const be32 = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const le16 = (b, i) => b[i] | (b[i + 1] << 8);
const le24 = (b, i) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
const le32 = (b, i) => ((b[i + 3] << 24) | (b[i + 2] << 16) | (b[i + 1] << 8) | b[i]) >>> 0;
const text = (b, i, n) => { let s = ''; for (let k = i; k < i + n && k < b.length; k++) s += String.fromCharCode(b[k]); return s; };

/** Writes pieces of a file one after the other. */
function writer(size) {
  const out = new Uint8Array(size); let n = 0;
  return { add(part) { out.set(part, n); n += part.length; }, done: () => out.subarray(0, n) };
}

// ── JPEG ────────────────────────────────────────────────────────────────────
/** 1 to 8, from the Exif block that starts at `i` and ends before `end`: how the picture has to be turned. Anything unclear is 1. */
function orientationOf(b, i, end) {
  if (text(b, i, 6) !== 'Exif\0\0') return 1;
  const t = i + 6; const little = text(b, t, 2) === 'II';
  if (!little && text(b, t, 2) !== 'MM') return 1;
  const u16 = (p) => (p + 2 <= end ? (little ? le16(b, p) : be16(b, p)) : -1);
  const u32 = (p) => (p + 4 <= end ? (little ? le32(b, p) : be32(b, p)) : -1);
  const dir = t + u32(t + 4);
  const count = dir > t ? Math.min(u16(dir), 500) : -1;
  for (let k = 0; k < count; k++) {
    const e = dir + 2 + k * 12;
    if (u16(e) === 0x0112) { const v = u16(e + 8); return v >= 1 && v <= 8 ? v : 1; }
  }
  return 1;
}
/** An Exif block that says only this. */
const turnBlock = (o) => Uint8Array.from([0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, o, 0, 0, 0, 0, 0, 0]);

function readJpeg(b) {
  const out = writer(b.length + 40); out.add(b.subarray(0, 2));
  let i = 2; let width = 0; let height = 0; let orientation = 1; let scans = 0; let turned = false;
  const turn = () => { if (!turned && orientation > 1) out.add(turnBlock(orientation)); turned = true; };
  while (i + 1 < b.length) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m === 0xd9) {
      if (!width || !scans) return null;
      out.add(b.subarray(i, i + 2)); // what lies behind the end (a film, a second picture) stays behind
      const lying = orientation >= 5;
      return { type: 'jpeg', width: lying ? height : width, height: lying ? width : height, animated: false, clean: out.done() };
    }
    if (m < 0xc0 || (m >= 0xd0 && m <= 0xd8)) return null;
    const len = i + 4 <= b.length ? be16(b, i + 2) : 0; const end = i + 2 + len;
    if (len < 2 || end > b.length) return null;
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) {
      if (width || len < 8) return null; // two sizes in one picture
      height = be16(b, i + 5); width = be16(b, i + 7);
      if (!width || !height) return null;
    }
    if (m === 0xe1 && orientation === 1 && !turned) orientation = orientationOf(b, i + 4, end);
    // Kept: JFIF, the colour profile, how the colours are stored. Dropped: Exif, XMP, IPTC, further pictures, comments.
    const keep = m < 0xe0 || m === 0xe0 || m === 0xee || (m === 0xe2 && text(b, i + 4, 11) === 'ICC_PROFILE');
    if (keep) { if (m !== 0xe0) turn(); out.add(b.subarray(i, end)); }
    i = end;
    if (m !== 0xda) continue;
    if (!width) return null;
    scans++;
    for (let from = i; ;) { // the pixels: up to the next real mark
      const at = b.indexOf(0xff, i);
      if (at < 0 || at + 1 >= b.length) return null; // cut off
      const n = b[at + 1];
      if (n === 0 || (n >= 0xd0 && n <= 0xd7)) { i = at + 2; continue; }
      if (n === 0xff) { i = at + 1; continue; }
      out.add(b.subarray(from, at)); i = at; break;
    }
  }
  return null;
}

// ── PNG ─────────────────────────────────────────────────────────────────────
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** What the pixels need. Not in it: text, time, Exif, and the frames of a moving PNG (it stands still then). */
const PNG_KEEP = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'sBIT', 'bKGD', 'pHYs']);
function readPng(b) {
  const out = writer(b.length); out.add(b.subarray(0, 8));
  let i = 8; let width = 0; let height = 0; let animated = false; let pixels = false;
  while (i + 12 <= b.length) {
    const len = be32(b, i); const type = text(b, i + 4, 4); const end = i + 12 + len;
    if (end > b.length || (i === 8) !== (type === 'IHDR')) return null;
    if (type === 'IHDR') { if (len !== 13) return null; width = be32(b, i + 8); height = be32(b, i + 12); if (!width || !height) return null; }
    if (type === 'acTL') animated = true;
    if (type === 'IDAT') pixels = true;
    if (PNG_KEEP.has(type)) out.add(b.subarray(i, end));
    if (type === 'IEND') return pixels ? { type: 'png', width, height, animated, clean: out.done() } : null;
    i = end;
  }
  return null;
}

// ── WebP ────────────────────────────────────────────────────────────────────
const WEBP_KEEP = new Set(['VP8 ', 'VP8L', 'VP8X', 'ALPH', 'ICCP', 'ANIM', 'ANMF']);
function readWebp(b) {
  const stop = Math.min(b.length, 8 + le32(b, 4));
  const out = writer(b.length + 1); out.add(b.subarray(0, 12));
  let i = 12; let width = 0; let height = 0; let animated = false; let pixels = false; let at = 12;
  const see = (w, h) => { width = Math.max(width, w); height = Math.max(height, h); };
  while (i + 8 <= stop) {
    const type = text(b, i, 4); const len = le32(b, i + 4); const d = i + 8; const end = d + len + (len % 2);
    if (d + len > b.length || (i === 12 && !['VP8 ', 'VP8L', 'VP8X'].includes(type))) return null;
    if (type === 'VP8X') { if (len < 10) return null; see(1 + le24(b, d + 4), 1 + le24(b, d + 7)); }
    if (type === 'VP8 ') { if (len < 10 || b[d + 3] !== 0x9d || b[d + 4] !== 1 || b[d + 5] !== 0x2a) return null; see(le16(b, d + 6) & 0x3fff, le16(b, d + 8) & 0x3fff); pixels = true; }
    if (type === 'VP8L') { if (len < 5 || b[d] !== 0x2f) return null; const v = le32(b, d + 1); see(1 + (v & 0x3fff), 1 + ((v >>> 14) & 0x3fff)); pixels = true; }
    if (type === 'ANMF') { animated = true; pixels = true; }
    if (WEBP_KEEP.has(type)) {
      const part = b.slice(i, Math.min(end, b.length));
      if (type === 'VP8X') part[8] &= ~0x0c; // "has Exif" and "has XMP": not any more
      out.add(part); at += part.length; if (part.length < 8 + len + (len % 2)) { out.add(Uint8Array.of(0)); at++; }
    }
    i = end;
  }
  if (!pixels || !width || !height) return null;
  const clean = out.done(); const size = at - 8;
  for (let k = 0; k < 4; k++) clean[4 + k] = (size >>> (8 * k)) & 255;
  return { type: 'webp', width, height, animated, clean };
}

/** Files of a phone or a Mac that begin like an MP4 but that a TV can not show. */
const NOT_FOR_TV = [
  [/^(hei[cxms]|hev[cxms]|mif1|msf1)$/, 'This is an iPhone photo (HEIC). Save it as JPEG first, then add that one.'],
  [/^avi[fs]$/, 'This is an AVIF picture. Save it as JPEG or PNG first, then add that one.'],
  [/^qt  $/, 'This is a MOV video from an iPhone or a Mac. Save it as MP4 first, then add that one.'],
];
/** What a person who picked such a file reads, or null. */
export const notForTv = (b) => (b?.length >= 12 && text(b, 4, 4) === 'ftyp' && NOT_FOR_TV.find(([brand]) => brand.test(text(b, 8, 4)))?.[1]) || null;

/** 'jpeg' | 'png' | 'webp' | 'gif' | 'mp4' | 'webm' | null, from the first bytes alone (64 are enough). */
export function fileKind(b) {
  if (!b || b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (PNG.every((x, i) => b[i] === x)) return 'png';
  if (text(b, 0, 4) === 'RIFF' && text(b, 8, 4) === 'WEBP') return 'webp';
  if (/^GIF8[79]a$/.test(text(b, 0, 6))) return 'gif';
  if (text(b, 4, 4) === 'ftyp') return notForTv(b) ? null : 'mp4';
  if (be32(b, 0) === 0x1a45dfa3 && text(b, 0, 64).includes('webm')) return 'webm';
  return null;
}
/** The size of a GIF, from its first 10 bytes. */
export const gifSize = (b) => (fileKind(b) === 'gif' && le16(b, 6) && le16(b, 8) ? { width: le16(b, 6), height: le16(b, 8) } : null);

/** { type, width, height (as it is seen, turned), animated, clean } of a whole JPEG, PNG or WebP file, or null. */
export function readPicture(b) {
  const kind = fileKind(b);
  return kind === 'jpeg' ? readJpeg(b) : kind === 'png' ? readPng(b) : kind === 'webp' ? readWebp(b) : null;
}

// ── Limits of the cloud version (its pages prepare the pictures, its server checks) ─────────────────────────
export const LIMITS = Object.freeze({
  side: 3840, bytes: 8_000_000, // a prepared picture: src/shared/screenSize.js uploadBox never asks for more
  aiSide: 2048, aiBytes: 4_000_000, // a picture that nobody could prepare (the AI connector)
  photo: 800, thumb: 160, blurBytes: 20_000,
  gifPixels: 40_000_000, bigBytes: 50 * 1024 * 1024, // a GIF or a short video: past the school's memory
  pageBytes: 5_000_000, pagesAtOnce: 6,
});
