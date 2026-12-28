/**
 * The time to show and to count down with: the server's. On the Pi the page and the server are one machine and nothing here ever moves.
 * In the cloud version a TV can have a wrong clock (a stick after a power cut), so every /api/state answer there says the school's time in
 * `x-tt-now` (src/server/app.js), and the page compares. Only the clock: the time ZONE is still the device's own until step 5
 * (docs/saas/NO-SERVER-PLAN.md, problem 13).
 */
let ahead = 0; // the server's clock minus ours
export const serverAhead = () => ahead;
export const serverNow = () => Date.now() + ahead;
/** `r` = an answer of /api/state. Changes only when it is off by more than two seconds: the network takes time too, and a countdown must not jump. */
export function learnServerTime(r) {
  const at = Number(r.headers.get('x-tt-now'));
  const off = at - Date.now();
  if (at > 0 && Math.abs(off - ahead) > 2000) ahead = Math.abs(off) > 2000 ? off : 0;
}
