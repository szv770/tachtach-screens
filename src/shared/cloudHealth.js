/**
 * What the health page and Home say about a school in the cloud (pure). There is no box there: what matters is each TV, the size of the
 * saved lists, and whether the timed work brings what it should. src/server/health.js gathers the facts, src/shared/health.js the rest.
 */
import { ago } from './health.js';

const MIN = 60_000;
/** A TV that is gone this long while the screen should be on is worth a word on Home. */
export const GONE_MS = 15 * MIN;

/**
 * Which TVs are missing: connected once, not here, last seen more than 15 minutes ago, and the screen was meant to be on all that time
 * (`resting(ms)`: the screen is dark on purpose then). So a TV that is switched off for the night is not reported the minute the day begins.
 * @param {{ id: string, name: string, online: boolean, lastSeenAt: string|null, joinedAt?: string|null }[]} screens  goneMs: a phone alert does not wait that long (cloud/native/app/alerts.mjs)
 */
export function goneTvs(screens, resting, now, goneMs = GONE_MS) {
  const gone = (screens || []).filter((s) => !s.online && now - Date.parse(s.lastSeenAt ?? s.joinedAt ?? '') > goneMs);
  if (!gone.length) return [];
  for (let t = now - GONE_MS; t <= now; t += MIN) if (resting(t)) return [];
  return gone.map((s) => s.id);
}

/** A TV says something every 30 s. One missed time: not off yet, but nobody should be told what it shows. After 90 s it counts as off. */
export const MISSED_MS = 40_000;
export const NOT_ANSWERING = 'Not answering, checking...';
/** Every TV that counts as on is silent. */
export const allWaiting = (screens) => { const on = (screens || []).filter((s) => s.online); return on.length > 0 && on.every((s) => s.waiting); };
/** "On", "On, but its picture stands still", "Off · last seen 3 hours ago": one TV in a few words. */
export function tvWords(s, now) {
  if (s.online && s.waiting) return NOT_ANSWERING;
  if (!s.online) return s.lastSeenAt ? `Off · last seen ${ago(now - Date.parse(s.lastSeenAt))}` : 'Off';
  if (s.picture === 'frozen') return 'On, but its picture stands still';
  return s.picture === 'ok' ? `On · picture checked ${ago(now - s.pictureAt)}` : 'On · picture not checked yet';
}
export function tvsHeadline(screens) {
  const on = screens.filter((s) => s.online).length;
  if (!screens.length) return 'No TV is connected yet';
  if (allWaiting(screens)) return screens.length === 1 ? 'Your TV is not answering, checking...' : 'The TVs are not answering, checking...';
  if (screens.length === 1) return on ? 'Your TV is on' : 'Your TV is off';
  return on === screens.length ? `All ${on} TVs are on` : `${on} of ${screens.length} TVs ${on === 1 ? 'is' : 'are'} on`;
}

const POWER = 'Check that the TV and its stick have power and Wi-Fi. It comes back by itself.';
const JOB = { dayData: 'Hebrew date and daily study', zmanim: 'Zmanim', weather: 'Weather', averagesSheet: 'Test marks sheet', newDay: 'The new day', kiddushLevana: 'Kiddush Levana', cleanup: 'Clean-up', backup: 'Nightly backup' };
const LIST = { 'settings.json': 'Settings', 'slides.json': 'Slides', 'announcements.json': 'Messages', 'schedule.json': 'Schedule', 'cache.json': 'Fetched data', 'activity.json': 'History', 'undo.json': 'Undo', 'roster.json': 'Names', 'occasions.json': 'Occasions', 'daily-words.json': 'Daily Word', 'daily-stories.json': 'Daily Story', 'averages.json': 'Test marks' };
export const listName = (file) => LIST[file] || String(file).replace(/\.json$/, '').replace(/^.*\//, 'News feed ').replace(/-/g, ' ');
const size = (b) => (b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1000))} KB`);

/** The rows that take the place of "Screen" and "This computer". */
export function cloudRows(f, now) {
  const rows = []; const add = (id, group, label, status, summary, extra = {}) => rows.push({ id, group, label, status, summary, ...extra });
  const tvs = f.screens || []; const gone = new Set(f.gone || []);
  add('screen-online', 'Screens', 'Your TVs', !tvs.length ? 'bad' : gone.size ? 'info' : 'ok', `${tvsHeadline(tvs)}.`, tvs.length ? {} : { help: 'Plug in a stick, or open your admin address with /tv at the end in the browser of any TV.', go: 'screens' });
  for (const s of tvs) {
    const frozen = s.online && s.picture === 'frozen';
    add(`tv-${s.id}`, 'Screens', s.name || 'TV', frozen || gone.has(s.id) ? 'bad' : s.online ? 'ok' : 'info', `${tvWords(s, now)}.`,
      frozen ? { help: 'Load its page again. If that does not help, unplug the stick for ten seconds.', fix: { action: 'reload-tv', id: s.id, label: 'Load the TV page again', needs: 'screen.control' } } : s.online ? {} : { help: POWER });
  }
  if (f.jobs) {
    const stuck = f.jobs.filter((j) => j.fails >= 3); const last = Math.max(0, ...f.jobs.map((j) => j.ok ?? 0));
    const name = (j) => `${JOB[j.id] || (j.id.startsWith('feed:') ? 'A news feed' : j.id.startsWith('album:') ? 'A photo album' : j.id)} (${j.ok ? `last worked ${ago(now - j.ok)}` : 'has not worked yet'})`;
    add('timed-work', 'Data', 'Automatic updates', stuck.length ? 'warn' : 'ok', stuck.length ? `Not coming in right now: ${stuck.map(name).join(', ')}.` : last ? `Working. The last one was ${ago(now - last)}.` : 'The first one is on its way.',
      stuck.length ? { help: 'It is tried again by itself. The screen keeps what it has meanwhile.' } : {});
  }
  if (f.storage) {
    const { bytes, biggest, limitBytes } = f.storage;
    add('storage', 'Storage', 'Saved lists', 'ok', `${size(bytes)} in all.${biggest ? ` The biggest is "${listName(biggest.name)}" with ${size(biggest.bytes)}; one list can have ${limitBytes / 1e6} MB.` : ''}`);
  }
  for (const d of f.largeDocuments || []) {
    add(`large-${d.name}`, 'Storage', `Size of "${listName(d.name)}"`, 'warn', `${size(d.bytes)}. It can not be saved any more above ${d.limitBytes / 1e6} MB.`, { help: 'Delete old entries from this list, or tell the developer.' });
  }
  return rows;
}
