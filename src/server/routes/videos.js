/**
 * /api/videos (Screen > Videos): our own videos for the Video layout. After requireAuth + CSRF. Adding and changing: media.upload,
 * deleting: media.delete (src/shared/permissions.js). An AI key never gets here.
 */
import { Router } from 'express';
import { videoStore as store } from '../videoStore.js';
import * as files from '../videoFiles.js';
import { publicErrorMessage } from '../safeError.js';

const router = Router();
const run = (fn) => async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try { await fn(req, res); } catch (e) {
    if (!e.clientSafe) console.error('[videos]', e.message);
    if (!res.headersSent) res.status(e.clientSafe ? e.status : 500).json({ error: e.clientSafe ? e.message : publicErrorMessage(500) });
  }
};
const whole = async () => { const l = await store.list(); return { ...l, canAdd: files.ready() }; };

router.get('/videos', run(async (_req, res) => { res.json(await whole()); }));
router.put('/videos/order', run(async (req, res) => { await store.order(req.body?.ids); res.json(await whole()); }));
router.post('/videos/uploads', run(async (req, res) => { res.status(201).json(await store.begin(req.body ?? {})); }));
router.put('/videos/uploads/:id/parts/:n', run(async (req, res) => { files.putPart(req, res, await store.part(req.params.id, /^\d{1,4}$/.test(req.params.n) ? Number(req.params.n) : 0)); }));
router.post('/videos/uploads/:id/finish', run(async (req, res) => { res.status(201).json(await store.finish(req.params.id, req.body?.tags)); }));
router.delete('/videos/uploads/:id', run(async (req, res) => { await store.cancel(req.params.id); res.json({ success: true }); }));
router.get('/videos/:id/file', run(async (req, res) => { const v = await store.get(req.params.id); if (!v) return res.status(404).json({ error: 'Not found' }); return files.send(req, res, v); }));
router.patch('/videos/:id', run(async (req, res) => { await store.edit(req.params.id, req.body ?? {}); res.json(await whole()); }));
router.delete('/videos/:id', run(async (req, res) => { await store.remove(req.params.id); res.json(await whole()); }));
export default router;
