/**
 * /api/video-link: the Video layout's stream address (docs/specs/07-SCENES.md). After requireAuth + CSRF; needs
 * settings.change (src/shared/permissions.js). The address is write-only here: every answer is only { set, kind, host }.
 */
import { Router } from 'express';
import { fetchHeaders } from './embed-probe.js';
import { evaluateFramePolicy } from '../../shared/embedCheck.js';
import { kioskOrigin } from '../localTls.js';
import { videoLinkStore as store } from '../videoLinkStore.js';

const router = Router();
const run = (fn) => async (req, res) => {
  try { await fn(req, res); } catch { res.status(500).json({ error: 'The video link could not be saved.' }); }
};
router.get('/video-link', run(async (_req, res) => { res.json(await store.status()); }));
router.put('/video-link', run(async (req, res) => {
  const r = await store.save(typeof req.body?.url === 'string' ? req.body.url : '');
  if (!r.ok) return res.status(400).json({ error: r.error });
  return res.json(await store.status());
}));
router.delete('/video-link', run(async (_req, res) => { await store.clear(); res.json(await store.status()); }));
router.post('/video-link/reload', run(async (_req, res) => { store.reload(); res.json({ success: true }); }));
// 'Sign in on the TV': whatever is typed there goes from the TV's browser straight to that site; this server never sees it
router.post('/video-link/setup', run(async (req, res) => {
  const on = req.body?.on === true;
  if (on && !(await store.link())) return res.status(400).json({ error: 'Save the video link first.' });
  store.setup(on);
  return res.json({ success: true });
}));
// Does the site allow being shown inside our page? (headers only, vetted addresses; the answer never holds the address)
router.post('/video-link/check', run(async (_req, res) => {
  const l = await store.link();
  if (!l) return res.status(400).json({ error: 'Save the video link first.' });
  if (l.kind !== 'page') return res.json({ framable: true });
  try {
    const { status, headers } = await fetchHeaders(l.url);
    return res.json({ framable: status >= 400 ? null : evaluateFramePolicy(headers, kioskOrigin()).framable });
  } catch { return res.json({ framable: null }); }
}));
export default router;
