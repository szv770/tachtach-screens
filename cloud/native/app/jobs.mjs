/**
 * The start-up job of src/server/app.js, cut into named pieces for the cloud:
 *   runLocalSetup   once per app version: moves old settings and adds new built-in slides and categories. No internet.
 *   everyWake       puts back what only lives in memory (a freeze, a running countdown). No internet, no timer left behind.
 *   refreshOutside  everything that is fetched from other sites. NOTHING calls it yet except tests: step 2's alarm will.
 * Not here (step 2 or later): daily recorders, cleanup, phone alerts, midnight reset, Google Photos.
 * Not needed in the cloud: vitals, clock-jump watcher, software-update monitor.
 */
import { readJSON } from '../../../src/server/storage.js';
import { ensureMigrated } from '../../../src/server/announcements-store.js';
import { migrateSettingsKeys } from '../../../src/server/settings-migrate.js';
import { ensureBuiltinSlides } from '../../../src/server/builtin-slides.js';
import { ensureDefaultCategories, ensureCategoryDefaultAlerts, ensureCategoryKinds } from '../../../src/server/scheduleStore.js';
import { freeze } from '../../../src/server/freeze.js';
import { initCountdowns } from '../../../src/server/countdown.js';
import { fetchAll } from '../../../src/fetchers/index.js';
import { refreshAllRSSFeeds } from '../../../src/server/rss-scheduler.js';
import { averagesStore } from '../../../src/server/averagesStore.js';
import { syncSheet } from '../../../src/server/routes/averages.js';

export async function runLocalSetup() {
  const moved = await ensureMigrated();
  if (moved?.error) throw new Error(moved.error);
  await migrateSettingsKeys();
  await ensureBuiltinSlides();
  await ensureDefaultCategories();
  await ensureCategoryDefaultAlerts();
  await ensureCategoryKinds();
}

export async function everyWake() {
  await freeze.init();
  await initCountdowns();
}

/** One part failing never stops the others. Returns which parts worked. */
export async function refreshOutside() {
  const parts = {
    screenData: async () => { const s = await readJSON('settings.json'); await fetchAll(s?.location ?? {}); },
    newsFeeds: () => refreshAllRSSFeeds(),
    averagesSheet: async () => { const { sheet } = await averagesStore.read(); if (sheet.url && sheet.auto) await syncSheet(); },
  };
  const done = {};
  for (const [name, run] of Object.entries(parts)) {
    try { await run(); done[name] = true; } catch (e) { done[name] = false; console.warn(`[outside] ${name}:`, e.message); }
  }
  return done;
}
