/**
 * Admin > Screens: which TVs show this school, connect one, rename, disconnect. Capability screens.manage (permissions.js).
 * On a Pi there is one screen, the one plugged into it: the list says so, and nothing can be connected.
 *
 * Connecting: the TV shows a code and two words. The person types or scans the code (look), taps the words that stand on the TV (connect).
 * Tapping is the check that they are looking at that TV: a code that somebody sent them can not say which words are right.
 */
import { Router } from 'express';
import { lobby } from '../lobby.js';
import { screensStore, MAX_SCREENS } from '../screensStore.js';
import { screenStatus, cloudScreens } from '../health.js';
import { cleanCode } from '../../shared/screenCode.js';
import { can, effectiveCaps } from '../../shared/permissions.js';
import { publicErrorMessage } from '../safeError.js';

const GONE = 'No TV is showing this code. Look at the TV: the code changes every few minutes.';
const router = Router();
const wrap = (fn) => async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try { await fn(req, res); } catch (e) {
    if (!e.clientSafe) console.error('[screens]', e.message);
    res.status(e.clientSafe ? e.status : 500).json({ error: e.clientSafe ? e.message : publicErrorMessage(500) });
  }
};
const cloudOnly = (_req, res, next) => (lobby ? next() : res.status(501).json({ error: 'Connecting more screens needs the cloud version.', code: 'cloud_only' }));

router.get('/screens', wrap(async (req, res) => {
  if (!lobby) { const s = screenStatus(); return res.json({ canConnect: false, screens: [{ id: 'box', name: null, connected: true, online: s.online, lastSeenAt: s.lastSeenAt, joinedAt: null }] }); }
  const now = Object.fromEntries((await cloudScreens()).screens.map((s) => [s.id, s]));
  const screens = (await screensStore.list()).map((s) => ({ ...s, online: false, lastSeenAt: null, ...now[s.id] }));
  res.json({ canConnect: true, canReload: can(req.user?.caps || effectiveCaps(req.user), 'screen.control'), most: MAX_SCREENS, screens });
}));

router.post('/screens/look', cloudOnly, wrap(async (req, res) => {
  const code = cleanCode(req.body?.code);
  if (!code) return res.status(400).json({ error: 'The code on the TV has 8 letters and numbers.' });
  const found = await lobby.look(code);
  return found ? res.json({ words: found.words }) : res.status(404).json({ error: GONE });
}));

router.post('/screens/connect', cloudOnly, wrap(async (req, res) => {
  const { words, name, id } = req.body ?? {}; const code = cleanCode(req.body?.code);
  if (!code || typeof words !== 'string' || (id !== undefined && typeof id !== 'string')) return res.status(400).json({ error: 'Something is missing. Start again with the code on the TV.' });
  const place = await screensStore.prepare({ name, id: id ?? null, by: req.user?.name ?? null });
  let answer = 'gone';
  try { answer = await lobby.claim(code, { words, host: String(req.headers.host), ticket: place.ticket }); } finally { if (answer !== 'ok') await screensStore.giveUp(place.id); }
  if (answer === 'words') return res.status(409).json({ error: 'Those are not the words on that TV, so nothing was connected. The TV has a new code now.', code: 'words' });
  if (answer !== 'ok') return res.status(404).json({ error: GONE });
  res.status(201).json({ id: place.id });
}));

router.patch('/screens/:id', cloudOnly, wrap(async (req, res) => { await screensStore.rename(req.params.id, req.body?.name); res.json({ success: true }); }));
router.delete('/screens/:id', cloudOnly, wrap(async (req, res) => { await screensStore.remove(req.params.id); res.json({ success: true }); }));

export default router;
