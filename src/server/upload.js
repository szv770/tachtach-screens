import { clientError } from './safeError.js';
import multer from 'multer';
import sharp from 'sharp';
import { v4 as uuidv4 } from 'uuid';
import path from 'path';
import { dataPath } from './dataDir.js';
import { fileURLToPath } from 'url';
import { mkdir } from 'fs/promises';
import * as files from './fileStore.js';
import { extraPagesIn } from '../shared/pdfPages.js';
import { safeSharp, readHeader, mediaGate } from './imageLimits.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const UPLOAD_DIR = dataPath('uploads');

await mkdir(UPLOAD_DIR, { recursive: true });

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const GIF_TYPE = 'image/gif';
const VIDEO_TYPES = ['video/mp4', 'video/webm'];
const PDF_TYPE = 'application/pdf';
const ALL_ALLOWED = [...IMAGE_TYPES, GIF_TYPE, ...VIDEO_TYPES, PDF_TYPE];

const storage = multer.memoryStorage();
export const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 }, // 50 MB for videos
  fileFilter: (_req, file, cb) => {
    if (ALL_ALLOWED.includes(file.mimetype)) cb(null, true);
    else cb(clientError('Allowed: JPEG, PNG, WebP, GIF, MP4, WebM, PDF'));
  },
});

/**
 * Determine the media category from a mimetype.
 */
export function getMediaType(mimetype) {
  if (IMAGE_TYPES.includes(mimetype)) return 'image';
  if (mimetype === GIF_TYPE) return 'gif';
  if (VIDEO_TYPES.includes(mimetype)) return 'video';
  if (mimetype === PDF_TYPE) return 'pdf';
  return 'unknown';
}

/**
 * Process an uploaded image — resize, create blur placeholder.
 */
export function processImage(buffer, mimetype, box = { width: 1920, height: 1080 }) {
  return mediaGate.run(() => convertImage(buffer, mimetype, box));
}

async function convertImage(buffer, mimetype, box) {
  const id = uuidv4();
  const ext = mimetype === 'image/png' ? 'png' : mimetype === 'image/webp' ? 'webp' : 'jpg';
  // Size from the header first (no pixels decoded): a picture over the 40 MP budget is refused before any work (red-team F6).
  const metadata = await readHeader(buffer);
  const filename = `${id}.${ext}`;
  // ONE full decode: the screen-size copy. The colour and the blur placeholder come from that small copy, not from the original again.
  const fitted = await sharp(buffer, safeSharp({ limitInputPixels: metadata.maxPixels }))
    .resize(box.width, box.height, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 85 })
    .toBuffer();
  const { dominant } = await sharp(fitted).stats();
  const dominantColor = `rgb(${dominant.r},${dominant.g},${dominant.b})`;
  await files.put('uploads', filename, fitted);

  const blurFilename = `${id}-blur.jpg`;
  await files.put('uploads', blurFilename, await sharp(fitted)
    .resize(64, 36, { fit: 'cover' })
    .blur(8)
    .jpeg({ quality: 60 })
    .toBuffer());

  return { id, filename, blurFilename, width: metadata.width, height: metadata.height, dominantColor, mediaType: 'image' };
}

/**
 * Process an uploaded GIF — store as-is (no sharp resize, it kills animation).
 * A GIF whose frame is over the 40 MP budget is refused (the browser would decode every frame of it on the Pi).
 */
export async function processGif(buffer) {
  const id = uuidv4();
  const filename = `${id}.gif`;
  const meta = await readHeader(buffer);
  await files.put('uploads', filename, buffer);

  // Create a static blur placeholder from the first frame
  const blurFilename = `${id}-blur.jpg`;
  try {
    await files.put('uploads', blurFilename, await mediaGate.run(() => sharp(buffer, safeSharp({ animated: false }))
      .resize(64, 36, { fit: 'cover' })
      .blur(8)
      .jpeg({ quality: 60 })
      .toBuffer()));
  } catch {
    // If sharp can't handle the GIF, skip blur
  }

  return { id, filename, blurFilename, width: meta.width, height: meta.height, mediaType: 'gif' };
}

/**
 * Process an uploaded video — store as-is (no server-side transcoding).
 */
export async function processVideo(buffer, mimetype) {
  const id = uuidv4();
  const ext = mimetype === 'video/webm' ? 'webm' : 'mp4';
  const filename = `${id}.${ext}`;
  await files.put('uploads', filename, buffer);

  return { id, filename, mediaType: 'video' };
}

/**
 * Delete all files associated with an upload id.
 * Validates that the ID is a proper UUID to prevent prefix-matching mass deletion.
 */
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function deleteMedia(id) {
  if (!id || !UUID_REGEX.test(id)) {
    throw new Error('Invalid media ID format');
  }
  await files.remove('uploads', (await files.names('uploads')).filter((f) => f.startsWith(id))).catch(() => {});
}

// Keep backward compat alias
export const deleteImage = deleteMedia;

// ── Library listing ─────────────────────────────────────────────────────────
// One row per upload: <uuid>.<ext> (the -blur.jpg placeholder is not listed, logo-* files are not media).
const MAIN_FILE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(jpg|jpeg|png|webp|gif|mp4|webm)$/i;
const sizeCache = new Map(); // filename -> { width, height } (pictures only; files never change once written)

export async function listMedia() {
  const all = await files.list('uploads').catch(() => []);
  const names = new Set(all.map((f) => f.name));
  const items = [];
  for (const { name: filename, bytes, at, width, height } of all) {
    const m = filename.match(MAIN_FILE);
    if (!m) continue;
    const [, id, extRaw] = m;
    const ext = extRaw.toLowerCase();
    const mediaType = ext === 'gif' ? 'gif' : (ext === 'mp4' || ext === 'webm') ? 'video' : 'image';
    let dims = width ? { width, height } : sizeCache.get(filename); // the cloud version keeps the size in its list
    if (!dims && mediaType !== 'video') {
      try {
        const meta = await sharp(path.join(UPLOAD_DIR, filename), { animated: false }).metadata();
        dims = { width: meta.width, height: meta.height };
        sizeCache.set(filename, dims);
      } catch { dims = null; }
    }
    // A PDF is page 1 as <id>.jpg plus <id>-p02.jpg ... : one library row, mediaType 'pdf'.
    const extra = mediaType === 'image' ? extraPagesIn(id, names) : [];
    items.push({
      id, filename, mediaType: extra.length ? 'pdf' : mediaType, pages: extra.length ? 1 + extra.length : undefined, bytes, uploadedAt: at,
      width: dims?.width, height: dims?.height,
      blurFilename: names.has(`${id}-blur.jpg`) ? `${id}-blur.jpg` : undefined,
    });
  }
  return items.sort((a, b) => b.uploadedAt - a.uploadedAt);
}
