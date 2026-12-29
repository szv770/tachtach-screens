/**
 * Our own videos (Screen > Videos): the playlist the Video layout plays instead of, or until there is, a stream.
 * Pure rules for the server, the admin page and the TV: limits, names, which one comes next, and a look into an MP4 file.
 */
export const VIDEO_ID = /^[0-9a-f]{16}$/;
export const PART_BYTES = 32 * 1024 * 1024; // one piece of an upload: under Cloudflare's 100 MB per request, over R2's 5 MB
export const MAX_FILE_BYTES = 6_000_000_000;
export const MAX_VIDEOS = 500;
export const MAX_UPLOADS = 10; // started and not finished
export const partCount = (bytes) => Math.max(1, Math.ceil(bytes / PART_BYTES));
export const partBytes = (bytes, n) => Math.min(PART_BYTES, bytes - (n - 1) * PART_BYTES);

/** A file name -> a name a person wants to read. */
export const cleanVideoName = (raw) => String(raw ?? '').replace(/\.(mp4|m4v|mov)$/i, '').replace(/[\0-\x1f\x7f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/[_\s]+/g, ' ').trim().slice(0, 100);
export const showBytes = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(b >= 1e10 ? 0 : 1)} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`);
export const showLength = (s) => { if (!(s > 0)) return ''; const m = Math.round(s / 60); return m < 1 ? `${Math.round(s)} sec` : m < 60 ? `${m} min` : `${Math.floor(m / 60)} hr${m % 60 ? ` ${m % 60} min` : ''}`; };

/** What the TV gets: the chosen source, or the other one while the chosen one has nothing to play. */
export function pickSource(source, hasLink, hasVideos) {
  if (source === 'own') return hasVideos ? 'own' : hasLink ? 'link' : null;
  return hasLink ? 'link' : hasVideos ? 'own' : null;
}

/**
 * Which video comes after `current`? `skip` = ids that did not play. `recent` = what was played, newest last: shuffle stays away from
 * the last half of the list. Null when nothing can play.
 */
export function nextVideo(ids, current, { shuffle = false, recent = [], skip = new Set(), random = Math.random } = {}) {
  const good = ids.filter((id) => !skip.has(id));
  if (good.length < 2) return good[0] ?? null;
  if (shuffle) {
    const away = new Set([...recent.slice(-Math.floor(good.length / 2)), current]);
    const free = good.filter((id) => !away.has(id));
    const from = free.length ? free : good.filter((id) => id !== current);
    return from[Math.floor(random() * from.length)];
  }
  const at = ids.indexOf(current); // not in the list any more: from the top
  for (let i = 1; i <= ids.length; i++) { const id = ids[(at + i) % ids.length]; if (!skip.has(id)) return id; }
  return null;
}

// ── A look into an MP4 ──────────────────────────────────────────────────────
const name4 = (v, o) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const big = (v, o) => v.getUint32(o) * 2 ** 32 + v.getUint32(o + 4);

/** The boxes directly inside [from, to). A box that lies about its size ends the list. */
function boxes(v, from, to) {
  const out = [];
  for (let o = from; o + 8 <= to;) {
    let size = v.getUint32(o); let head = 8;
    if (size === 1) { if (o + 16 > to) break; size = big(v, o + 8); head = 16; }
    if (size === 0) size = to - o;
    if (size < head || o + size > to) break;
    out.push({ type: name4(v, o + 4), at: o + head, end: o + size });
    o += size;
  }
  return out;
}
const inside = (v, b, ...path) => path.reduce((x, t) => (x ? boxes(v, x.at, x.end).find((y) => y.type === t) ?? null : null), b);
function lengthOf(v, b) { // mvhd and mdhd have the same start
  const v1 = v.getUint8(b.at) === 1; const scale = v.getUint32(b.at + (v1 ? 20 : 12)); const n = v1 ? big(v, b.at + 24) : v.getUint32(b.at + 16);
  return scale ? n / scale : 0;
}

export const isMp4 = (first) => first.length >= 12 && String.fromCharCode(...first.slice(4, 8)) === 'ftyp';
const MAX_INDEX = 64 * 1024 * 1024;
/**
 * read(from, to) -> Uint8Array. Returns { seconds, width, height, video, profile, audio } or null when this is not a readable MP4.
 * Reads only the index of the file, wherever it stands.
 */
export async function lookAtMp4(read, size) {
  try {
    if (!isMp4(await read(0, 16))) return null;
    let index = null;
    for (let o = 0, n = 0; o + 16 <= size && n < 200; n++) {
      const v = view(await read(o, o + 16)); let len = v.getUint32(0);
      if (len === 1) len = big(v, 8); else if (len === 0) len = size - o;
      if (len < 8) return null;
      if (name4(v, 4) === 'moov') { if (len > MAX_INDEX || o + len > size) return null; index = await read(o, o + len); break; }
      o += len;
    }
    if (!index) return null;
    const v = view(index); const moov = boxes(v, 0, index.length)[0];
    const mvhd = inside(v, moov, 'mvhd');
    const out = { seconds: mvhd ? lengthOf(v, mvhd) : 0, width: 0, height: 0, video: null, profile: 0, audio: null };
    for (const trak of boxes(v, moov.at, moov.end).filter((b) => b.type === 'trak')) {
      const hdlr = inside(v, trak, 'mdia', 'hdlr'); const stsd = inside(v, trak, 'mdia', 'minf', 'stbl', 'stsd');
      if (!hdlr || !stsd) continue;
      const kind = name4(v, hdlr.at + 8); const entry = boxes(v, stsd.at + 8, stsd.end)[0]; if (!entry) continue;
      if (kind === 'vide' && !out.video) {
        out.video = entry.type; out.width = v.getUint16(entry.at + 24); out.height = v.getUint16(entry.at + 26);
        const avcC = boxes(v, entry.at + 78, entry.end).find((b) => b.type === 'avcC'); if (avcC) out.profile = v.getUint8(avcC.at + 1);
        // the shape people see: old tapes have pixels that are not square
        const tkhd = inside(v, trak, 'tkhd'); if (tkhd) { const w = v.getUint32(tkhd.end - 8) / 65536; const h = v.getUint32(tkhd.end - 4) / 65536; if (w >= 16 && h >= 16) { out.shape = w / h; } }
      } else if (kind === 'soun' && !out.audio) out.audio = entry.type;
    }
    return out.video ? out : null;
  } catch { return null; }
}

/** Can a cheap TV stick play this well? { ok, why } : why = plain words when not. `heavy`: plays, but takes much space and internet. */
export function judgeVideo(info, bytes) {
  if (!info) return { ok: false, why: 'This is not a video file the TV can open.' };
  if (!/^avc[13]$/.test(info.video) || info.profile > 100) return { ok: false, why: 'This kind of video does not play on every TV. Convert it first.' };
  if (info.width > 1920 || info.height > 1088) return { ok: false, why: 'This video is bigger than 1080p. Convert it first.' };
  if (info.audio && info.audio !== 'mp4a') return { ok: false, why: 'The sound of this video does not play on every TV. Convert it first.' };
  const kbps = info.seconds > 0 ? (bytes * 8) / info.seconds / 1000 : 0;
  if (kbps > 12_000) return { ok: false, why: 'This video needs too much internet to play smoothly. Convert it first.' };
  return { ok: true, heavy: kbps > 5000, kbps: Math.round(kbps), silent: !info.audio };
}
