import path from 'path';
import { fileURLToPath } from 'url';
import { mkdir, readdir, unlink, writeFile, readFile } from 'fs/promises';
import { existsSync } from 'fs';
import sharp from 'sharp';
import { safeFetch } from './safeFetch.js';
import { isGooglePhotoHost } from './urlRules.js';
import { v4 as uuidv4 } from 'uuid';
import { fetchGooglePhotosAlbum, extractAlbumId } from '../fetchers/google-photos.js';
import { broadcast } from './sse.js';
import { dataPath } from './dataDir.js';
import { forgetDocument } from './cloudStore.js';
import { writeFileAtomic, readJSON } from './storage.js';
import { safeSharp, readHeader, mediaGate } from './imageLimits.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');
const GP_DIR = dataPath('google-photos');

// Default cap on photos kept per album. Was a hard 200, which silently cut
// bigger albums. Each album can now set its own `maxPhotos` (0 = no cap);
// albums saved before that existed get this default. ~1000 resized photos is
// a few hundred MB on the Pi's SD card.
const DEFAULT_MAX_PHOTOS = 1000;

function resolveMaxPhotos(albumConfig) {
  const n = Number(albumConfig?.maxPhotos);
  if (Number.isFinite(n) && n === 0) return Infinity;
  if (Number.isFinite(n) && n > 0) return Math.floor(n);
  return DEFAULT_MAX_PHOTOS;
}

// The Pi also runs the kiosk's Chromium (4K, GPU): keep image resizing from
// competing for RAM. One libvips thread, no decoded-image cache.
sharp.cache(false);
sharp.concurrency(1);

// Track running sync jobs to prevent overlap
const activeSyncs = new Map();

// Interval timers for periodic sync
const syncTimers = new Map();

/**
 * Ensure the google-photos data directory exists.
 */
async function ensureGPDir(albumId) {
  const dir = path.join(GP_DIR, albumId);
  await mkdir(dir, { recursive: true });
  return dir;
}

/**
 * Read the manifest for an album.
 * @param {string} albumId
 * @returns {Promise<object|null>}
 */
export async function readManifest(albumId) {
  const manifestPath = path.join(GP_DIR, `${albumId}.json`);
  try {
    const raw = await readFile(manifestPath, 'utf-8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * Write the manifest for an album.
 */
export async function writeManifest(albumId, data) {
  await mkdir(GP_DIR, { recursive: true });
  const manifestPath = path.join(GP_DIR, `${albumId}.json`);
  await writeFileAtomic(manifestPath, JSON.stringify(data, null, 2));
}

/**
 * Download a single photo, resize it, and create a blur placeholder.
 * @returns {{ filename, blurFilename, width, height, dominantColor, sourceUrl }}
 */
async function downloadAndProcessPhoto(url, albumDir) {
  // The URL came out of a scraped page: only Google's image hosts, public addresses, capped size.
  const res = await safeFetch(url, { timeoutMs: 30000, maxBytes: 50 * 1024 * 1024, httpsOnly: true, allowHost: isGooglePhotoHost });
  if (!res.ok) throw new Error(`Failed to download photo: ${res.status}`);

  const buffer = res.body;
  const id = uuidv4();

  // Header first (a photo over the pixel budget is skipped before any decoding), then ONE bounded decode (red-team F6).
  const metadata = await readHeader(buffer);
  const filename = `${id}.jpg`;
  const fitted = await mediaGate.run(() => sharp(buffer, safeSharp({ limitInputPixels: metadata.maxPixels }))
    .resize(1920, 1080, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 85 })
    .toBuffer());
  const { dominant } = await sharp(fitted).stats();
  const dominantColor = `rgb(${dominant.r},${dominant.g},${dominant.b})`;
  await writeFile(path.join(albumDir, filename), fitted);

  // Blur placeholder
  const blurFilename = `${id}-blur.jpg`;
  await sharp(fitted)
    .resize(64, 36, { fit: 'cover' })
    .blur(8)
    .jpeg({ quality: 60 })
    .toFile(path.join(albumDir, blurFilename));

  return {
    id,
    filename,
    blurFilename,
    width: metadata.width,
    height: metadata.height,
    dominantColor,
    sourceUrl: url,
  };
}

/**
 * Sync an album — fetch photo list, download new photos, remove deleted ones.
 * @param {object} albumConfig — { id, url, ... }
 * @returns {Promise<object>} updated manifest
 */
export async function syncAlbum(albumConfig) {
  const { id: configId, url: albumUrl } = albumConfig;
  const albumId = extractAlbumId(albumUrl);
  const maxPhotos = resolveMaxPhotos(albumConfig);

  // Prevent concurrent syncs for same album
  if (activeSyncs.get(albumId)) {
    console.log(`[google-photos] Sync already running for ${albumId}, skipping`);
    const manifest = await readManifest(albumId);
    return manifest;
  }

  activeSyncs.set(albumId, true);

  let syncProgress = null;
  try {
    console.log(`[google-photos] Starting sync for album ${albumId}`);
    const albumDir = await ensureGPDir(albumId);
    const existingManifest = await readManifest(albumId) || {
      albumId,
      configId,
      albumUrl,
      photos: [],
      lastSync: null,
      status: 'idle',
    };

    // Update status to syncing
    existingManifest.status = 'syncing';
    existingManifest.lastSyncAttempt = new Date().toISOString();
    await writeManifest(albumId, existingManifest);

    // Fetch current photo URLs from album
    let remoteUrls;
    try {
      let lastWrite = 0;
      const progress = async (patch) => {
        if (Date.now() - lastWrite < 3000) return; // keep manifest writes cheap
        lastWrite = Date.now();
        existingManifest.progress = patch;
        await writeManifest(albumId, existingManifest).catch(() => {});
      };
      syncProgress = progress;
      remoteUrls = await fetchGooglePhotosAlbum(albumUrl, {
        maxPhotos,
        onProgress: (n) => { progress({ phase: 'listing', found: n }); },
      });
    } catch (err) {
      existingManifest.status = 'error';
      existingManifest.progress = null;
      existingManifest.error = err.message;
      await writeManifest(albumId, existingManifest);
      throw err;
    }

    console.log(`[google-photos] Album ${albumId}: ${remoteUrls.length} photo(s) found on the shared page`);
    if (remoteUrls.length > maxPhotos) {
      console.log(`[google-photos] Keeping the first ${maxPhotos} (album maxPhotos setting)`);
      remoteUrls = remoteUrls.slice(0, maxPhotos);
    }

    // Build a Set of existing source URLs for comparison
    const existingSourceUrls = new Set(existingManifest.photos.map(p => p.sourceUrl));
    const remoteUrlSet = new Set(remoteUrls);

    // Find new photos to download
    const newUrls = remoteUrls.filter(u => !existingSourceUrls.has(u));

    // Find photos to remove (no longer in album)
    const toRemove = existingManifest.photos.filter(p => !remoteUrlSet.has(p.sourceUrl));

    // Remove deleted photos
    for (const photo of toRemove) {
      try {
        await unlink(path.join(albumDir, photo.filename)).catch(() => {});
        await unlink(path.join(albumDir, photo.blurFilename)).catch(() => {});
      } catch { /* ignore cleanup errors */ }
    }

    // Download new photos (with concurrency limit)
    const newPhotos = [];
    const CONCURRENT = 2;
    for (let i = 0; i < newUrls.length; i += CONCURRENT) {
      const batch = newUrls.slice(i, i + CONCURRENT);
      const results = await Promise.allSettled(
        batch.map(url => downloadAndProcessPhoto(url, albumDir))
      );
      for (const result of results) {
        if (result.status === 'fulfilled') {
          newPhotos.push(result.value);
          // 'syncing' manifest carries a running count (throttled write)
          syncProgress?.({ phase: 'downloading', done: newPhotos.length, total: newUrls.length });
        } else {
          console.warn(`[google-photos] Failed to download photo: ${result.reason.message}`);
        }
      }
    }

    // Build updated photo list (keep existing that are still in album + add new)
    const keptPhotos = existingManifest.photos.filter(p => remoteUrlSet.has(p.sourceUrl));
    const allPhotos = [...keptPhotos, ...newPhotos].slice(0, maxPhotos);

    const manifest = {
      albumId,
      configId,
      albumUrl,
      photos: allPhotos,
      photoCount: allPhotos.length,
      lastSync: new Date().toISOString(),
      progress: null,
      status: 'ready',
      error: null,
    };

    await writeManifest(albumId, manifest);
    console.log(`[google-photos] Sync complete for ${albumId}: ${allPhotos.length} photos (${newPhotos.length} new, ${toRemove.length} removed)`);

    // Broadcast update to kiosk
    broadcast('google-photos-update', { albumId, configId, photoCount: allPhotos.length });

    return manifest;
  } finally {
    activeSyncs.delete(albumId);
  }
}

/**
 * Delete all cached photos and manifest for an album.
 */
export async function deleteAlbumCache(albumUrl) {
  const albumId = extractAlbumId(albumUrl);

  // Stop any scheduled sync
  stopSyncTimer(albumId);

  // Delete photo files
  const albumDir = path.join(GP_DIR, albumId);
  if (existsSync(albumDir)) {
    try {
      const files = await readdir(albumDir);
      for (const file of files) {
        await unlink(path.join(albumDir, file)).catch(() => {});
      }
      // Remove the directory
      const { rmdir } = await import('fs/promises');
      await rmdir(albumDir).catch(() => {});
    } catch { /* ignore */ }
  }

  // Delete manifest
  const manifestPath = path.join(GP_DIR, `${albumId}.json`);
  await unlink(manifestPath).catch(() => {});
  await forgetDocument(`google-photos/${albumId}.json`);
}

/**
 * Get the status of an album sync.
 */
export async function getAlbumStatus(albumUrl) {
  const albumId = extractAlbumId(albumUrl);
  const manifest = await readManifest(albumId);
  if (!manifest) {
    return { status: 'not_synced', photoCount: 0, albumId };
  }
  return {
    status: manifest.status,
    photoCount: manifest.photoCount || 0,
    lastSync: manifest.lastSync,
    error: manifest.error,
    progress: manifest.progress || null,
    albumId,
  };
}

/**
 * Get photo list for rendering on the kiosk.
 * Returns photo objects with local file paths suitable for serving.
 */
export async function getAlbumPhotos(albumUrl) {
  const albumId = extractAlbumId(albumUrl);
  const manifest = await readManifest(albumId);
  if (!manifest || !manifest.photos) return [];

  return manifest.photos.map(p => ({
    id: p.id,
    url: `/google-photos/${albumId}/${p.filename}`,
    blurUrl: `/google-photos/${albumId}/${p.blurFilename}`,
    width: p.width,
    height: p.height,
    dominantColor: p.dominantColor,
  }));
}

/** A request path with a '.'/'..' segment, a backslash or a NUL: never allowed for a live viewer (red-team F1). */
export function isUnsafeAlbumPath(decodedPath) {
  const p = String(decodedPath ?? '');
  return /(^|[\\/])\.\.?([\\/]|$)/.test(p) || p.includes('\0') || p.includes('\\');
}

/**
 * Album folders a live-view WATCHER may see: only albums that are switched on AND used by a switched-on
 * Google Photos slide (what the TV can actually show). A disabled or unused album stays private (red-team 2026-10-26).
 * @returns {Promise<Set<string>>} cache folder names (extractAlbumId of each album url)
 */
export async function viewerAlbumDirs() {
  const [albums, slides] = await Promise.all([readJSON('google-albums.json'), readJSON('slides.json')]);
  const used = new Set((Array.isArray(slides) ? slides : [])
    .filter((s) => s && s.type === 'GOOGLE_PHOTOS_SLIDE' && s.enabled !== false && s.googleAlbumId).map((s) => s.googleAlbumId));
  const out = new Set();
  for (const a of Array.isArray(albums) ? albums : []) {
    if (a && a.url && a.enabled !== false && used.has(a.id)) out.add(extractAlbumId(a.url));
  }
  return out;
}

let dirsCache = null; // { at, promise }
/** How long the per-image gate may reuse the allowed-album answer. A switched-off album is refused to watchers within this long. */
export const VIEWER_DIRS_TTL_MS = 3000;

/**
 * viewerAlbumDirs() for the per-image gate: a gallery page asks for a dozen photos in a row, and each answer re-read
 * two JSON files. The answer is kept for a few seconds (and concurrent requests share one read); a failed read is
 * never kept, so errors cannot widen or freeze access. forgetViewerAlbumDirs() drops it (tests, or after a save).
 */
export function viewerAlbumDirsCached(now = Date.now()) {
  if (dirsCache && now - dirsCache.at < VIEWER_DIRS_TTL_MS && now >= dirsCache.at) return dirsCache.promise;
  const promise = viewerAlbumDirs();
  const entry = { at: now, promise };
  dirsCache = entry;
  promise.catch(() => { if (dirsCache === entry) dirsCache = null; });
  return promise;
}
export function forgetViewerAlbumDirs() { dirsCache = null; }

// ── Periodic sync timers ──────────────────────────────────────────────────

/**
 * Start a periodic sync timer for an album.
 * @param {object} albumConfig — { id, url, refreshInterval }
 */
export function startSyncTimer(albumConfig) {
  const albumId = extractAlbumId(albumConfig.url);
  stopSyncTimer(albumId);

  // refreshInterval in minutes, default 30
  const intervalMs = (albumConfig.refreshInterval || 30) * 60 * 1000;

  const timer = setInterval(async () => {
    try {
      await syncAlbum(albumConfig);
    } catch (err) {
      console.error(`[google-photos] Periodic sync error for ${albumId}:`, err.message);
    }
  }, intervalMs);

  syncTimers.set(albumId, timer);
  console.log(`[google-photos] Sync timer started for ${albumId} — every ${albumConfig.refreshInterval || 30} min`);
}

/**
 * Stop a periodic sync timer.
 */
export function stopSyncTimer(albumId) {
  const timer = syncTimers.get(albumId);
  if (timer) {
    clearInterval(timer);
    syncTimers.delete(albumId);
  }
}

/**
 * Initialize sync timers for all configured albums.
 * Called on server startup.
 */
export async function initGooglePhotosSync(albums) {
  if (!albums || !Array.isArray(albums)) return;

  for (const album of albums) {
    if (album.url && album.enabled !== false) {
      startSyncTimer(album);
    }
  }
}
