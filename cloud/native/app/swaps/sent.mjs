/** Pictures that a page or an AI app sent: read a few at a time (the whole Worker has 128 MB for all schools), judged by their bytes, and kept without what a phone wrote into them. */
import multer from 'multer';
import { clientError } from '../../../../src/server/safeError.js';
import { createGate, BusyError } from '../../../../src/server/imageLimits.js';
import { readPicture, fileKind, notForTv } from '../../../../src/shared/pictureFile.js';

const gate = createGate({ concurrency: 2, maxQueue: 8, waitMs: 45_000 });
const say = (e) => (e instanceof BusyError ? [503, 'Many pictures are being added right now. Try again in a minute.']
  : e.code === 'LIMIT_FILE_SIZE' ? [413, 'That file is too big.']
    : e.clientSafe ? [e.status || 400, e.message]
      : e.name === 'MulterError' || /^(Multipart|Malformed|Unexpected end)/.test(e.message) ? [400, 'Upload rejected.'] : null);

/** A route that reads files into memory: `fields` = [{ name, maxCount }], `bytes` = the most for one of them. */
export function taking(fields, { bytes, files = fields.reduce((n, f) => n + f.maxCount, 0) }, fn) {
  const form = multer({ storage: multer.memoryStorage(), limits: { fileSize: bytes, files, fields: 3, fieldSize: 100, parts: files + 3 } }).fields(fields);
  return async (req, res) => {
    try {
      await gate.run(async () => {
        await new Promise((ok, no) => { form(req, res, (e) => (e ? no(e) : ok())); });
        await fn(req, res, (name) => (req.files?.[name] ?? []).map((f) => f.buffer));
      });
    } catch (e) {
      const known = say(e); if (!known) console.error('[upload]', e.message);
      if (!res.headersSent) res.status(known?.[0] ?? 500).json({ error: known?.[1] ?? 'The file could not be saved. Please try again.' });
    }
  };
}

const NAME = { jpeg: 'JPEG', png: 'PNG', webp: 'WebP' };
/** The picture (pictureFile.js) when it is one of `types`, still, and at most `side` pixels wide and high; otherwise what the person reads. */
export function checked(buf, { types = ['jpeg', 'png', 'webp'], side, hint = '' }) {
  if (!buf?.length) throw clientError('No picture was sent.');
  const kind = fileKind(buf);
  if (!types.includes(kind)) throw clientError(notForTv(buf) ?? `Use a ${types.map((t) => NAME[t]).join(', ').replace(/, ([^,]+)$/, ' or $1')} picture.`);
  const p = readPicture(buf);
  if (!p) throw clientError('That picture could not be read. Try another one.');
  if (p.animated) throw clientError('Moving pictures of this kind are not possible. Use a GIF.');
  if (p.width > side || p.height > side) throw clientError(`That picture is too large (${p.width}x${p.height}; the most is ${side}x${side}).${hint}`);
  return p;
}
