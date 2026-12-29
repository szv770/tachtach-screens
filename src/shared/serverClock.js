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
  const at = Number(r.headers.get('x-tt-now'));
  if (at > 0 && globalThis.__ttClock) return globalThis.__ttClock.learn(at, r.headers.get('x-tt-zone'));
  const off = at - Date.now();
  if (at > 0 && Math.abs(off - ahead) > 2000) ahead = Math.abs(off) > 2000 ? off : 0;
}
