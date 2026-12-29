/**
 * Gathers the plain facts the health check needs (src/shared/health.js judges them).
 * Read-only, nothing here writes. Relative names only; no secrets, no absolute paths.
 */
import { albumTrouble } from './albumTrouble.js';
import path from 'path';
import { fileURLToPath } from 'url';
import { readdir, stat, readFile } from 'fs/promises';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { X509Certificate } from 'crypto';
import { readJSON } from './storage.js';
import { dataDir } from './dataDir.js';
import * as files from './fileStore.js';
import { largeDocuments, storageUsed, timedWork } from './cloudStore.js';
import { getScreenState, getAlive, getWatchdogStatus } from './screenState.js';
import { kioskRestartState } from './kioskRestart.js';
import { judgeAlive, CLOUD_LIMITS } from '../shared/kioskAlive.js';
import { cloudNative } from './cloudNative.js';
import { nightlyBackup } from './cloudSchool.js';
import { getKioskClientCount, getKioskLastSeenAt, getKioskConnectedSince, getOnlineScreens, getScreenSeen, getScreenNotes } from './sse.js';
import { screensStore, idOfKey } from './screensStore.js';
import { goneTvs, MISSED_MS } from '../shared/cloudHealth.js';
import { resolveFreeze, sanitizeConfig, coversScreen } from '../shared/freeze.js';
import { screenModeFor } from '../shared/shabbosPage.js';
import { getAlbumStatus } from './google-photos.js';
import { pdfToolsAvailable } from './pdf.js';
import { isLocalTlsEnabled } from './localTls.js';
import { subscriptionCount } from './push.js';
import { buildHealth } from '../shared/health.js';
import { ntpStatusCommand, parseNtpStatus } from './platform.js';

const run = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DATA = dataDir();

/** What the Home card and the health page both read: is a real screen connected, and what is it on. */
export function screenStatus() {
  const s = getScreenState();
  const clients = getKioskClientCount();
  const now = Date.now();
  const tvs = cloudNative() ? Object.values(cloudPictures(now)) : null;
  const a = tvs ? { at: null, frameAgeMs: null, skewMs: null } : getAlive();
  const verdict = tvs ? tvs.find((t) => t.status === 'frozen') ?? tvs.find((t) => t.status === 'ok') ?? { status: 'unknown', reason: '' } // several TVs: one that stands still counts
    : judgeAlive({ connected: clients > 0, connectedSince: getKioskConnectedSince(), aliveAt: a.at, frameAgeMs: a.frameAgeMs, visible: a.visible, now });
  if (tvs && verdict.note) { a.at = verdict.note.at; a.frameAgeMs = verdict.note.frameAgeMs; }
  const dog = getWatchdogStatus();
  const restart = kioskRestartState();
  return {
    // "Painting" is stronger than "connected": a hung browser keeps its connection (src/shared/kioskAlive.js).
    alive: { status: verdict.status, reason: verdict.reason, aliveAt: a.at ? new Date(a.at).toISOString() : null, frameAgeMs: a.frameAgeMs, skewMs: a.skewMs },
    watchdog: { restartsLastHour: dog.restartsLastHour, needsPerson: dog.needsPerson, lastAction: dog.lastAction ? { at: new Date(dog.lastAction.at).toISOString(), what: dog.lastAction.what } : null },
    restart,
    online: clients > 0,
    clients,
    lastSeenAt: getKioskLastSeenAt() ? new Date(getKioskLastSeenAt()).toISOString() : null,
    reportedAt: s.reportedAt ? new Date(s.reportedAt).toISOString() : null,
    slideId: s.slideId ?? null,
    slideIndex: s.slideIndex ?? 0,
    paused: !!s.isPaused,
    // Follow-the-TV / status line: epoch ms (server clock) + the ordered enabled list the TV reported.
    serverNow: Date.now(),
    lastSeenMs: getKioskLastSeenAt() || null,
    reportedAtMs: s.reportedAt || null,
    startedAtMs: s.startedAt || null,
    durationMs: s.durationMs ?? null,
    slides: s.slides || [],
    held: !!s.held,
    heldBy: s.heldBy || null,
    overlay: s.overlay || null,
    display: s.display ? { width: s.display.width, height: s.display.height, orientation: s.display.orientation } : null,
  };
}

/** Cloud version: is each TV that is on really painting? By its id, from the note on its line (cloud/native/src/lines.mjs tvNotes). */
function cloudPictures(now) {
  return Object.fromEntries(Object.entries(getScreenNotes()).map(([id, { since, note }]) => [id, { ...judgeAlive({ connected: true, connectedSince: since, aliveAt: note?.at ?? null, frameAgeMs: note?.frameAgeMs ?? null, visible: note?.visible, now }, CLOUD_LIMITS), note }]));
}
/**
 * Cloud version: every TV of the school. Names of TVs, never of people. `dark(ms)`: the screen is dark on purpose then; `paused(ms)`: somebody
 * or the off-hours stopped it, whatever it shows meanwhile. `zmanim` = the saved times, for whoever has to know when Shabbos is.
 * @returns {Promise<{ screens: { id: string, name: string, online: boolean, lastSeenAt: string|null, joinedAt: string|null, picture: 'ok'|'frozen'|'unknown', pictureAt: number|null }[], dark: (ms: number) => boolean, paused: (ms: number) => boolean, zmanim: object }>}
 */
export async function screensNow(now = Date.now()) {
  const [list, freeze, settings, cache] = await Promise.all([screensStore.list(), ...['freeze.json', 'settings.json', 'cache.json'].map((f) => readJSON(f).catch(() => null))]);
  const online = new Set(getOnlineScreens().map(idOfKey)); const seen = getScreenSeen(); const pictures = cloudPictures(now);
  const screens = list.filter((s) => s.connected).map((s) => ({
    id: s.id, name: s.name, online: online.has(s.id), lastSeenAt: seen[s.id] ? new Date(seen[s.id]).toISOString() : null, joinedAt: s.joinedAt,
    picture: pictures[s.id]?.status ?? 'unknown', pictureAt: pictures[s.id]?.note?.at ?? null,
    ...(online.has(s.id) && seen[s.id] && now - seen[s.id] > MISSED_MS ? { waiting: true } : {}),
  }));
  const config = sanitizeConfig(freeze); const tz = settings?.location?.timezone;
  const frozen = (ms) => resolveFreeze(config, ms, tz); const off = (ms) => screenModeFor(new Date(ms), cache?.zmanim?.today, settings) === 'off';
  const dark = (ms) => { const f = frozen(ms); return (!!f && coversScreen(f.mode)) || off(ms); };
  return { screens, dark, paused: (ms) => !!frozen(ms) || off(ms), zmanim: cache?.zmanim ?? null };
}
/** ... and which are missing while the screen should be on (Home, Health). */
export async function cloudScreens(now = Date.now()) {
  const { screens, dark } = await screensNow(now);
  return { screens, gone: goneTvs(screens, dark, now) };
}

async function backupsInfo() {
  let count = 0; let newest = 0;
  try {
    for (const f of await readdir(DATA)) {
      if (!f.endsWith('.bak')) continue;
      try { const st = await stat(path.join(DATA, f)); count++; newest = Math.max(newest, st.mtimeMs); } catch { /* ignore */ }
    }
  } catch { /* ignore */ }
  return { count, newestAt: newest ? new Date(newest).toISOString() : null };
}

async function certInfo() {
  if (!isLocalTlsEnabled()) return { enabled: false };
  try {
    const x = new X509Certificate(await readFile(path.join(DATA, 'tls', 'localhost.crt')));
    return { enabled: true, notAfter: new Date(x.validTo).toISOString() };
  } catch { return { enabled: true, notAfter: null }; }
}

let ntpMemo = { at: 0, v: null };
async function ntpSynced() {
  if (Date.now() - ntpMemo.at < 5 * 60_000) return ntpMemo.v;
  let v = null;
  try {
    const [cmd, args] = ntpStatusCommand(); // Linux: timedatectl (unchanged); Windows: w32tm /query /status
    const { stdout } = await run(cmd, args, { timeout: 3000, windowsHide: true });
    v = parseNtpStatus(stdout);
  } catch { /* not systemd / not installed / not allowed: unknown */ }
  ntpMemo = { at: Date.now(), v };
  return v;
}

/** @param {{ userId: string, clientNow?: number }} who */
export async function collectHealth({ userId, clientNow } = {}) {
  const now = Date.now();
  const [cache, settings, feeds, albums, up, bak, cert, disk, poppler, ntp, pushCount] = await Promise.all([
    readJSON('cache.json').catch(() => null),
    readJSON('settings.json').catch(() => null),
    readJSON('rss-feeds.json').catch(() => []),
    readJSON('google-albums.json').catch(() => []),
    files.usage('uploads'), backupsInfo(), certInfo(), files.space(),
    pdfToolsAvailable().catch(() => null), ntpSynced(),
    userId ? subscriptionCount(userId).catch(() => 0) : 0,
  ]);
  const c = cache || {};
  const cloud = cloudNative() ? { ...(await cloudScreens(now)), storage: storageUsed(), jobs: await timedWork().catch(() => null) } : {};
  const albumRows = await Promise.all((Array.isArray(albums) ? albums : []).map(async (a) => {
    const st = await getAlbumStatus(a.url).catch(() => ({}));
    return { id: a.id, name: a.name || a.title || '', status: st.status || 'not_synced', photoCount: st.photoCount || 0, lastSync: st.lastSync || null, error: st.error || null, troubleSince: albumTrouble(a.id, now) };
  }));
  const tz = settings?.location?.timezone;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: tz || undefined, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));
  const skew = Number.isFinite(clientNow) ? now - clientNow : null;
  // Cloud version: "fetched just now" says nothing when what came is empty, or a note that the pack has no page for today.
  const without = cloudNative() ? { study: !(c.limudim?.chumash || c.limudim?.tanya), hayom: !c.hayomYom || !!c.hayomYom.missing || !(c.hayomYom.none || c.hayomYom.en || c.hayomYom.he) } : {};
  const facts = {
    screen: screenStatus(),
    cache: {
      today,
      zmanimFetchedAt: c.zmanim?.fetchedAt || null,
      hayomYom: c.hayomYom ? { fetchedAt: c.hayomYom.fetchedAt, forDate: c.hayomYom.forDate, missing: without.hayom } : null,
      limudim: c.limudim ? { fetchedAt: c.limudim.fetchedAt, missing: without.study } : null,
      hebrewDate: c.hebrewDate ? { fetchedAt: c.hebrewDate.fetchedAt, forDate: c.hebrewDate.forDate } : null,
      weather: c.weather ? { fetchedAt: c.weather.fetchedAt } : null,
      weatherEnabled: settings?.weather?.enabled !== false,
    },
    feeds: (Array.isArray(feeds) ? feeds : []).map((f) => ({ id: f.id, name: f.name, lastFetched: f.lastFetched || null, itemCount: f.itemCount, refreshInterval: f.refreshInterval })),
    albums: albumRows,
    disk, uploadsBytes: up.bytes, uploadsCount: up.count,
    config: { timezoneSet: typeof tz === 'string' && tz.length > 0 },
    process: { uptimeSec: Math.round(process.uptime()), node: process.versions.node },
    tls: cert,
    push: { subscribedHere: pushCount },
    backups: bak,
    poppler,
    clock: { skewMs: skew, ntpSynced: ntp },
    platform: process.platform, cloud: cloudNative(), nightly: nightlyBackup(),
    largeDocuments: largeDocuments(), ...cloud,
  };
  return buildHealth(facts, now);
}
