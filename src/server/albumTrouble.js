/**
 * Albums whose photos a TV could not show (it says so in its "I am painting" note, src/shared/kioskAlive.js): the TV leaves the slide out, and
 * Health says which album it is. In memory only: a TV repeats its note, and what nobody repeats is over.
 */
const KEEP_MS = 15 * 60_000;
const seen = new Map(); // album id -> { since, at }

export function noteAlbums(ids, now = Date.now()) {
  for (const id of ids) seen.set(id, { since: seen.get(id)?.since ?? now, at: now });
}
/** When the trouble with this album began, or null. */
export function albumTrouble(id, now = Date.now()) {
  const t = seen.get(id); if (!t) return null;
  if (now - t.at > KEEP_MS) { seen.delete(id); return null; }
  return t.since;
}
