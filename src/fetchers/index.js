import { fetchHayomYom, fetchDailyStudyRSS, fetchDailyStudyHebrewRSS, fetchDailyQuote, fetchParshaTidbits, fetchTanyaExcerpt } from "./chabad.js";
import { hNum } from "../shared/constants.js";
import { fetchTorahCalc } from "./torahcalc.js";
import { fetchWeather } from "./weather.js";
import { readJSON, writeJSON } from "../server/storage.js";
import { cloudNative } from "../server/cloudNative.js";
import { sourceFor } from "./dataSource.js";
import { localTehillim, locationFor } from "../shared/localData.js";
import { zmanMinutes } from "../shared/dayNight.js";
import { hebrewDateOf } from "../shared/hebrewCalendar.js";
import { hayomYomLookup, packToCache } from "../shared/dataPack.js";
import { getPackDay, getPerpetual, getWeekly, getManifest } from "../server/dataPackStore.js";
import { geocodeZip } from "./weather.js";

const CACHE_FILE = "cache.json";

// YYYY-MM-DD in the server's local timezone (fetchHayomYom builds its tdate
// from local date parts too, so this matches the page that was fetched).
function localDateString(d) {
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

/** Cloud version only: an answer without a sunset is not the feed (an error page, an empty list). It must not replace good times, and the job must see that it failed. */
const realTimes = (z) => (cloudNative() && !z?.sunset ? null : z);

/**
 * Fetch all data sources in parallel, merge into cache, and persist.
 * On individual fetch failure, preserves existing cached value for that key.
 * @param {{ zip: string, locationId: string, zmanim?: false }} config  zmanim: false = leave them out (the cloud version has a job for them)
 * @returns {Promise<object>} merged cache object
 */
export async function fetchAll(config) {
  const { zip, locationId } = config;
  const skipZmanim = config.zmanim === false;
  const now = new Date().toISOString();
  const localDate = localDateString(new Date());

  // Load existing cache so we can preserve values on partial failure
  const existing = (await readJSON(CACHE_FILE)) || {};

  // Weather (screen rail + Weather page) rides along with every full refresh.
  // settings.weather: { enabled (default true), units 'F'|'C', zip (default
  // settings.location.zip) }. Disabled → the key is kept as is (not fetched).
  const settings = (await readJSON("settings.json").catch(() => null)) || {};
  // settings.dataSource: 'live' (default, today's behaviour) or 'local' (calculated here + the data pack, no daily downloads).
  let source = sourceFor(settings, existing);
  const local = source.name === "local";
  // The cloud version always wants them: a TV without internet calculates its zmanim (src/shared/offlineDay.js). The weather brings them too, unless it is off or of another town.
  const ofZip = (p) => (p && String(p.zip) === String(zip) ? p : null);
  const w = settings.weather || {}; const noWeather = w.enabled === false || (w.zip && String(w.zip) !== String(zip));
  const known = { weather: { location: ofZip(existing.weather?.location) }, geo: ofZip(existing.geo) };
  const place = local ? source.location : cloudNative() && noWeather ? locationFor(settings, known) : true;
  if (!place && zip) {
    // One-off: the sun maths needs coordinates. Remembered in cache.geo, so this runs once per zip.
    const g = existing.geo?.zip === String(zip) ? existing.geo : await geocodeZip(zip).catch(() => null);
    if (g?.lat != null) { existing.geo = { zip: String(zip), lat: g.lat, lon: g.lon }; source = sourceFor(settings, existing); }
  }
  // A pack ends one day, and in the cloud nobody can bring a new one: without a page for today the daily study comes from the live feeds there.
  const page = local && cloudNative() ? await getPackDay(localDate).catch(() => null) : null;
  const packed = local && (!cloudNative() || !!(page?.chumash || page?.tanya));
  const noNet = () => Promise.resolve(null);
  const weatherCfg = settings.weather || {};
  const weatherEnabled = weatherCfg.enabled !== false;
  const weatherJob = weatherEnabled
    ? fetchWeather({
        zip: weatherCfg.zip || zip,
        units: weatherCfg.units === "C" ? "C" : "F",
        timezone: settings.location?.timezone,
        previous: existing.weather,
      })
    : Promise.resolve(null);

  // Fire all fetches in parallel
  const [
    zmanimResult,
    hayomYomResult,
    dailyStudyRSSResult,
    dailyStudyHebrewRSSResult,
    hebrewDateResult,
    parshaResult,
    omerResult,
    torahCalcResult,
    dailyQuoteResult,
    parshaTidbitsResult,
    tanyaExcerptResult,
    weatherResult,
  ] = await Promise.allSettled([
    skipZmanim ? noNet() : source.fetchZmanim(locationId),
    packed ? noNet() : fetchHayomYom(),
    packed ? noNet() : fetchDailyStudyRSS(),
    packed ? noNet() : fetchDailyStudyHebrewRSS(),
    source.fetchHebrewDate(),
    source.fetchParsha(zip),
    source.fetchOmer(),
    packed ? noNet() : fetchTorahCalc(),
    packed ? noNet() : fetchDailyQuote(),
    packed ? noNet() : fetchParshaTidbits(),
    packed ? noNet() : fetchTanyaExcerpt(),
    weatherJob,
  ]);

  const val = (result) => result.status === "fulfilled" ? result.value : null;

  const zmanim = realTimes(val(zmanimResult));
  const hayomYom = val(hayomYomResult);
  const dailyStudyRSS = val(dailyStudyRSSResult);
  const dailyStudyHebrewRSS = val(dailyStudyHebrewRSSResult);
  const hebrewDate = val(hebrewDateResult);
  const hebcalParsha = val(parshaResult);
  const omer = val(omerResult);
  const torahCalc = val(torahCalcResult);
  const dailyQuote = val(dailyQuoteResult);
  const parshaTidbits = val(parshaTidbitsResult);
  const tanyaExcerpt = val(tanyaExcerptResult);
  const weather = val(weatherResult);

  // Extract parsha from Chabad chumash as fallback when Hebcal fails
  const chabadParsha = (() => {
    const c = dailyStudyRSS?.chumash;
    if (!c) return null;
    const m = c.match(/^Parshat\s+(.+?)\s*[·\n]/);
    return m ? { name: m[1], hebrew: '', date: '' } : null;
  })();
  const parsha = hebcalParsha || (local ? null : chabadParsha); // calculated: none on a Yom Tov means none

  // Build Rambam from Chabad RSS data
  const r1 = dailyStudyRSS?.rambam1 || null;
  const r3 = dailyStudyRSS?.rambam3 || null;
  const r1He = dailyStudyHebrewRSS?.rambam1He || null;
  const r3He = dailyStudyHebrewRSS?.rambam3He || null;
  const r1Chapters = (r1?.chaptersArabic || []).map(n => hNum(n));
  const r3Chapters = (r3?.chaptersArabic || []).map(n => hNum(n));

  // Build cache, preserving existing values on failure
  // Start from `...existing` so keys this function doesn't build itself
  // (e.g. `mivtzah`, written by mivtzah-scheduler.js) survive the rewrite.
  // Without it, every Track B/C fetchAll() wiped them from cache.json.
  const cache = {
    ...existing,
    fetchedDate: now.slice(0, 10),

    zmanim: zmanim
      ? { today: zmanim, tomorrow: existing.zmanim?.tomorrow || null, fetchedAt: now }
      : existing.zmanim || { today: null, tomorrow: null, fetchedAt: null },

    // On failure keep the most recent good entry (even if it's from an earlier
    // day) — the slide shows it rather than "No Hayom Yom data available".
    // forDate is the server-local calendar date the text is for, so staleness
    // is visible in cache.json and the logs.
    hayomYom: hayomYom
      ? { en: hayomYom.hayomEn, he: hayomYom.hayomHe, ...(hayomYom.notes ? { notes: hayomYom.notes } : {}), fetchedAt: now, forDate: localDate }
      : existing.hayomYom || { en: "", he: "", fetchedAt: null, forDate: null },

    // Limudim now sourced from Chabad.org Daily Study RSS (authoritative)
    limudim: dailyStudyRSS
      ? {
          chumash: dailyStudyRSS.chumash,
          tehillim: dailyStudyRSS.tehillim,
          tanya: dailyStudyRSS.tanya,
          chumashHe: dailyStudyHebrewRSS?.chumashHe || existing.limudim?.chumashHe || "",
          tehillimHe: dailyStudyHebrewRSS?.tehillimHe || existing.limudim?.tehillimHe || "",
          tanyaHe: dailyStudyHebrewRSS?.tanyaHe || existing.limudim?.tanyaHe || "",
          tanyaFirstWords: tanyaExcerpt?.tanyaFirstWords || existing.limudim?.tanyaFirstWords || "",
          tanyaLastWords: tanyaExcerpt?.tanyaLastWords || existing.limudim?.tanyaLastWords || "",
          fetchedAt: now,
        }
      : existing.limudim || { chumash: "", tehillim: "", tanya: "", chumashHe: "", tehillimHe: "", tanyaHe: "", tanyaFirstWords: "", tanyaLastWords: "", fetchedAt: null },

    rambam1: (r1 || r1He)
      ? { displayEn: r1?.displayEn || '', displayHe: r1He || '', chapters: r1Chapters, chaptersArabic: r1?.chaptersArabic || [], fetchedAt: now }
      : existing.rambam1 || { displayEn: '', displayHe: '', chapters: [], chaptersArabic: [], fetchedAt: null },

    rambam3: (r3 || r3He)
      ? { displayEn: r3?.displayEn || '', displayHe: r3He || '', chapters: r3Chapters, chaptersArabic: r3?.chaptersArabic || [], fetchedAt: now }
      : existing.rambam3 || { displayEn: '', displayHe: '', chapters: [], chaptersArabic: [], fetchedAt: null },

    seferHamitzvot: (dailyStudyRSS?.seferHamitzvot || dailyStudyHebrewRSS?.seferHamitzvotHe)
      ? {
          displayEn: dailyStudyRSS?.seferHamitzvot?.displayEn || '',
          displayHe: dailyStudyHebrewRSS?.seferHamitzvotHe || '',
          fetchedAt: now,
        }
      : existing.seferHamitzvot || { displayEn: '', displayHe: '', fetchedAt: null },

    // Tanya Yomi sourced from Chabad.org Daily Study RSS ("Daily Tanya" item)
    tanyaYomi: (dailyStudyRSS?.tanya || dailyStudyHebrewRSS?.tanyaHe)
      ? { description: dailyStudyRSS?.tanya || '', heRef: dailyStudyHebrewRSS?.tanyaHe || '', ref: '', fetchedAt: now }
      : existing.tanyaYomi || { ref: '', heRef: '', description: '', fetchedAt: null },

    hebrewDate: hebrewDate
      ? { hebrew: hebrewDate.hebrew, hebrewYear: hebrewDate.hebrewYear, hebrewMonth: hebrewDate.hebrewMonth, hebrewDay: hebrewDate.hebrewDay, events: Array.isArray(hebrewDate.events) ? hebrewDate.events : [], forDate: localDate, fetchedAt: now }
      : existing.hebrewDate || { hebrew: "", hebrewYear: 0, hebrewMonth: "", hebrewDay: 0, fetchedAt: null },

    parsha: parsha
      ? { name: parsha.name, hebrew: parsha.hebrew, date: parsha.date, fetchedAt: now }
      : existing.parsha || { name: "", hebrew: "", date: "", fetchedAt: null },

    omer: omer
      ? { count: omer.count, fetchedAt: now }
      : existing.omer || { count: null, fetchedAt: null },

    // Pirkei Avos from TorahCalc API
    pirkeiAvos: torahCalc?.pirkeiAvos
      ? { ...torahCalc.pirkeiAvos, fetchedAt: now }
      : existing.pirkeiAvos || null,

    // Daily inspirational quote from Chabad.org
    dailyQuote: dailyQuote
      ? { ...dailyQuote, fetchedAt: now }
      : existing.dailyQuote || null,

    // Parsha tidbits/articles from Chabad.org
    parshaTidbits: parshaTidbits
      ? { items: parshaTidbits, fetchedAt: now }
      : existing.parshaTidbits || null,

    events: existing.events || [],

    // Open-Meteo weather (src/fetchers/weather.js); last good value on failure.
    weather: weather || existing.weather || null,
  };

  if (local && !packed) { // what the calculator knows stays calculated
    if (!parsha) cache.parsha = { name: "", hebrew: "", date: "", fetchedAt: now };
    delete cache.packInfo;
  }
  if (packed) await applyLocalDay(cache, { now, localDate, parsha });
  else if (!hayomYom && cloudNative()) { // Chabad.org turns the cloud's computers away; the pack that came with the move has every day of the year
    const h = hebrewDateOf(localDate); const hy = hayomYomLookup(await getPerpetual().catch(() => null), h.hebrewMonth, h.hebrewDay);
    if (hy !== undefined) cache.hayomYom = { en: hy?.en ?? '', he: hy?.he ?? '', ...(hy ? {} : { none: true }), fetchedAt: now, forDate: localDate, source: 'pack' };
  }

  // Log warnings for failed fetches
  if (!zmanim && !skipZmanim) console.warn("[fetchAll] zmanim fetch failed, using cached value");
  if (!hayomYom && !packed) {
    const cached = existing.hayomYom;
    const forDate = cached?.forDate || cached?.fetchedAt?.slice(0, 10) || "never";
    const stale = forDate !== localDate ? " — STALE, not today's" : "";
    console.warn(`[fetchAll] hayomYom fetch failed, using cached value (for ${forDate}${stale})`);
  }
  if (!dailyStudyRSS && !packed) console.warn("[fetchAll] dailyStudyRSS fetch failed, using cached value");
  if (!hebrewDate) console.warn("[fetchAll] hebrewDate fetch failed, using cached value");
  if (!parsha) console.warn("[fetchAll] parsha fetch failed, using cached value");
  if (!torahCalc && !packed) console.warn("[fetchAll] torahCalc fetch failed, using cached value");
  if (weatherEnabled && !weather) console.warn("[fetchAll] weather fetch failed, using cached value");

  await writeJSON(CACHE_FILE, cache);
  return cache;
}

/**
 * 'local' mode only: what the calculator and the data pack add on top of the cache
 * `fetchAll` built (mutates `cache`).
 *  - a holiday Shabbos has no parsha: show none rather than last week's;
 *  - the day's Tehillim is calculated (the pack overrides it, and covers Psalm 119 days);
 *  - Hayom Yom, Chumash, Tanya, Rambam, Sefer HaMitzvos, Daily Quote and Parsha Tidbits come from the data pack.
 *    Anything the pack does not have for today (or no pack at all) becomes an explicit `missing: true` entry, which
 *    the slides show as "Not in the data pack yet" (never yesterday's text passed off as today's, never a crash).
 */
export async function applyLocalDay(cache, { now, localDate, parsha }) {
  if (!parsha) cache.parsha = { name: "", hebrew: "", date: "", fetchedAt: now };
  const th = localTehillim(localDate);
  if (th) cache.limudim = { ...cache.limudim, tehillim: th.en, tehillimHe: th.he };
  try {
    const [day, perpetual, weekly, manifest] = await Promise.all([getPackDay(localDate), getPerpetual(), getWeekly(), getManifest()]);
    const h = hebrewDateOf(localDate);
    const { patch, missing } = packToCache({
      iso: localDate,
      hebrew: { hebrewMonth: h.hebrewMonth, hebrewDay: h.hebrewDay },
      day, perpetual, weekly, manifest, existing: cache, nowISO: now,
    });
    Object.assign(cache, patch);
    if (missing.length) console.warn(`[data-pack] ${manifest ? "nothing in the pack for" : "no data pack installed;"} ${localDate}: ${missing.join(", ")} (shown as 'not in the data pack yet')`);
  } catch (err) {
    console.error("[data-pack] could not apply the pack:", err.message);
  }
}

/**
 * Fetch only zmanim and update the cache.
 * Used by Track A scheduler for targeted zmanim refresh.
 * @param {{ zip: string, locationId: string }} config
 * @param {string} [date] — optional YYYY-MM-DD for tomorrow's zmanim
 * @returns {Promise<object>} updated cache object
 */
export async function fetchZmanimOnly(config, date) {
  const { locationId } = config;
  const now = new Date().toISOString();

  const existing = (await readJSON(CACHE_FILE)) || {};
  const settings = (await readJSON("settings.json").catch(() => null)) || {};
  const zmanim = realTimes(await sourceFor(settings, existing).fetchZmanim(locationId, date));

  if (!zmanim) {
    console.warn("[fetchZmanimOnly] zmanim fetch failed, cache unchanged");
    return existing;
  }

  const key = date ? "tomorrow" : "today";
  const zmanimEntry = {
    ...existing.zmanim,
    [key]: zmanim,
    fetchedAt: now,
  };
  // How long before sunset this feed says candle lighting is (20 minutes in some towns): a TV without internet calculates with it (src/shared/offlineDay.js).
  const gap = cloudNative() ? zmanMinutes(zmanim.sunset) - (zmanMinutes(zmanim.candleLighting) ?? NaN) : NaN;
  if (gap >= 10 && gap <= 60) zmanimEntry.candleGap = gap;

  const cache = { ...existing, zmanim: zmanimEntry };
  await writeJSON(CACHE_FILE, cache);
  return cache;
}
