/**
 * Who may have an uploaded file (/uploads) or font (/fonts). On this machine: whoever can reach the server, as always. In the cloud
 * version the address is on the internet: a signed-in person, a paired TV, or somebody with the live link; a stranger gets 404.
 *
 * A live viewer gets every font (the look of the screen needs them) but only those uploads that his own copy of the state speaks of: the
 * pictures of slides that are switched on, the logo, background photos, and photos of speakers when the school shows them on the live link.
 * So a picture that is only in the library, on a slide that is off or in a draft stays in the school.
 */
import { cloudNative } from './cloudNative.js';
import { isViewer, viewerState } from './live.js';
import { orTv, pairing } from './lineGate.js';
import { localhostOrAuth, userForRequest } from './middleware.js';
import { readJSON } from './storage.js';
import { getStateExtras } from './announcements-store.js';
import { shiurimForKiosk } from './shiurimStore.js';
import { occasionsForKiosk } from './occasionsStore.js';

const ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
async function readShown() {
  const [settings, slides, posts, shiurim, occasions] = await Promise.all([
    readJSON('settings.json'), readJSON('slides.json'), getStateExtras(), shiurimForKiosk().catch(() => null), occasionsForKiosk().catch(() => null),
  ]);
  const seen = viewerState({ settings: settings ?? {}, slides: (slides ?? []).filter((s) => s?.enabled !== false), ...posts, shiurim, occasions });
  return new Set(JSON.stringify(seen).match(ID)); // every upload has such an id in its name: page 2, the blurred copy and the small photo too
}
let shown = { at: 0, ids: null };
const idOf = (path) => { try { return decodeURIComponent(path).match(ID)?.[0] ?? null; } catch { return null; } };
/** Kept for five seconds; a file it does not know makes it look again after one, because a new picture is asked for at once. */
async function mayView(path) {
  const id = idOf(path); if (!id) return false;
  const age = Math.abs(Date.now() - shown.at);
  if (!shown.ids || age > 5000 || (!shown.ids.has(id) && age > 1000)) { const ids = readShown(); shown = { at: Date.now(), ids: await ids }; }
  return shown.ids.has(id);
}

const inside = orTv(localhostOrAuth);
export async function filesGate(req, res, next) {
  if (!cloudNative()) return next();
  try {
    const known = await userForRequest(req) || await pairing.find(req); // an admin who also opened the live link is no visitor
    if (!known && await isViewer(req)) return req.baseUrl === '/fonts' || await mayView(req.path) ? next() : res.status(404).end();
  } catch { return res.status(404).end(); }
  return inside(req, res, next);
}
