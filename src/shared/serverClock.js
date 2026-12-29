/**
 * The time to show and to count down with: the server's. On the Pi the page and the server are one machine and nothing here ever moves.
 * In the cloud version a TV can have a wrong clock (a stick after a power cut), so every /api/state answer there says the school's time in
 * `x-tt-now` and its zone in `x-tt-zone` (src/server/app.js). Its pages run cloud/native/page/clock.js before anything else: there `Date`
 * and `Intl` themselves are the school's, so `ahead` stays 0 and every `new Date()` in a page is right without knowing about this.
 */
let ahead = 0; // the server's clock minus ours
export const serverAhead = () => ahead;
export const serverNow = () => Date.now() + ahead;
/** `r` = an answer of /api/state. Changes only when it is off by more than two seconds: the network takes time too, and a countdown must not jump. */
export function learnServerTime(r) {
  if (r.headers.get('x-tt-saved')) return; // the TV's own copy (cloud/native/tv-sw/): its time is from then, see learnFromCopy
  const at = Number(r.headers.get('x-tt-now'));
  const off = at - Date.now();
  if (at > 0 && globalThis.__ttClock) { globalThis.__ttClock.learn(at, r.headers.get('x-tt-zone')); ahead = 0; }
  else if (at > 0 && Math.abs(off - ahead) > 2000) ahead = Math.abs(off) > 2000 ? off : 0;
  if (at > 0 && r.ok) { heardAt = at; copyAt = null; notBefore = 0; try { sessionStorage.setItem('tt.clock', '1'); } catch { /* no memory: a start without internet then trusts less */ } }
}

// ── a TV without a connection (cloud version only; what it then shows: offlineDay.js) ──
let heardAt = 0; // the school's clock at its last answer
let copyAt = null; // when that answer was saved, while the page lives from its own copy
let notBefore = 0; // the device's clock was reset: until it is past this, nobody knows what time it is
const SLACK = 2 * 60_000;
const TRUSTED = 10 * 60_000;
/** When the school last answered (its clock), 0: never. */
export const lastHeard = () => heardAt;
export const fromCopy = () => copyAt !== null;
/** A stick has no battery for its clock: after a power cut without internet it can stand at yesterday or at 1970. Then no time, no date and nothing that hangs on Shabbos may be guessed. */
export const timeUnknown = () => notBefore > 0 && Date.now() < notBefore;
/**
 * `r` = the copy of an /api/state answer: x-tt-saved = the school's clock when it was saved, x-tt-device = this device's clock then.
 * A clock that went back is not believed. One that was far off when it was saved can have been put right or reset since: only a page that
 * was loaded again in the same browser session (no power cut) goes on with the difference.
 */
export function learnFromCopy(r, { device = globalThis.__ttClock?.device() ?? Date.now(), sameSession } = {}) {
  const saved = Number(r.headers.get('x-tt-saved')); const then = Number(r.headers.get('x-tt-device'));
  if (!(saved > 0) || !(then > 0)) return;
  heardAt = copyAt = saved; const off = saved - then;
  if (sameSession === undefined) { try { sameSession = sessionStorage.getItem('tt.clock') === '1'; } catch { sameSession = false; } }
  const page = globalThis.__ttClock; const zone = r.headers.get('x-tt-zone'); // then Date itself is put right, and `ahead` stays 0
  if (device >= then && (Math.abs(off) <= TRUSTED || sameSession)) { if (page) { page.learn(device + off, zone); ahead = 0; } else ahead = Math.abs(off) > 2000 ? off : 0; notBefore = 0; return; }
  page?.learn(device, zone); ahead = 0; notBefore = device >= saved - SLACK ? 0 : saved - SLACK;
}
