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
export const PLAN_DOCS = ['settings.json', 'cache.json', 'rss-feeds.json', 'averages.json'];

const pad = (n) => String(n).padStart(2, '0');
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const NEW_DAY = '00:01';
const DAY = range(6, 22).flatMap((h) => [`${pad(h)}:00`, `${pad(h)}:30`]);
const NIGHT = [NEW_DAY, ...range(1, 5).map((h) => `${pad(h)}:00`), '23:00'];
const GRID = [...NIGHT, ...DAY];
const HOURLY = [NEW_DAY, ...range(1, 23).map((h) => `${pad(h)}:00`)];
const FEED_TIMES = { hourly: HOURLY, every6hours: [NEW_DAY, '06:00', '12:00', '18:00'], daily: ['06:00'] };

/** @returns {{ id: string, times?: string[], moments?: number[], key: string, cap: number, done?: number }[]} in the order they must run */
export function jobsFor({ settings, cache, feeds, averages }, now) {
  const s = settings || {}; const place = s.location || {}; const wx = s.weather || {};
  const zip = wx.zip || place.zip;
  const own = /^([01]\d|2[0-3]):[0-5]\d$/.test(s.scheduler?.trackBTime ?? '') ? [s.scheduler.trackBTime] : [];
  const jobs = [
    // Today's daily word, story and letter go in the archive. No internet.
    { id: 'newDay', times: [NEW_DAY], key: '', cap: 60 },
    // Zmanim of today and tomorrow, Hebrew date, daily study, parsha, weather.
    { id: 'dayData', times: [NEW_DAY, '03:00', '06:00', '09:00', '12:00', '15:00', '18:00', '21:00', ...own], cap: 60, key: JSON.stringify([place.zip, place.locationId, place.lat, place.lon, place.timezone, s.dataSource]) },
  ];
  if (wx.enabled !== false && zip) jobs.push({ id: 'weather', times: GRID, cap: 60, key: JSON.stringify([zip, wx.units, place.timezone]) });
  if (averages?.sheet?.url && averages.sheet.auto !== false) jobs.push({ id: 'averagesSheet', times: GRID, cap: 360, key: averages.sheet.url });
  for (const f of Array.isArray(feeds) ? feeds : []) {
    if (f?.id && f.url) jobs.push({ id: `feed:${f.id}`, times: FEED_TIMES[f.refreshInterval] || FEED_TIMES.daily, cap: 360, key: f.url, done: Date.parse(f.lastFetched) || undefined });
  }
  if (normalizeKlSettings(s.kiddushLevana).enabled) {
    const kl = kiddushLevanaState(new Date(now), locationFrom(s, cache), s.kiddushLevana);
    jobs.push({ id: 'kiddushLevana', moments: [kl.firstEvening?.start, kl.lastNight?.start].filter(Number.isFinite), key: '', cap: 60 });
  }
  jobs.push({ id: 'cleanup', times: ['03:00'], key: '', cap: 360 });
  return jobs;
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
 * @param {{ docs: object, marks: object, now: number, D?: DateConstructor, spread?: number }} o D = the school's own Date;
 *   spread = a few seconds that differ per school, so not every school calls the same website in the same second
 * @returns {{ due: { id: string, key: string }[], next: number, ids: string[] }} next can lie in the past: something is due now
 */
export function planJobs({ docs, marks = {}, now, D = Date, spread = 0 }) {
  const jobs = jobsFor(docs, now);
  const due = []; let next = Infinity;
  for (const job of jobs) {
    const m = marks[job.id];
    const ok = m?.ok ?? (m ? undefined : job.done);
    const t = around(job, now, D, spread);
    const wanted = job.moments ? t.last > (ok ?? -Infinity) : ok === undefined || t.last > ok || (m && m.key !== job.key);
    if (!wanted) { next = Math.min(next, t.next); continue; }
    const at = m?.fails > 0 && m.triedKey === job.key ? retryAt(m, job.cap, spread) : now;
    if (at <= now) due.push({ id: job.id, key: job.key });
    next = Math.min(next, at);
  }
  return { due, next, ids: jobs.map((j) => j.id) };
}
