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

/** Moving the old messages must work or the school does not start (it would write new ones over them). The rest is as on the Pi: logged, and the others go on. Returns what failed. */
export async function runLocalSetup() {
  const moved = await ensureMigrated();
  if (moved?.error) throw new Error(moved.error);
  const failed = [];
  for (const step of [migrateSettingsKeys, ensureBuiltinSlides, ensureDefaultCategories, ensureCategoryDefaultAlerts, ensureCategoryKinds]) {
    try { await step(); } catch (e) { failed.push(step.name); console.error('[setup]', step.name, 'failed:', e.message); }
  }
  return failed;
}

export async function everyWake() {
  await freeze.init();
  await initCountdowns();
}

/** One part failing never stops the others. Returns which parts really brought something new: the fetchers themselves keep the old value and never throw. */
export async function refreshOutside() {
  const parts = {
    screenData: async () => { // done = today's zmanim are new; without them the times on the screen are yesterday's
      const s = await readJSON('settings.json'); const started = new Date().toISOString();
      const cache = await fetchAll(s?.location ?? {});
      return cache.zmanim?.fetchedAt >= started;
    },
    newsFeeds: async () => { const { succeeded, total } = await refreshAllRSSFeeds(); return succeeded === total; },
    averagesSheet: async () => { const { sheet } = await averagesStore.read(); if (sheet.url && sheet.auto) await syncSheet(); return true; },
  };
  const done = {};
  for (const [name, run] of Object.entries(parts)) {
    try { done[name] = await run(); } catch (e) { done[name] = false; console.warn(`[outside] ${name}:`, e.message); }
  }
  return done;
}
