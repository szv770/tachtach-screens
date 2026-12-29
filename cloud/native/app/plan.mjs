/**
 * What has to happen, and when the school's one alarm must ring next. Pure: no clock, no files, no internet.
 * A job runs at set times of the school's own day. It is due when the latest of those times is newer than its last success, so
 * days that were missed are caught up once. The list of all timed work of the Pi, and what became of it: ../README.md.
 */
import { kiddushLevanaState, locationFrom, normalizeKlSettings } from '../../../src/shared/kiddushLevana.js';

const MIN = 60_000;
/** Retries that wait this long or longer join the ordinary :00 / :30 alarms instead of waking the school by themselves. */
const HALF_HOUR = 30 * MIN;
const RETRY_FIRST = 5 * MIN;

/** The documents a plan is made from: saving one of these moves the alarm. */
export const PLAN_DOCS = ['settings.json', 'cache.json', 'rss-feeds.json', 'averages.json', 'google-albums.json'];

const pad = (n) => String(n).padStart(2, '0');
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const NEW_DAY = '00:01';
const DAY = range(6, 22).flatMap((h) => [`${pad(h)}:00`, `${pad(h)}:30`]);
const NIGHT = [NEW_DAY, ...range(1, 5).map((h) => `${pad(h)}:00`), '23:00'];
const GRID = [...NIGHT, ...DAY];
const EVERY_3_HOURS = [NEW_DAY, '03:00', '06:00', '09:00', '12:00', '15:00', '18:00', '21:00'];
const HOURLY = [NEW_DAY, ...range(1, 23).map((h) => `${pad(h)}:00`)];
const FEED_TIMES = { hourly: HOURLY, every6hours: [NEW_DAY, '06:00', '12:00', '18:00'], daily: ['06:00'] };
/** Photo albums: the page is big, so what the Pi looks at every 15 minutes to an hour is looked at every three hours here. */
const albumTimes = (minutes) => (minutes >= 1440 ? FEED_TIMES.daily : minutes >= 360 ? FEED_TIMES.every6hours : EVERY_3_HOURS);
/** Another link or number of photos, or somebody pressed "Sync now" (syncAsked): due at once. */
export const albumKey = (a) => JSON.stringify([a.url, a.maxPhotos ?? null, a.syncAsked ?? null]);

/** moving = the school is still coming in: its files belong to the move, nobody else touches them.
 * @returns {{ id: string, times?: string[], moments?: number[], key: string, cap: number, done?: number }[]} in the order they must run; done = the last time it worked according to the document itself, so also when a person did it */
export function jobsFor({ settings, cache, feeds, averages, albums, backup, moving }, now) {
  const s = settings || {}; const place = s.location || {}; const wx = s.weather || {};
  const zip = wx.zip || place.zip;
  const own = /^([01]\d|2[0-3]):[0-5]\d$/.test(s.scheduler?.trackBTime ?? '') ? [s.scheduler.trackBTime] : [];
  const where = JSON.stringify([place.zip, place.locationId, place.lat, place.lon, place.timezone, s.dataSource]);
  const jobs = [
    // Today's daily word, story and letter go in the archive. No internet.
    { id: 'newDay', times: [NEW_DAY], key: '', cap: 60 },
    // Hebrew date, daily study, parsha, weather. Before the zmanim: calculated zmanim need the coordinates it finds for a new zip.
    { id: 'dayData', times: EVERY_3_HOURS.concat(own), cap: 60, key: where },
  ];
  // Of today and tomorrow. A job of its own, so that a dead or endless study site can not hold them back, nor make them be asked for again.
  if (place.zip || place.locationId || (s.dataSource === 'local' && place.lat != null)) jobs.push({ id: 'zmanim', times: EVERY_3_HOURS.concat(own), cap: 60, key: where });
  if (wx.enabled !== false && zip) jobs.push({ id: 'weather', times: GRID, cap: 60, key: JSON.stringify([zip, wx.units, place.timezone]) });
  if (averages?.sheet?.url && averages.sheet.auto !== false) jobs.push({ id: 'averagesSheet', times: GRID, cap: 60, key: averages.sheet.url, done: Date.parse(averages.sheet.lastSync) });
  for (const f of Array.isArray(feeds) ? feeds : []) {
    if (f?.id && f.url) jobs.push({ id: `feed:${f.id}`, times: FEED_TIMES[f.refreshInterval] || FEED_TIMES.daily, cap: f.refreshInterval === 'hourly' ? 60 : 360, key: f.url, done: Date.parse(f.lastFetched) });
  }
  for (const a of Array.isArray(albums) && !moving ? albums : []) if (a?.id && a.url && a.enabled !== false) jobs.push({ id: `album:${a.id}`, times: albumTimes(Number(a.refreshInterval)), cap: 180, key: albumKey(a) });
  if (normalizeKlSettings(s.kiddushLevana).enabled) {
    const kl = kiddushLevanaState(new Date(now), locationFrom(s, cache), s.kiddushLevana);
    jobs.push({ id: 'kiddushLevana', moments: [kl.firstEvening?.start, kl.lastNight?.start].filter(Number.isFinite), key: '', cap: 60 });
  }
  if (backup) jobs.push({ id: 'backup', times: ['02:00'], key: '', cap: 360 }); // an encrypted copy of all documents (src/backup.mjs), when there is a bucket
  if (!moving) jobs.push({ id: 'cleanup', times: ['03:00'], key: '', cap: 360 });
  // Two feeds with one id (only a file edited by hand can have that) would share one mark and make each other due for ever: the first counts.
  const seen = new Set();
  return jobs.filter((j) => !seen.has(j.id) && seen.add(j.id));
}

/** The latest planned time up to now, and the next one after it. The day before and after are looked at too. */
function around(job, now, D, spread) {
  let last = -Infinity; let next = Infinity;
  const see = (t) => { if (t <= now) last = Math.max(last, t); else next = Math.min(next, t); };
  for (const t of job.moments || []) see(t);
  const d = new D(now);
  for (const time of job.times || []) {
    const [h, m] = time.split(':').map(Number);
    for (const day of [-1, 0, 1]) see(new D(d.getFullYear(), d.getMonth(), d.getDate() + day, h, m).getTime());
  }
  return { last, next: job.times ? next + spread : next };
}

/** 5, 10, 20, 40 minutes ... never more than the job's cap (minutes). */
function retryAt(mark, cap, spread) {
  const wait = Math.min(cap * MIN, RETRY_FIRST * 2 ** Math.min(mark.fails - 1, 12));
  const at = mark.tried + wait;
  return wait < HALF_HOUR ? at : Math.ceil(at / HALF_HOUR) * HALF_HOUR + spread;
}

/**
 * A mark is { ok, key } of the last success and { tried, fails, triedKey } of tries since then. `key` is what the work depends on
 * (place, address): when that changed the work is due at once, whatever was done before.
 * `more` on a mark: a part is done and the work goes on at the next alarm (a big photo album).
 * @param {{ docs: object, marks: object, now: number, D?: DateConstructor, spread?: number }} o D = the school's own Date;
 *   spread = a few seconds that differ per school, so not every school calls the same website in the same second
 * @returns {{ due: { id: string, key: string, fails: number }[], next: number, keys: Record<string, string> }} fails = tries that failed just before; keys = every job there is; next can lie in the past: something is due now
 */
export function planJobs({ docs, marks = {}, now, D = Date, spread = 0 }) {
  const jobs = jobsFor(docs, now);
  const due = []; let next = Infinity;
  for (const job of jobs) {
    let m = marks[job.id];
    // Newer than our own last try: a person did it ('Sync now'). That ends the waiting after failures too.
    if (job.done <= now && !(job.done <= (m?.tried ?? m?.ok))) m = { ok: job.done, key: m ? m.triedKey ?? m.key : job.key };
    const ok = m?.ok;
    const t = around(job, now, D, spread);
    const wanted = job.moments ? t.last > (ok ?? -Infinity) : ok === undefined || m.more || t.last > ok || (m && m.key !== job.key);
    if (!wanted) { next = Math.min(next, t.next); continue; }
    const fails = m?.triedKey === job.key && m.fails || 0;
    const at = fails ? retryAt(m, job.cap, spread) : now;
    if (at <= now) due.push({ id: job.id, key: job.key, fails });
    next = Math.min(next, at);
  }
  return { due, next, keys: Object.fromEntries(jobs.map((j) => [j.id, j.key])) };
}
