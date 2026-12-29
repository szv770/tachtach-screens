/**
 * The start-up job of src/server/app.js, cut into named pieces for the cloud:
 *   runLocalSetup   once per app version: moves old settings and adds new built-in slides and categories. No internet.
 *   everyWake       puts back what only lives in memory (a freeze, today's countdowns). No internet, no timer left behind.
 *   nextEdge, tellEdges   the moments an open screen must be told that a countdown or a freeze begins or ends.
 *   plan, runJob    the timed work, one job at a time, for the school's alarm (src/school.mjs). When: plan.mjs. The full list: ../README.md.
 */
import { readJSON, updateJSON } from '../../../src/server/storage.js';
import { ensureMigrated, purgeArchived } from '../../../src/server/announcements-store.js';
import { migrateSettingsKeys } from '../../../src/server/settings-migrate.js';
import { ensureBuiltinSlides } from '../../../src/server/builtin-slides.js';
import { ensureDefaultCategories, ensureCategoryDefaultAlerts, ensureCategoryKinds } from '../../../src/server/scheduleStore.js';
import { cleanFiles } from '../../../src/server/cleanup.js';
import { freeze } from '../../../src/server/freeze.js';
import { initCountdowns, countdownEdge, tellCountdownEdges } from '../../../src/server/countdown.js';
import { fetchAll, fetchZmanimOnly } from '../../../src/fetchers/index.js';
import { dataSourceOf } from '../../../src/fetchers/dataSource.js';
import { fetchWeather } from '../../../src/fetchers/weather.js';
import { refreshRSSFeed } from '../../../src/server/rss-scheduler.js';
import { syncSheet } from '../../../src/server/routes/averages.js';
import { recordTodaysWord } from '../../../src/server/routes/daily-words.js';
import { recordTodaysStory } from '../../../src/server/routes/daily-stories.js';
import { recordTodaysLetter, moveLettersOutOfStories } from '../../../src/server/routes/daily-letters.js';
import { tick as recordKiddushLevana } from '../../../src/server/kiddush-levana.js';
import { storedCodes } from '../../../src/server/oauth/codes.js';
import * as uploads from '../../../src/server/cloudUploads.js'; // fileCame, the same way
import * as photos from '../../../src/server/google-photos.js'; // syncSlice is only in what replaces it (swaps/googlePhotos.mjs)
import { planJobs, PLAN_DOCS } from './plan.mjs';
import { withinTime } from './outsideTime.mjs';
export { lookAfterTvs, LOOK_MS, SURE_MS, BACK_MS } from './alerts.mjs';

export { PLAN_DOCS };
export const fileCame = (name) => uploads.fileCame(name);

/** Moving the old messages must work or the school does not start (it would write new ones over them). The rest is as on the Pi: logged, and the others go on. Returns what failed. */
export async function runLocalSetup() {
  const moved = await ensureMigrated();
  if (moved?.error) throw new Error(moved.error);
  const failed = [];
  for (const step of [migrateSettingsKeys, ensureBuiltinSlides, ensureDefaultCategories, ensureCategoryDefaultAlerts, ensureCategoryKinds, moveLettersOutOfStories]) {
    try { await step(); } catch (e) { failed.push(step.name); console.error('[setup]', step.name, 'failed:', e.message); }
  }
  return failed;
}

export async function everyWake() {
  await freeze.init();
  await initCountdowns();
}

/** Saving one of these can move an edge. */
export const EDGE_DOCS = ['settings.json', 'schedule.json', 'schedule-dates.json', 'slides.json', 'freeze.json'];
/** The next moment an open screen must hear something that nobody saves just then: a countdown or a freeze begins or ends. */
export async function nextEdge(now) {
  await initCountdowns(); // a save lists them again too, but does not wait for it
  return Math.min(countdownEdge(now), freeze.nextEdge(now));
}
/** Say what began or ended after `since`, up to and including `now`. Start and end only: the screen counts down by itself. */
export async function tellEdges(since, now) {
  tellCountdownEdges(since, now);
  await freeze.evaluate({ force: true }); // always: a freeze that ran out while the school slept is already gone from the config
}

/** What is due and when the alarm must ring next, from the documents as they are now. `Date` here is the school's own. */
export async function plan({ marks, now, spread }) {
  const [settings, cache, feeds, averages, albums] = await Promise.all(PLAN_DOCS.map((name) => readJSON(name).catch(() => null))); // one damaged document must not stop the rest
  return planJobs({ docs: { settings, cache, feeds, averages, albums, backup: __host.school.backsUp(), moving: __host.school.moving() }, marks, now, spread });
}

/** The fetchers keep the old value and never throw, so each job looks at what really arrived. */
const JOBS = {
  newDay: async () => {
    await initCountdowns(); // a copy that was awake over midnight still has yesterday's
    const done = await Promise.allSettled([recordTodaysWord(), recordTodaysStory(), recordTodaysLetter()]);
    const bad = done.find((d) => d.status === 'rejected');
    if (bad) throw bad.reason;
    return true;
  },
  zmanim: async () => {
    const place = (await readJSON('settings.json'))?.location ?? {};
    // An answer without times leaves the cache, and so its fetchedAt, as it was (src/fetchers/index.js).
    const came = async (date) => { const started = new Date().toISOString(); return (await fetchZmanimOnly(place, date)).zmanim?.fetchedAt >= started; };
    const today = await came();
    const d = new Date(); d.setDate(d.getDate() + 1); // tomorrow's too: what the TV shows after midnight, and Shabbos ends on Friday
    const tomorrow = await came(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
    return today && tomorrow;
  },
  /**
   * Hebrew date, parsha, daily study, weather. Done when the Hebrew date and the study, English and Hebrew, are of now. Not looked at:
   * what may rightly be missing (parsha on a Yom Tov, Omer, Pirkei Avos) and what needs a helper browser (Hayom Yom, Tanya words).
   */
  dayData: async () => {
    const settings = (await readJSON('settings.json')) ?? {};
    const started = new Date().toISOString();
    const c = await fetchAll({ ...settings.location, zmanim: false });
    const now = (part) => part?.fetchedAt >= started;
    if (!now(c.hebrewDate) || !c.hebrewDate.hebrew) return false;
    if (dataSourceOf(settings) === 'local' && c.limudim?.source === 'pack' && now(c.limudim)) return true; // calculated here, and today's page of the pack
    const english = now(c.limudim) && (c.limudim.chumash || c.limudim.tanya);
    const hebrew = [[c.tanyaYomi, 'heRef'], [c.seferHamitzvot, 'displayHe'], [c.rambam1, 'displayHe']].some(([part, text]) => now(part) && part[text]);
    return !!(english && hebrew);
  },
  weather: async () => {
    const { location: place = {}, weather: wx = {} } = (await readJSON('settings.json')) ?? {};
    const zip = String(wx.zip || place.zip || '').trim(); const units = wx.units === 'C' ? 'C' : 'F';
    const has = (await readJSON('cache.json'))?.weather;
    if (has?.location?.zip === zip && has.units === units && Date.now() - Date.parse(has.fetchedAt) < 5 * 60_000) return true; // dayData brought it a moment ago
    const weather = await fetchWeather({ zip, units, timezone: place.timezone, previous: has });
    if (weather) await updateJSON('cache.json', (c) => ({ ...c, weather }), () => ({}));
    return !!weather;
  },
  averagesSheet: async () => { await syncSheet(); return true; },
  kiddushLevana: async () => { await recordKiddushLevana(); return true; },
  backup: async () => { const d = new Date(); return __host.school.backup(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`); },
  cleanup: async () => { await cleanFiles(); await purgeArchived(); await storedCodes().sweep(); return true; },
};
/** True only when it really worked; 'more' = a part of it, go on at the next alarm. `ms` = how long it may wait for other sites. */
export async function runJob(id, ms) {
  return withinTime(ms, async () => {
    if (id.startsWith('album:')) { const album = ((await readJSON('google-albums.json')) ?? []).find((a) => a?.url && `album:${a.id}` === id); return album ? photos.syncSlice(album) : true; }
    if (!id.startsWith('feed:')) return JOBS[id]();
    const feed = ((await readJSON('rss-feeds.json')) ?? []).find((f) => f?.url && `feed:${f.id}` === id); // the same one the planner took
    if (feed) await refreshRSSFeed(feed);
    return true;
  });
}
