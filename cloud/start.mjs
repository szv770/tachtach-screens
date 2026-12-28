/**
 * How the app starts inside a Cloudflare Container: bring the data back, then run the normal server.js.
 * Fails closed: without a complete restore the app does not start (an empty app would offer first-time setup to the internet).
 */
import { cloudEnabled, restore, startSweeping, sweep } from '../src/server/cloudStore.js';

if (!cloudEnabled()) { console.error('[cloud] TACHTACH_CLOUD_STORE is not set'); process.exit(1); }
try {
  const n = await restore();
  if (!n && process.env.TACHTACH_CLOUD_ALLOW_EMPTY !== '1') throw new Error('the store is empty (copy a school in first)');
  console.log(`[cloud] restored ${n} files`);
} catch (e) { console.error('[cloud] not starting:', e.message); process.exit(1); }

startSweeping();
let stopping = false;
process.on('SIGTERM', async () => {
  if (stopping) return; stopping = true;
  try { await sweep(); console.log('[cloud] stopped cleanly'); process.exit(0); } catch (e) { console.error('[cloud] last sweep failed:', e.message); process.exit(1); }
});
await import('../server.js');
