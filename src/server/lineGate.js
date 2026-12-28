/**
 * Cloud version only: who may hold the live line (a WebSocket, cloud/native/src/lines.mjs) and whether they still may.
 * The line itself lives outside the app, because it must outlive a nap; the app only answers these two questions, with the
 * same gate the SSE stream has on the Pi (app.js: /stream behind stateGate and viewerStreamLimiter).
 */
import users from './users.js';
import { viewerPass, viewerGroup } from './live.js';
import { broadcast, getKioskClientCount } from './sse.js';
import { getScreenState, followPayload } from './screenState.js';

/**
 * STEP 5 (pairing) fills in these two, and nothing else in the live line has to change: which TV sends this request (its id, from the
 * pass it carries), and is that TV still paired. Until then nobody is a TV: a TV's own request ends at the gate with 404.
 */
export const pairing = { find: async (_req) => null, valid: async (_id) => false };
/** Lets a paired TV past a gate that only knows signed-in people and live viewers. */
export const orTv = (gate) => async (req, res, next) => {
  const tv = await Promise.resolve(req).then(pairing.find).catch(() => null); // a pairing that fails is no pairing
  if (tv) { req.tv = tv; return next(); }
  return gate(req, res, next);
};

const asked = new Map(); // ticket -> grant, only between lineGate and take() of the same request
/**
 * GET /stream in the cloud version. A browser gets 204 (EventSource then stops asking; the page uses it as "you may, but the line did
 * not open"). The school asks the same address with a ticket (`x-tt-line`: a visitor can not send any x-tt- header) and picks up the grant.
 */
export const lineGate = (req, res, next) => answer(req, res).catch(next);
async function answer(req, res) {
  const ticket = req.headers['x-tt-line'];
  if (ticket) {
    // Signed in counts before the live cookie: an admin who also opened the live link is not a public viewer.
    const s = req.tv ? null : await users.getSession(req.cookies?.tachtach_session);
    const grant = req.tv ? { kind: 'tv', tv: req.tv, group: `tv:${req.tv}` }
      : s ? { kind: 'page', session: s.sessionHash, group: `person:${s.user.id}` }
        : req.liveViewer ? { kind: 'viewer', pass: await viewerPass(), group: await viewerGroup(req.ip) } : null;
    const known = getScreenState().reportedAt;
    if (grant && grant.kind !== 'tv' && !known && getKioskClientCount()) broadcast('screen-command', { action: 'report' }); // where the TV is was forgotten in a nap: it says so at its next slide
    if (grant) asked.set(ticket, { grant, first: grant.kind !== 'tv' && known ? [{ type: 'screen-slide', data: followPayload() }] : [] });
  }
  res.status(204).end();
}
export function take(ticket) { const g = asked.get(ticket) ?? null; asked.delete(ticket); return g; }

/** For each grant: is it still good right now? Signed out, removed, expired, another live word, live view off, unpaired: no. */
export async function stillGood(grants) {
  const pass = grants.some((g) => g.kind === 'viewer') ? await viewerPass() : null;
  return Promise.all(grants.map(async (g) => {
    if (g.kind === 'page') return users.sessionAlive(g.session);
    if (g.kind === 'viewer') return !!pass && g.pass === pass;
    return g.kind === 'tv' && await pairing.valid(g.tv) === true;
  }));
}
