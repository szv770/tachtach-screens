/**
 * Phone alerts of a school in the cloud: a TV that is gone although it should be on, that it is back, and zmanim that are too old. On the Pi
 * a timer looks every minute (startPushMonitor in src/server/push.js). Here every alarm looks, and while somebody gets alerts and a TV is on
 * at least one alarm rings every quarter of an hour: a TV without power says nothing, only its pings stop.
 *
 * What was sent stands in the school's database (src/school.mjs), so a nap or a new version of the program sends nothing twice.
 */
import { anybodyHears, sendPush, evaluateZmanim, OFFLINE_AFTER_MS } from '../../../src/server/push.js';
import { screensNow } from '../../../src/server/health.js';
import { getScreenNotes } from '../../../src/server/sse.js';
import { goneTvs } from '../../../src/shared/cloudHealth.js';
import { videoRestNow } from '../../../src/shared/videoLayout.js';
import { zmanimFresh } from '../../../src/shared/shabbosPage.js';
import { zmanMinutes } from '../../../src/shared/dayNight.js';

const MIN = 60_000;
export const LOOK_MS = 15 * MIN;
/** Missed at two looks this far apart: after a new version every line breaks for a moment, and nobody noted when the TVs were last here. */
export const SURE_MS = 3 * MIN;
/** After a power cut the TVs come back one after the other: one message for all. */
export const BACK_MS = MIN;
const SEND_MS = 20_000;

/** Shabbos or Yom Tov: nothing is sent. When the times are missing or old the window is wide, never narrow. */
export function resting(now, zmanim, D = Date) {
  const d = new D(now); const z = zmanim?.today; const has = (k) => zmanMinutes(z?.[k]) != null;
  return videoRestNow(d, z, zmanimFresh(zmanim?.fetchedAt, d) && (has('candleLighting') || has('sunset')) && (has('restEnds') || (has('tzeit7083deg') && d.getDay() !== 6)));
}

const names = (list) => (list.length > 4 ? `${list.slice(0, 3).join(', ')} and ${list.length - 3} more` : list.join(', ').replace(/, ([^,]*)$/, ' and $1'));
const have = (list) => (list.length === 1 ? 'has' : 'have');
/** The words of the Pi, with the name of the TV: here a school can have several. */
function words(fresh, away, back, long) {
  const still = away.length ? ` Still offline: ${names(away)}.` : '';
  if (fresh.length) {
    const all = [...fresh, ...away]; const came = back.length ? ` Back online: ${names(back)}.` : '';
    return { title: all.length > 1 ? `${all.length} screens offline` : 'Screen offline', body: `${names(all)} ${have(all)} not been connected for ${long ? 'more than an hour' : 'a few minutes'}.${came}`, renotify: true };
  }
  return { title: back.length > 1 ? `${back.length} screens are back online` : 'Screen is back online', body: `${names(back)} reconnected.${still}` };
}

/**
 * Pure. state: { tvs: { [id]: { missed: ms, told: bool } }, zmanim: bool, next: ms|null }, null at first. What is held back (Shabbos, Yom Tov,
 * off-hours, a paused screen) is judged again afterwards, and so only said when it is still true.
 * @param {{ screens: object[], paused: (ms: number) => boolean, zmanim: object, since: Record<string, number>, state: object|null, now: number }} o since = when the line of a TV that is on was opened
 * @returns {{ state: object, say: object[] }} state.next = when to look again even if nothing else wakes the school
 */
export function judge({ screens, paused, zmanim, since = {}, state, now, D = Date }) {
  const was = Object.fromEntries(screens.filter((s) => state?.tvs?.[s.id]).map((s) => [s.id, state.tvs[s.id]])); // a TV that was disconnected is forgotten
  const told = (tvs) => Object.fromEntries(Object.entries(tvs).filter(([, t]) => t.told));
  if (resting(now, zmanim, D)) return { state: { tvs: told(was), zmanim: !!state?.zmanim, next: null }, say: [] };
  const say = [];
  const z = evaluateZmanim({ alerted: !!state?.zmanim }, zmanim?.fetchedAt || null, now);
  if (z.action) say.push({ title: 'Zmanim are out of date', body: 'The zmanim have not refreshed in over 12 hours.', tag: 'zmanim-stale' });
  if (paused(now)) return { state: { tvs: told(was), zmanim: z.state.alerted, next: null }, say };

  const off = screens.filter((s) => !s.online); const on = screens.filter((s) => s.online);
  const tvs = Object.fromEntries([...off.map((s) => [s.id, was[s.id] ?? { missed: now, told: false }]), ...on.filter((s) => was[s.id]?.told).map((s) => [s.id, was[s.id]])]);
  const waiting = off.filter((s) => !tvs[s.id].told); const gone = (ms) => { const ids = goneTvs(waiting, paused, now, ms); return waiting.filter((s) => ids.includes(s.id)); };
  // One of them is sure: then all that went with it (a power cut) are named together.
  const fresh = gone(OFFLINE_AFTER_MS).some((s) => now - tvs[s.id].missed >= SURE_MS) ? gone(SURE_MS) : [];
  const back = on.filter((s) => tvs[s.id]); const ready = fresh.length > 0 || back.some((s) => now - (since[s.id] ?? 0) >= BACK_MS) ? back : [];
  if (fresh.length || ready.length) {
    const name = (s) => s.name || 'TV'; const long = fresh.length > 0 && fresh.every((s) => now - Date.parse(s.lastSeenAt ?? s.joinedAt) > 60 * MIN);
    say.push({ ...words(fresh.map(name), off.filter((s) => tvs[s.id].told).map(name), ready.map(name), long), tag: 'screen-offline' });
  }
  for (const s of ready) delete tvs[s.id];
  for (const s of fresh) tvs[s.id] = { ...tvs[s.id], told: true };

  const look = on.length ? [now + LOOK_MS] : [];
  for (const s of off) if (!tvs[s.id].told) { const at = Math.max(tvs[s.id].missed + SURE_MS, Date.parse(s.lastSeenAt ?? s.joinedAt ?? '') + OFFLINE_AFTER_MS + 1000); if (at) look.push(at > now ? at : now + LOOK_MS); } // past: the day has only just begun
  if (!ready.length) for (const s of back) look.push((since[s.id] ?? now) + BACK_MS);
  return { state: { tvs, zmanim: z.state.alerted, next: look.length ? Math.min(...look) : null }, say };
}

/** `save(null)`: nobody gets alerts, nothing is planned. What will be sent is written down first; when it reached nobody, it is judged anew next time. */
export async function lookAfterTvs({ state, now, save }) {
  if (!(await anybodyHears())) return save(null);
  const { screens, paused, zmanim } = await screensNow(now);
  const since = Object.fromEntries(Object.entries(getScreenNotes()).map(([id, n]) => [id, n.since]));
  const { state: next, say } = judge({ screens, paused, zmanim, since, state, now });
  await save(next);
  for (const message of say) {
    let timer; const late = new Promise((r) => { timer = setTimeout(r, SEND_MS, null); });
    const r = await Promise.race([sendPush(message), late]); clearTimeout(timer);
    if (r?.total && !r.sent) await save({ ...(message.tag === 'zmanim-stale' ? { ...next, zmanim: false } : { ...next, tvs: state?.tvs ?? {} }), next: now + LOOK_MS });
  }
}
