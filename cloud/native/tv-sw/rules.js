/** What the TV's own copy may hold, and how much (pure; sw.js and the tests use it). */
export const LIMIT = 300 * 1024 * 1024; // a cheap stick has 8 GB in all, about half of it free
export const BIGGEST = 25 * 1024 * 1024;
/** Bringing things ahead stops here; what is really shown may fill the rest. */
export const PREFETCH_TO = 0.8;
const OLD_DAYS = 14;

/** Answers besides /api/state. A list, so that a new address is never kept by accident (the private video link must not be). */
export const DATA = /^\/api\/(kiddush-levana\/shown|google-album\/[^/?]+\/photos|rss\/cache\/[^/?]+)$/;
/** Files of the school. Videos stay out: one of them can be bigger than all the rest. */
const FILE = /^\/(uploads|fonts|google-photos)\/[^?#]+\.(jpe?g|png|webp|gif|avif|svg|woff2?|ttf|otf)$/i;
export const mayKeep = (path) => FILE.test(path) && !path.includes('..');

/** Which addresses must go: unused for two weeks, then the longest unused, the biggest of those first, until the rest is within `limit`. `index`: address -> [bytes, day of last use]. */
export function overLimit(index, limit, day) {
  const out = []; let sum = 0; const rest = [];
  for (const [u, [bytes, last]] of Object.entries(index)) { if (day - last > OLD_DAYS) out.push(u); else { sum += bytes; rest.push([u, bytes, last]); } }
  rest.sort((a, b) => a[2] - b[2] || b[1] - a[1]);
  for (const [u, bytes] of rest) { if (sum <= limit) break; out.push(u); sum -= bytes; }
  return out;
}
