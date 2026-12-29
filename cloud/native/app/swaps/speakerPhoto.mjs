/** Instead of src/server/speakerPhoto.js: the admin page sends both sizes ready made (src/admin/uploads.js), this checks them. */
import crypto from 'node:crypto';
import multer from 'multer';
import * as files from '../../../../src/server/fileStore.js';
import { photoFile } from '../../../../src/shared/shiurim.js';
import { LIMITS } from '../../../../src/shared/pictureFile.js';
import { clientError } from '../../../../src/server/safeError.js';
import { checked } from './sent.mjs';

export const MAX_BYTES = 1024 * 1024; // of the prepared picture; the page takes bigger ones
export const photoForm = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES, files: 2, fields: 4, fieldSize: 100 } }).fields([{ name: 'photo', maxCount: 1 }, { name: 'thumb', maxCount: 1 }]);
export async function storeSent(req) {
  const [photo, thumb] = ['photo', 'thumb'].map((n) => req.files?.[n]?.[0]?.buffer);
  if (!photo) return null;
  if (!thumb) throw clientError('Open this page again, then add the photo once more.'); // sent by something that is not our page
  const id = crypto.randomUUID();
  const [full, small] = [checked(photo, { types: ['jpeg'], side: LIMITS.photo }), checked(thumb, { types: ['jpeg'], side: LIMITS.thumb })];
  await files.putAll('uploads', [{ name: photoFile(id), bytes: full.clean, width: full.width, height: full.height }, { name: photoFile(id, true), bytes: small.clean }]);
  return { id };
}
export const photoExists = (id) => files.has('uploads', photoFile(id));
export async function removePhoto(id) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(String(id))) return;
  await files.remove('uploads', [photoFile(id), photoFile(id, true)]).catch(() => {});
}
