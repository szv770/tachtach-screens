/**
 * The first script of every page of the cloud version (../build.mjs): `Date` and `Intl` become the SCHOOL's, whatever the stick or phone
 * thinks. The zone stands on <html data-zone> when the page arrives (../src/copy.mjs), so it is there before the first paint. How far the
 * device's clock is off is known from the first /api/state answer (src/shared/serverClock.js) and remembered for the next start.
 * On the Pi this file does not exist: page and server are one machine.
 */
import { makeSchoolDate, makeSchoolIntl, zoneOr } from '../src/schoolTime.mjs';

const KEEP = 'tt.clock-ahead';
const RealDate = Date; const RealIntl = Intl; const root = document.documentElement;
let zone = null; let ahead = 0; // the school's clock minus ours
try { ahead = Number(localStorage.getItem(KEEP)) || 0; } catch { /* no memory: right after the first answer */ }

function live(tz) {
  if (tz === zone) return;
  zone = tz; root.dataset.zone = tz;
  window.Date = makeSchoolDate(tz, RealDate, () => RealDate.now() + ahead);
  window.Intl = makeSchoolIntl(tz, RealIntl);
}
live(zoneOr(root.dataset.zone));
function setAhead(ms) {
  ahead = Math.abs(ms) > 2000 ? ms : 0;
  try { if (ahead) localStorage.setItem(KEEP, String(ahead)); else localStorage.removeItem(KEEP); } catch { /* private window */ }
}

/**
 * The device's clock can be put right (or wrong) while the page is open. performance.now() does not move with it, but it can stand still
 * while the device sleeps, and that looks like a jump forward too. So the jump is taken off `ahead` only when it can not be sleep: back, or
 * just as far as the clock was wrong. In every case the page asks the school at once (src/screen/hooks/useSSE.js).
 */
let gap = RealDate.now() - performance.now();
function jumped() {
  const was = gap; gap = RealDate.now() - performance.now(); const jump = gap - was;
  if (Math.abs(jump) <= 2000) return;
  if (jump < 0 || Math.abs(ahead - jump) < 10_000) setAhead(ahead - jump);
  try { sessionStorage.removeItem('tt.clock'); } catch { /* no memory */ } // what the TV's own copy says about this clock is over (src/shared/serverClock.js)
  setTimeout(() => window.dispatchEvent(new Event('tt-clock-jump')));
}
setInterval(jumped, 1000);

window.__ttClock = {
  /** What the device itself thinks. */
  device: () => RealDate.now(),
  /** What the school said just now. Two seconds are the network's: a countdown must not jump for them. */
  learn(at, tz) {
    jumped(); // first, or a jump of just now would be taken off what is learned here
    const off = at - RealDate.now();
    if (Math.abs(off - ahead) > 2000) setAhead(off);
    if (tz) live(zoneOr(tz, zone)); // somebody chose another zone in Settings
  },
};
