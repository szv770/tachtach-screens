/**
 * Moving this school to the cloud (src/server/move.js). Everything under /system is for admins only (system.update can not be granted),
 * and each button asks for the password and the 2-step code again. /move-note is the one line every signed-in person may read.
 */
import { Router } from 'express';
import realUsers from '../users.js';
import realActivity from '../activity.js';
import realMover from '../move.js';
import { cloudNative } from '../cloudNative.js';
import { adminHere, freshLogin } from '../freshLogin.js';
import { parseMoveLink } from '../../shared/moveSchool.js';

export function createMoveRouter({ users = realUsers, activity = realActivity, mover = realMover } = {}) {
  const router = Router();
  const run = (fn) => async (req, res) => {
    try { res.set('Cache-Control', 'no-store'); await fn(req, res); } catch (e) {
      if (e.forPeople) return res.status(400).json({ error: e.message });
      console.error('[move]', e.message); return res.status(500).json({ error: 'That did not work. Please try again.' });
    }
  };
  /** The admin, typed in again; answers by itself when it is not. */
  const really = async (req, res) => {
    if (cloudNative()) { res.status(404).json({ error: 'Not found' }); return false; }
    const { me, no } = await adminHere(req, users);
    const refused = no ?? await freshLogin(req, me, users);
    if (refused) res.status(refused.status).json(refused.body);
    return !refused;
  };
  const note = (req, action) => activity.record({ user: req.user, area: 'system', action, detail: 'From the admin Health page' }).catch(() => {});

  router.get('/move-note', run(async (_req, res) => { res.json(await mover.note()); }));
  router.use('/system/move', (req, res, next) => (req.user?.role === 'admin' ? next() : res.status(403).json({ error: 'Your role can’t do that. Ask an admin.' })));
  router.get('/system/move', run(async (_req, res) => { res.json(await mover.status()); }));

  for (const doing of ['copy', 'finish']) {
    router.post(`/system/move/${doing}`, run(async (req, res) => {
      const { link } = req.body || {};
      if (link !== undefined && typeof link !== 'string') return res.status(400).json({ error: 'Paste the move link first.' });
      if (link) { const t = parseMoveLink(link); if (t.error) return res.status(400).json({ error: t.error }); } // before a password try is spent
      if (!(await really(req, res))) return undefined;
      if (await mover.movedTo()) return res.status(409).json({ error: 'This school has moved already.' });
      if (doing === 'copy') mover.copy(link, req.user.name); else mover.finish(link, req.user.name);
      const { host } = await mover.status();
      note(req, doing === 'copy' ? `Started copying the school to ${host}` : `Asked to finish the move to ${host}`);
      return res.status(202).json(await mover.status());
    }));
  }
  router.post('/system/move/undo', run(async (req, res) => {
    if (!(await really(req, res))) return;
    if (!(await mover.movedTo()) && !(await mover.finishing())) { res.status(409).json({ error: 'This school has not moved.' }); return; }
    await mover.undo();
    note(req, 'Made this computer the school again after the move to the cloud');
    res.json(await mover.status());
  }));
  return router;
}
export default createMoveRouter();
