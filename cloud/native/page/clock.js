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

window.__ttClock = {
  /** What the device itself thinks. */
  device: () => RealDate.now(),
  /** What the school said just now. Two seconds are the network's: a countdown must not jump for them. */
  learn(at, tz) {
    const off = at - RealDate.now();
    if (Math.abs(off - ahead) > 2000) {
      ahead = Math.abs(off) > 2000 ? off : 0;
      try { if (ahead) localStorage.setItem(KEEP, String(ahead)); else localStorage.removeItem(KEEP); } catch { /* private window */ }
    }
    if (tz) live(zoneOr(tz, zone)); // somebody chose another zone in Settings
  },
};
