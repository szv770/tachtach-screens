import { useState, useEffect, useCallback, useRef } from 'react';
import { hasLine, pollEvery } from '../../shared/liveLine.js';

/**
 * Load something now and keep it fresh: re-asks every `ms` while the tab is visible (and straight away when
 * it becomes visible again). A failed refresh keeps the last good data and sets `error`.
 * On a page of the cloud version it re-asks at every news instead (`on`: which news), see src/shared/liveLine.js.
 * Returns { data, error, loading, reload }.
 */
export default function usePolled(load, ms = 15000, { enabled = true, on } = {}) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const loadRef = useRef(load);
  loadRef.current = load;
  const alive = useRef(true);
  const failed = useRef(false);

  const reload = useCallback(async () => {
    try {
      const d = await loadRef.current();
      failed.current = false;
      if (alive.current) { setData(d); setError(null); }
      return d;
    } catch (e) {
      failed.current = true;
      if (alive.current) setError(e.message || 'Could not load.');
      return null;
    } finally {
      if (alive.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    if (!enabled) { setLoading(false); return () => { alive.current = false; }; }
    reload();
    const tick = async () => { if (document.visibilityState !== 'hidden') { await reload(); return !failed.current; } return undefined; };
    const stop = pollEvery(tick, ms, { on });
    if (hasLine()) return () => { alive.current = false; stop(); }; // it looks after a hidden tab itself
    document.addEventListener('visibilitychange', tick);
    return () => { alive.current = false; stop(); document.removeEventListener('visibilitychange', tick); };
  }, [reload, ms, enabled, on]);

  return { data, error, loading, reload };
}
