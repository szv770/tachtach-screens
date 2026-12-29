/**
 * Backups of a cloud school, for its admins: when the last nightly copy was made, and all documents as one file locked with a password
 * they choose (src/server/backupFile.js). The file holds everything, also names and the hashes of passwords, so the button asks for
 * the admin's own password and 2-step code again. On a Pi there is none of this: 404.
 */
import { Router } from 'express';
import realActivity from '../activity.js';
import { readJSON } from '../storage.js';
import { cloudNative } from '../cloudNative.js';
import { nightlyBackup } from '../cloudSchool.js';
import { adminHere, freshLogin } from '../freshLogin.js';
import { sealBackup } from '../backupFile.js';
import { MOVE_DOCS, signedOut } from '../../shared/moveSchool.js';

const router = Router();
router.use('/system/backup', (req, res, next) => { res.set('Cache-Control', 'no-store'); return req.user?.role === 'admin' ? next() : res.status(403).json({ error: 'Your role can’t do that. Ask an admin.' }); });
router.get('/system/backup', (_req, res) => { res.json({ available: cloudNative(), last: nightlyBackup() }); });

let busy = false; // locking a file takes 32 MB for a moment: one at a time
router.post('/system/backup/download', async (req, res) => {
  if (!cloudNative()) return res.status(404).json({ error: 'Not found' });
  const { filePassword } = req.body || {};
  if (typeof filePassword !== 'string' || filePassword.length < 12 || filePassword.length > 200) return res.status(400).json({ error: 'Choose a password for the file with at least 12 characters.' });
  if (busy) return res.status(429).json({ error: 'A backup is being made right now. Please try again in a moment.' });
  busy = true;
  try {
    const { me, no } = await adminHere(req);
    const refused = no ?? await freshLogin(req, me);
    if (refused) return res.status(refused.status).json(refused.body);
    const docs = {};
    for (const name of Object.keys(MOVE_DOCS)) { const doc = await readJSON(name); if (doc !== null) docs[name] = name === 'users.json' ? signedOut(doc) : doc; }
    const file = await sealBackup({ school: docs['settings.json']?.siteName ?? '', docs, password: filePassword });
    realActivity.record({ user: req.user, area: 'system', action: 'Downloaded a backup of the whole school', detail: 'From the admin Health page' }).catch(() => {});
    return res.set({ 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="school-backup-${new Date().toISOString().slice(0, 10)}.ttbackup"` }).send(file);
  } catch (e) {
    console.error('[backup] download:', e.message);
    return res.status(500).json({ error: 'The backup could not be made. Please try again.' });
  } finally { busy = false; }
});
export default router;
