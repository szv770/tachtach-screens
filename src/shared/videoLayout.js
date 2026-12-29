/**
 * The Video layout (docs/specs/07-SCENES.md): a second whole-screen layout beside Classic. A big video at the top, a strip
 * of changing boxes under it, a rail that owns the time. OFF by default; Classic is untouched while it is off.
 *
 * Pure rules only (unit-tested in test/videoLayout.test.js): options, the video link, where each slide goes, the frames the
 * strip plays, when a big moment is due, when the video must be off, and the rail's day line. No React, no I/O.
 *
 * The video link itself is a SECRET (a private stream address): it is NOT a setting. See src/server/videoLinkStore.js.
 */
import { isShabbosNow } from './shabbosMode.js';

export const RAILS = Object.freeze(['quietday', 'dayline', 'quiet']);
export const SOURCES = Object.freeze(['link', 'own']); // a stream or link; our own videos (src/shared/ownVideos.js)
export const FITS = Object.freeze(['whole', 'fill']);
export const PLACES = Object.freeze(['strip', 'big', 'both', 'off']);
export const VL_LIMITS = Object.freeze({ momentEvery: { min: 1, max: 60 }, momentSeconds: { min: 5, max: 60 } });
export const VL_DEFAULTS = Object.freeze({
  on: false, sound: true, muteInSession: false, keepSound: false, rail: 'quietday',
  momentEvery: 5, momentSeconds: 10, from: '', until: '', source: 'link', shuffle: false, fit: 'whole', places: Object.freeze({}),
});

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const inRange = (v, r, d) => (Number.isInteger(v) && v >= r.min && v <= r.max ? v : d);
export const validHour = (v) => v === '' || (typeof v === 'string' && HHMM.test(v));

/** Settings -> clean options (a bad or missing value is its default). */
export function videoLayoutOptions(settings) {
  const s = isObj(settings?.videoLayout) ? settings.videoLayout : {};
  const D = VL_DEFAULTS;
  const places = {};
  for (const [k, v] of Object.entries(isObj(s.places) ? s.places : {})) if (allowedPlaces(k).includes(v)) places[k] = v;
  return {
    on: s.on === true,
    sound: s.sound !== false,
    muteInSession: s.muteInSession === true,
    keepSound: s.keepSound === true,
    rail: RAILS.includes(s.rail) ? s.rail : D.rail,
    momentEvery: inRange(s.momentEvery, VL_LIMITS.momentEvery, D.momentEvery),
    momentSeconds: inRange(s.momentSeconds, VL_LIMITS.momentSeconds, D.momentSeconds),
    from: s.from && validHour(s.from) ? s.from : '',
    until: s.until && validHour(s.until) ? s.until : '',
    source: SOURCES.includes(s.source) ? s.source : D.source,
    shuffle: s.shuffle === true,
    fit: FITS.includes(s.fit) ? s.fit : D.fit,
    places,
  };
}

export function placesProblem(v) {
  if (!isObj(v) || Object.keys(v).length > 60) return 'a list of slide kinds and places';
  for (const [k, p] of Object.entries(v)) if (p !== null && !allowedPlaces(k).includes(p)) return `a place this slide can use (${k})`;
  return null;
}

// ── the video link ──────────────────────────────────────────────────────────

const YT_ID = /^[\w-]{11}$/;
const YT_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'www.youtube-nocookie.com', 'youtube-nocookie.com']);

/**
 * What a person pasted -> { ok, url, kind: 'youtube'|'file'|'page', host, id?, list?, channel? } or { ok:false, error }.
 * Takes a plain https address or a whole <iframe src="..."> embed code. Judged by the PARSED host, never by substring.
 */
export function parseVideoLink(raw) {
  let text = String(raw ?? '').trim();
  const m = /<iframe[^>]*\ssrc\s*=\s*["']([^"']+)["']/i.exec(text);
  if (m) text = m[1].replace(/&amp;/g, '&');
  if (text.startsWith('//')) text = `https:${text}`;
  if (!text) return { ok: false, error: 'Paste the video link first.' };
  if (text.length > 2000) return { ok: false, error: 'That link is too long.' };
  let u;
  try { u = new URL(text); } catch { return { ok: false, error: 'That is not a full link. It should start with https://' }; }
  if (u.protocol !== 'https:') return { ok: false, error: 'The link must start with https://' };
  if (u.username || u.password) return { ok: false, error: 'Use a link without a username and password in it.' };
  const host = u.hostname.toLowerCase();
  if (YT_HOSTS.has(host)) {
    const parts = u.pathname.split('/').filter(Boolean);
    let id = host === 'youtu.be' ? parts[0] : u.searchParams.get('v');
    if (!id && ['embed', 'live', 'shorts', 'v'].includes(parts[0])) id = parts[1];
    const list = u.searchParams.get('list');
    const channel = parts[0] === 'channel' && /^UC[\w-]{20,30}$/.test(parts[1] || '') ? parts[1] : null;
    if (YT_ID.test(id || '')) return { ok: true, url: u.href, host, kind: 'youtube', id };
    if (list && /^[\w-]{10,64}$/.test(list)) return { ok: true, url: u.href, host, kind: 'youtube', list };
    if (channel) return { ok: true, url: u.href, host, kind: 'youtube', channel };
    return { ok: false, error: 'I could not find a video in that YouTube link. Open the video and copy the link from there.' };
  }
  return { ok: true, url: u.href, host, kind: /\.(mp4|webm|m4v)$/i.test(u.pathname) ? 'file' : 'page' };
}

/** The address the frame loads. YouTube gets its own player page, which we can really mute and pause. */
export function playerSrc(link, origin = '') {
  if (!link?.ok) return '';
  if (link.kind !== 'youtube') return link.url;
  const q = new URLSearchParams({ autoplay: '1', controls: '0', playsinline: '1', rel: '0', iv_load_policy: '3', disablekb: '1', enablejsapi: '1' });
  if (origin) q.set('origin', origin);
  if (link.id) { q.set('loop', '1'); q.set('playlist', link.id); return `https://www.youtube-nocookie.com/embed/${link.id}?${q}`; }
  if (link.list) { q.set('loop', '1'); q.set('list', link.list); return `https://www.youtube-nocookie.com/embed/videoseries?${q}`; }
  q.set('channel', link.channel);
  return `https://www.youtube-nocookie.com/embed/live_stream?${q}`;
}

// ── when the video may play ─────────────────────────────────────────────────

/**
 * Shabbos / Yom Tov for the stream: candle lighting to nightfall. When today's zmanim are missing or old the window is
 * widened on both sides instead of guessed, so a failed fetch can never leave a video playing on Shabbos.
 */
export function videoRestNow(now, zmanim, fresh) {
  return isShabbosNow(now, fresh && zmanim ? zmanim : { candleLighting: '3:30 PM', restEnds: '10:30 PM' });
}

const mins = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
/** Inside the video hours? Both empty = all day. A window may run past midnight. */
export function inVideoHours(opts, nowMins) {
  if (!opts.from && !opts.until) return true;
  const a = opts.from ? mins(opts.from) : 0;
  const b = opts.until ? mins(opts.until) : 1440;
  if (a === b) return true;
  return a < b ? nowMins >= a && nowMins < b : nowMins >= a || nowMins < b;
}

/**
 * What the player does right now: 'play' | 'mute' (keeps running, silent) | 'pause' | 'stop' (taken off the page).
 * A strange site's player cannot be muted from outside, so for kind 'page' silence means taking it off the page.
 * covered: null | 'short' (a quick big moment) | 'long' (takeover, freeze, a letter, an own video...)
 */
export function playerMode({ kind, covered = null, sound = true, keepSound = false }) {
  if (kind === 'page') {
    if (!covered) return 'play';
    return covered === 'short' && keepSound ? 'play' : 'stop';
  }
  // kind 'own' and 'file' stop where they are and go on from there, so nothing is missed
  if (covered === 'long') return 'pause';
  if (covered === 'short') return kind === 'file' || kind === 'own' ? 'pause' : keepSound && sound ? 'play' : 'mute';
  return sound ? 'play' : 'mute';
}

// ── where each slide goes ───────────────────────────────────────────────────

/** Kinds that only make sense large (no box version). */
const BIG_ONLY = new Set(['IMAGE_SLIDE', 'PDF_SLIDE', 'VIDEO_SLIDE', 'WEB_PAGE', 'MIVTZAH_LIVE_EMBED', 'DAILY_LETTER', 'SHABBOS', 'MOTZEI', 'COUNTDOWN']);
/** Kinds that live in the strip and also take a turn as a big moment. */
const BOTH = new Set(['BIRTHDAYS', 'AVERAGES', 'GOOGLE_PHOTOS_SLIDE']);
const STRIP = new Set(['VL_NOTE', 'VL_TODAY', 'ZMANIM', 'LIMUDIM', 'HAYOM_YOM', 'PIRKEI_AVOS', 'DAILY_QUOTE', 'DAILY_WORD', 'DAILY_STORY', 'SHIURIM', 'SPEAKER', 'OCCASION', 'MENU',
  'CHAZAN', 'PARSHA_TIDBITS', 'RSS_SLIDE', 'WEATHER', 'MIVTZAH_LEADERBOARD', 'SCHEDULE', 'ANNOUNCEMENT']);
/** Kinds that need their own time in the big space; the others are cut to the short moment length. */
const LONG_BIG = new Set(['PDF_SLIDE', 'VIDEO_SLIDE', 'DAILY_LETTER', 'WEB_PAGE', 'MIVTZAH_LIVE_EMBED', 'SHABBOS', 'MOTZEI', 'ANNOUNCEMENT', 'HAYOM_YOM', 'DAILY_STORY']);

export function allowedPlaces(type) {
  if (BIG_ONLY.has(type)) return ['big', 'off'];
  return BOTH.has(type) || STRIP.has(type) ? ['strip', 'both', 'big', 'off'] : ['big', 'off'];
}
export const defaultPlace = (type) => (BOTH.has(type) ? 'both' : STRIP.has(type) ? 'strip' : 'big');
export const isLongBig = (type) => LONG_BIG.has(type);

/** `hot` = the slide's own day (a countdown's last day, the evening of a guest speaker): it then gets the big space too. */
export function placeOf(slide, opts, hot = false) {
  const chosen = opts?.places?.[slide.type];
  if (chosen) return chosen;
  if (slide.type === 'ANNOUNCEMENT') {
    const l = slide._ann?.look?.layout;
    return l === 'letter' || slide.fullscreen === true ? 'big' : 'strip';
  }
  if (slide.fullscreen === true) return 'big';
  const d = defaultPlace(slide.type);
  return hot && d === 'strip' ? 'both' : d;
}

const shortId = (id) => String(id ?? '').replace(/[^\w-]/g, '').slice(-24);

/**
 * The strip's frames: two small boxes at a time or one wide. ONE box changes per step: small boxes come in threes
 * (a+b, then c+b: b stays), a wide box closes each group. Without wide boxes it is one endless chain (an odd number of
 * boxes goes round twice so the box that stays never jumps sides). A lone small box takes the whole width.
 * items: [{ id, wide }] in slide order. Returns [{ id, cells: [itemId, itemId?] }] with unique ids.
 */
export function buildFrames(items) {
  const small = items.filter((x) => !x.wide);
  const wide = items.filter((x) => x.wide);
  const out = [];
  const n = small.length;
  if (!wide.length) {
    if (n === 1 || n === 2) out.push([...small]);
    else for (let i = 0; i < n * (n % 2 ? 2 : 1); i++) {
      const a = small[i % n]; const b = small[(i + 1) % n];
      out.push(i % 2 ? [b, a] : [a, b]);
    }
  } else {
    let i = 0; let w = 0;
    while (i < n) {
      const left = n - i;
      const take = left === 4 || left === 2 ? 2 : Math.min(3, left);
      const [a, b, c] = small.slice(i, i + take);
      out.push(b ? [a, b] : [a]);
      if (c) out.push([c, b]);
      i += take;
      if (w < wide.length) out.push([wide[w++]]);
    }
    while (w < wide.length) out.push([wide[w++]]);
  }
  return out.map((c) => ({ id: `vl:${c.map((x) => shortId(x.id)).join('+')}`, cells: c.map((x) => x.id) }));
}

/**
 * The whole rotation for this layout, in the shape useSlideRotation already plays:
 * strip frames first ({ type:'VL_STRIP', cells }), then the big ones (the original slide rows, marked vlBig).
 * modelOf(slide) -> the box's content or null (nothing to show: no box).
 */
export function buildPlan(slides, opts, modelOf, isHot = () => false) {
  const items = []; const big = []; const seen = new Set();
  for (const s of slides || []) {
    const key = String(s.id).replace(/~\d+$/, ''); // the Countdown comes twice a round on its last day; one box is enough here
    if (seen.has(key)) continue;
    seen.add(key);
    const place = placeOf(s, opts, isHot(s));
    if (place === 'off') continue;
    if (place === 'strip' || place === 'both') {
      const model = modelOf(s);
      if (model) items.push({ id: s.id, wide: !!model.wide, slide: s, model });
    }
    if (place === 'big' || place === 'both') {
      const long = isLongBig(s.type);
      big.push({ ...s, id: `vb:${shortId(s.id)}`, vlBig: long ? 'long' : 'short', ...(long ? {} : { duration: opts.momentSeconds }) });
    }
  }
  const frames = buildFrames(items).map((f) => ({ id: f.id, type: 'VL_STRIP', enabled: true, duration: 0, cells: f.cells, label: 'Strip' }));
  const strip = frames.length ? frames : [{ id: 'vl:idle', type: 'VL_STRIP', enabled: true, duration: 20, cells: [], label: 'Strip' }];
  return { list: [...strip, ...big], strip: strip.length, big: big.length, items: Object.fromEntries(items.map((x) => [x.id, x])) };
}

/**
 * Which frame comes next. mem = { lastBigAt, bigCursor, stripAt } is updated in place (a ref in the kiosk).
 * A big one plays when `everyMs` passed since the last; afterwards the strip goes on where it was.
 */
export function nextIndex(plan, index, mem, now, everyMs) {
  const { strip, big } = plan;
  if (index >= strip) { mem.lastBigAt = now; return (((mem.stripAt ?? -1) + 1) % strip + strip) % strip; }
  mem.stripAt = index;
  if (mem.lastBigAt == null) mem.lastBigAt = now;
  if (big > 0 && now - mem.lastBigAt >= everyMs) {
    const at = (mem.bigCursor || 0) % big;
    mem.bigCursor = at + 1;
    return strip + at;
  }
  return (index + 1) % strip;
}

// ── the rail's day line ─────────────────────────────────────────────────────

/**
 * entries: today's schedule [{ name, nameHe, start, end|null }] in minutes; zmanim: [{ key, en, he, v }].
 * Returns { now: { name, nameHe, left, fraction }|null, next: [{ name, nameHe, at, zman, left }] } in time order.
 * An item with no end time lasts until the next one, and never longer than 3 hours.
 */
export function dayLine({ entries = [], zmanim = [], nowMins, max = 5 }) {
  const list = entries.filter((e) => Number.isFinite(e.start)).sort((a, b) => a.start - b.start);
  let now = null;
  list.forEach((e, i) => {
    let end = Number.isFinite(e.end) ? e.end : null;
    if (end != null && end <= e.start) end += 1440;
    if (end == null) { const nx = list.slice(i + 1).find((x) => x.start > e.start); end = Math.min(nx ? nx.start : e.start + 60, e.start + 180); }
    if (nowMins >= e.start && nowMins < end) now = { name: e.name, nameHe: e.nameHe, left: Math.max(1, Math.ceil(end - nowMins)), fraction: (nowMins - e.start) / (end - e.start) };
  });
  const next = [
    ...list.map((e) => ({ name: e.name, nameHe: e.nameHe, at: e.start, zman: false })),
    ...zmanim.filter((z) => Number.isFinite(z.v)).map((z) => ({ name: z.en, nameHe: z.he, at: z.v, zman: true, key: z.key })),
  ].filter((x) => x.at > nowMins).sort((a, b) => a.at - b.at || Number(a.zman) - Number(b.zman)).slice(0, max)
    .map((x) => ({ ...x, left: x.at - nowMins }));
  return { now, next };
}
