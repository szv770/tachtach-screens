/**
 * Cloud version only: who may hold the live line (a WebSocket, cloud/native/src/lines.mjs) and whether they still may.
 * The line itself lives outside the app, because it must outlive a nap; the app only answers these two questions, with the
 * same gate the SSE stream has on the Pi (app.js: /stream behind stateGate and viewerStreamLimiter).
 */
import users from './users.js';
import { viewerPass, viewerGroup } from './live.js';
import { broadcast, getKioskClientCount, getOnlineScreens } from './sse.js';
import { getScreenState, followPayload } from './screenState.js';
import { screensStore, idOfKey } from './screensStore.js';

export const TV_COOKIE = 'tt_screen';
/** Which TV sends this request (the key of the pass it carries, screensStore.js), and is that pass still good. An object, so the tests can stand in for it. `x-tt-good`: for the front door's counters (cloud/native/src/front.mjs). */
export const pairing = { find: async (req) => { const tv = await screensStore.find(req.cookies?.[TV_COOKIE]); if (tv) req.res?.set?.('x-tt-good', 'screen'); return tv; }, valid: (key) => screensStore.valid(key) };
/** Lets a paired TV past a gate that only knows signed-in people and live viewers. */
export const orTv = (gate, { personFirst = false } = {}) => async (req, res, next) => {
  // A computer that was once connected as a screen and is now somebody's admin: the person counts (their _csrf cookie comes with /api/state).
  if (personFirst && await users.getSession(req.cookies?.tachtach_session).catch(() => null)) return gate(req, res, next);
  const tv = await Promise.resolve(req).then(pairing.find).catch(() => null); // a pairing that fails is no pairing
  if (tv) { req.tv = tv; return next(); }
  return gate(req, res, next);
};
/** The live line of a page on a TV asks as a TV (`?tv=1`). Without it a computer that was once connected as a screen would count as one while somebody works in its admin. */
export const orTvLine = (gate) => async (req, res, next) => {
  if (req.query.tv !== '1') return gate(req, res, next);
  let tv; try { tv = await pairing.find(req); } catch { return res.status(503).end(); } // the list can not be read right now: that is not "disconnected"
  if (tv) { req.tv = tv; return next(); }
  if (!req.cookies?.[TV_COOKIE]) return gate(req, res, next);
  // Disconnected means off the screen, also for a browser that once opened the live link and still has that cookie.
  if (await users.getSession(req.cookies?.tachtach_session).catch(() => null)) return gate(req, res, next);
  res.status(404).end();
};

/** A browser forgets a cookie after 400 days at most; each opening of the screen starts them again. */
export const givePass = (res, pass) => res.cookie(TV_COOKIE, pass, { httpOnly: true, sameSite: 'lax', maxAge: 400 * 24 * 3600 * 1000 });
/**
 * GET /screen in the cloud version: a TV with a good pass; anybody else as before. A TV whose pass is no good any more (disconnected, or
 * another TV took its place) goes back to the welcome page. A list that can not be read is no reason to throw a pass away: 500, and it tries again.
 */
export const screenDoor = (gate) => async (req, res, next) => {
  const pass = req.cookies?.[TV_COOKIE];
  // A TV that lost its pass (its browser was cleaned) must not stand before an empty page: the welcome page is open to everybody anyway.
  if (!pass) {
    const person = await users.getSession(req.cookies?.tachtach_session).catch(() => null);
    return person || req.method !== 'GET' || req.path !== '/' || Object.keys(req.query).length ? gate(req, res, next) : res.set('Cache-Control', 'no-store').redirect(302, '/tv');
  }
  try {
    if (await pairing.find(req)) { givePass(res, pass); res.set('Cache-Control', 'no-store'); return next(); }
    if (await users.getSession(req.cookies?.tachtach_session)) return next();
  } catch (e) { return next(e); }
  res.clearCookie(TV_COOKIE);
  // The pictures the browser kept by itself. The TV's own copy goes when its worker sees this answer, and again on the welcome page (cloud/native/tv-sw/).
  res.set('Clear-Site-Data', '"cache"').set('Cache-Control', 'no-store').redirect(302, '/tv');
};
/** POST /tv/join { ticket, proof }: the TV that was just chosen hands in its one-time ticket and gets its own pass (routes/screens.js). Open to a stranger: the ticket is the key. */
export async function joinAsTv(req, res) {
  res.set('Cache-Control', 'no-store');
  try {
    const pass = await screensStore.join(req.body?.ticket, req.body?.proof);
    if (!pass) return res.status(404).json({ error: 'Not found' });
    givePass(res, pass); res.clearCookie('tt_live'); // it is a TV now, not a visitor
    res.json({ success: true });
  } catch (e) { console.error('[screens] join:', e.message); res.status(500).json({ error: 'That did not work. Please try again.' }); }
}
/** Several TVs show the same; one of them, the first in the list that is on, tells the admin where the rotation is. Otherwise "on now" would jump between them. */
export async function speaks(key) {
  const online = getOnlineScreens().map(idOfKey); const id = idOfKey(key);
  const first = (await screensStore.list()).find((s) => online.includes(s.id));
  return !first || first.id === id;
}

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
