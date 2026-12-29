/**
 * What a TV of the cloud version shows while it has no connection (pure; the page and the tests use it).
 *
 * The last answer of the school holds the times of one day and the next, and the daily study of one day. When the days go by without
 * internet, each part is looked at by its own date: still of today -> untouched; can be calculated (zmanim, Hebrew date, parsha, Omer,
 * Tehillim) -> calculated; anything else -> taken off the screen. Yesterday's is never shown as today's.
 *
 * What moves on Shabbos and Yom Tov hangs on today's zmanim, so they are never left out silently: when they can not be worked out,
 * `cache.zmanim.guard` holds a window that is too long rather than too short. It is only for the rules, never to be shown.
 */
import { localISO, locationFor, localHebrewDate, localParsha, localOmer, localTehillim, localZmanimFor } from './localData.js';
import { computeZmanimMs, formatZman, ZMANIM_PARAMS } from './zmanim.js';
import { zmanMinutes } from './dayNight.js';
import { isYomTov } from './chazan.js';
import { addDaysISO } from './scheduleResolution.js';

const MIN = 60_000;
const HOUR = 60 * MIN;
/** Without an answer of the school for this long (and no live line) the page counts as offline: web pages and videos leave the rotation, the day is worked out here. */
export const LOST_MS = 150_000;
/** With the live line open the page asks only every five minutes; two of those without an answer mean the same. */
export const LOST_WITH_LINE_MS = 12 * MIN;
/** When the small "Last updated" line shows. A router that restarts is not worth a word. */
export const SIGN_MS = 10 * MIN;
const WEATHER_MS = 4 * HOUR;
const NEWS_MS = 24 * HOUR;

/** Pages that are nothing without the internet. */
const NEEDS_NET = ['WEB_PAGE', 'MIVTZAH_LIVE_EMBED', 'VIDEO_SLIDE'];

const dayOf = (stamp) => { const t = new Date(stamp ?? NaN); return Number.isFinite(t.getTime()) ? localISO(t) : null; };
const hhmm = (m) => `${((Math.floor(m / 60) + 11) % 12) + 1}:${String(m % 60).padStart(2, '0')} ${m < 720 ? 'AM' : 'PM'}`;
const isRest = (iso) => new Date(`${iso}T12:00:00Z`).getUTCDay() === 6 || isYomTov(iso);

/** Calculated times of a day in the shape of the cache. From the Chabad.org source a last rest day also has its end at 8.5 degrees, the later one, rounded up. */
export function calculatedDay(iso, loc, { restEnds = true } = {}) {
  const z = localZmanimFor(iso, loc);
  if (!z?.sunset || !z.tzeit7083deg) return null;
  if (restEnds && isRest(iso) && !isRest(addDaysISO(iso, 1))) {
    const end = formatZman(computeZmanimMs(iso, loc, { ...ZMANIM_PARAMS, tzeitDeg: 8.5 }).tzeit7083deg, loc.timezone, 'ceil');
    if (!end) return null;
    z.restEnds = end;
  }
  return z;
}

/** Where to calculate for, or null. The weather can be asked for another town, and a zip can be looked up wrong: a place that does not give the sunset we were told is not used. */
function placeFor(settings, cache, known) {
  const zip = String(settings?.location?.zip ?? '').trim(); const w = cache?.weather?.location;
  const mine = (p) => (p?.zip && zip && String(p.zip) !== zip ? null : p);
  const found = locationFor(settings, { ...cache, weather: mine(w) ? cache.weather : null, geo: mine(cache?.geo) });
  const loc = found && { ...found, candleMinutes: found.candleMinutes ?? cache.zmanim?.candleGap ?? null };
  if (!loc || !known) return loc;
  const told = zmanMinutes(known.z.sunset); const ours = zmanMinutes(calculatedDay(known.iso, loc)?.sunset);
  return ours != null && (told == null || Math.abs(told - ours) <= 3) ? loc : null;
}

/** Sunset moves less than 3 minutes a day where schools are. Never narrower than the last times we know, never wider than what the video uses when it knows nothing. */
function guardFor(known, today) {
  const from = 15 * 60 + 30; const until = 22 * 60 + 30;
  if (!known) return { guard: true, candleLighting: hhmm(from), restEnds: hhmm(until) };
  const days = Math.max(1, Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${known.iso}T12:00:00Z`)) / 864e5)); const z = known.z;
  const sunset = zmanMinutes(z.sunset); const night = Math.max(zmanMinutes(z.restEnds) ?? 0, zmanMinutes(z.tzeit7083deg) ?? 0, sunset != null ? sunset + 50 : 0);
  return {
    guard: true, // so that screenModeFor (shabbosPage.js) knows it from real times
    candleLighting: hhmm(Math.max(from, sunset != null ? Math.min(sunset - 18, zmanMinutes(z.candleLighting) ?? 1440) - 3 * days : from)),
    restEnds: hhmm(night ? Math.min(until, night + 3 * days) : until),
  };
}

function zmanimOf(today, settings, cache) {
  const z = cache.zmanim; const got = dayOf(z?.fetchedAt); const local = settings?.dataSource === 'local';
  const known = got && z?.today?.sunset ? { iso: got, z: z.today } : null;
  if (got === today && z?.today) return { zmanim: z, calculated: false };
  const tomorrow = addDaysISO(today, 1); const loc = placeFor(settings, cache, known);
  const calc = (iso) => (loc ? calculatedDay(iso, loc, { restEnds: !local }) : null);
  const told = got && addDaysISO(got, 1) === today && z?.tomorrow?.sunset ? z.tomorrow : null;
  const now = told ?? calc(today);
  if (!now) return { zmanim: { today: null, tomorrow: null, fetchedAt: null, guard: guardFor(known, today) }, calculated: false };
  const at = new Date(`${today}T00:00:00`).toISOString(); // midnight here: "of today" to every rule that looks at it
  return { zmanim: { today: now, tomorrow: calc(tomorrow), fetchedAt: at }, calculated: !told };
}

/**
 * The state as it may be shown now. `heardAt` = when the school last answered (its clock), `now` = its clock now.
 * Gives the same object back only when it was given nothing.
 */
export function offlineState(state, { now, heardAt }) {
  if (!state) return state;
  const today = localISO(new Date(now)); const cache = state.cache || {}; const settings = state.settings || {};
  const age = now - heardAt; const ofToday = (part) => !!part && dayOf(part.fetchedAt) === today;
  const c = { ...cache };

  const { zmanim, calculated } = zmanimOf(today, settings, cache);
  c.zmanim = zmanim;
  if ((cache.hebrewDate?.forDate ?? dayOf(cache.hebrewDate?.fetchedAt)) !== today) {
    c.hebrewDate = { ...localHebrewDate(today), forDate: today };
    c.omer = localOmer(today) ?? { count: null };
  }
  const oldParsha = !(cache.parsha?.date >= today);
  if (oldParsha) c.parsha = localParsha(today) ?? { name: '', hebrew: '', date: '' };

  if (!ofToday(cache.limudim)) {
    const t = localTehillim(today);
    c.limudim = t ? { tehillim: t.en, tehillimHe: t.he } : null;
  }
  for (const k of ['rambam1', 'rambam3', 'seferHamitzvot', 'tanyaYomi', 'dailyQuote', 'pirkeiAvos']) if (!ofToday(cache[k])) c[k] = null;
  if (cache.hayomYom?.forDate !== today) c.hayomYom = null;
  // The parsha pages are of a whole week: good while the Shabbos they were fetched for has not passed.
  if (oldParsha || !(dayOf(cache.parshaTidbits?.fetchedAt) >= addDaysISO(cache.parsha.date.slice(0, 10), -6))) c.parshaTidbits = null;
  // Only its place stays (the town's name on the pages).
  if (!(now - Date.parse(cache.weather?.fetchedAt) < WEATHER_MS)) c.weather = cache.weather?.location ? { location: cache.weather.location } : null;

  const on = (k) => settings.limudimItems?.[k] !== false;
  const shows = {
    ZMANIM: !!c.zmanim.today,
    LIMUDIM: ['chumash', 'tehillim', 'tanya'].some((k) => on(k) && (c.limudim?.[k] || c.limudim?.[`${k}He`])) || (on('rambam1') && !!c.rambam1) || (on('rambam3') && !!c.rambam3) || (on('sefer') && !!c.seferHamitzvot),
    HAYOM_YOM: !!c.hayomYom, DAILY_QUOTE: !!c.dailyQuote, PIRKEI_AVOS: !!c.pirkeiAvos, PARSHA_TIDBITS: !!c.parshaTidbits, WEATHER: !!c.weather?.current,
    RSS_SLIDE: age < NEWS_MS, MIVTZAH_LEADERBOARD: age < NEWS_MS,
  };
  const all = Array.isArray(state.slides) ? state.slides : [];
  const slides = all.filter((s) => !NEEDS_NET.includes(s?.type) && shows[s?.type] !== false);
  // Never an empty wall because everything the school chose needs the internet.
  if (shows.ZMANIM && all.some((s) => s?.enabled) && !slides.some((s) => s?.enabled)) slides.push({ id: 'offline-zmanim', type: 'ZMANIM', enabled: true, duration: 60 });
  // Our own calculation is not signed with somebody else's name.
  return { ...state, cache: c, slides, ...(calculated ? { settings: { ...settings, dataSource: 'local' } } : {}) };
}

/** "Last updated 9:40", with the day when it was not today. */
export function lastUpdated(heardAt, now) {
  const a = new Date(heardAt); const time = `${a.getHours() % 12 || 12}:${String(a.getMinutes()).padStart(2, '0')} ${a.getHours() < 12 ? 'AM' : 'PM'}`;
  if (localISO(a) === localISO(new Date(now))) return `Last updated ${time}`;
  const day = now - heardAt < 6 * 864e5 ? new Intl.DateTimeFormat('en-US', { weekday: 'long' }).format(a) : new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric' }).format(a);
  return `Last updated ${day}, ${time}`;
}
