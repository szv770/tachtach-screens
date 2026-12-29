import { useEffect, useRef, useState } from 'react';
import { hasLine, pageLine, pollEvery } from '../../shared/liveLine.js';
import { learnServerTime } from '../../shared/serverClock.js';

const isPreviewPage = () => new URLSearchParams(window.location.search).get('preview') === 'true' || /^\/live(\/|$)/.test(window.location.pathname);

/** At most every ten minutes, so a page that stays old for whatever reason does not reload for ever. */
function mayReload() {
  try { const k = 'tt.reloaded'; if (Date.now() - Number(sessionStorage.getItem(k) || 0) < 10 * 60_000) return false; sessionStorage.setItem(k, String(Date.now())); return true; } catch { return false; }
}

/**
 * SSE hook with automatic reconnection, state re-fetch on reconnect,
 * and a polling fallback to catch any missed events.
 *
 * A page of the cloud version uses the live line instead (src/shared/liveLine.js): the same events, the same badge, and the full
 * state at every news, after a reconnect and every five minutes.
 *
 * Uses refs for callbacks to prevent React re-renders from
 * tearing down and rebuilding the SSE connection.
 */
export function useSSE(onEvent, onFullState, { enabled = true } = {}) {
  const esRef = useRef(null);
  const reconnectTimer = useRef(null);
  const pollTimer = useRef(null);
  const lastEventTime = useRef(Date.now());
  const downTimer = useRef(null);
  // 'disabled' when the caller turned SSE off (e.g. /screen?previewDate=…, which is a
  // static snapshot from /api/preview-state and never opens /stream). This used to
  // start as 'disconnected' and, with SSE disabled, never change — so every date
  // preview showed a permanent "Disconnected" badge even though nothing was wrong.
  const [status, setStatus] = useState(enabled ? 'connecting' : 'disabled');

  // Store callbacks in refs so the SSE connection doesn't depend on them
  const onEventRef = useRef(onEvent);
  const onFullStateRef = useRef(onFullState);
  onEventRef.current = onEvent;
  onFullStateRef.current = onFullState;

  // Fetch full state from the server
  const fetchFullState = useRef(() => {
    fetch('/api/state')
      .then(res => res.ok ? res.json() : null)
      .then(data => { if (data && onFullStateRef.current) onFullStateRef.current(data); })
      .catch(err => console.error('[SSE] State fetch failed:', err.message));
  });

  useEffect(() => {
    if (!enabled) return;

    // Only report 'disconnected' after 10s without a live stream, so brief
    // reconnects (tunnel hiccups, server restarts) don't flash the badge.
    function markDown(next) {
      setStatus(prev => (prev === 'disconnected' ? prev : next));
      if (!downTimer.current) {
        downTimer.current = setTimeout(() => setStatus('disconnected'), 10000);
      }
    }

    if (hasLine()) {
      const tv = !isPreviewPage(); // the page on a TV asks as a TV (src/server/lineGate.js)
      const line = pageLine(tv ? { always: true, url: `wss://${window.location.host}/live-line?tv=1`, probeUrl: '/stream?tv=1' } : {});
      let asked = 0; let shown = 0;
      const load = () => {
        const mine = ++asked;
        return fetch('/api/state').then((r) => { learnServerTime(r); return r.ok ? r.json() : null; })
          .then((data) => { if (data && mine > shown) { shown = mine; onFullStateRef.current?.(data); } return !!data; }) // a slow older answer never replaces a newer one
          .catch((err) => { console.error('[line] State fetch failed:', err.message); return false; });
      };
      markDown('connecting');
      const off = line.subscribe((m) => {
        if (m.type === 'line-up') { clearTimeout(downTimer.current); downTimer.current = null; setStatus('connected'); }
        else if (m.type === 'line-down') markDown('reconnecting');
        else if (m.type === 'line-refused') { if (tv) window.location.replace('/tv'); } // disconnected in the admin: back to the welcome page
        else if (m.type === 'connected') {
          // A new version was put online while this page stood open: a TV has nobody who presses reload. Not all of them in the same second.
          if (tv && m.data?.build && document.documentElement.dataset.build !== m.data.build && mayReload()) setTimeout(() => window.location.reload(), Math.random() * 20_000);
        } else if (m.type !== 'changed') onEventRef.current(m);
      });
      const stop = pollEvery(load, 5000);
      return () => { off(); stop(); clearTimeout(downTimer.current); };
    }

    function connect() {
      if (esRef.current) {
        esRef.current.close();
        esRef.current = null;
      }
      if (reconnectTimer.current) {
        clearTimeout(reconnectTimer.current);
        reconnectTimer.current = null;
      }

      const isPreview = isPreviewPage();
      const streamUrl = isPreview ? '/stream?preview=true' : '/stream';
      const es = new EventSource(streamUrl);
      esRef.current = es;

      es.onopen = () => {
        console.log('[SSE] Connected');
        clearTimeout(downTimer.current);
        downTimer.current = null;
        setStatus('connected');
        lastEventTime.current = Date.now();
        fetchFullState.current();
      };

      es.onmessage = (event) => {
        lastEventTime.current = Date.now();
        try {
          const parsed = JSON.parse(event.data);
          onEventRef.current(parsed);
        } catch (err) {
          console.error('[SSE] Parse error:', err);
        }
      };

      es.onerror = () => {
        console.warn('[SSE] Connection lost, reconnecting in 3s...');
        markDown('reconnecting');
        es.close();
        esRef.current = null;
        reconnectTimer.current = setTimeout(connect, 3000);
      };
    }

    markDown('connecting');
    connect();

    // Polling fallback — re-fetch full state every 5 seconds
    pollTimer.current = setInterval(() => {
      const stale = Date.now() - lastEventTime.current > 20000;
      if (stale && esRef.current) {
        console.warn('[SSE] Stale connection detected, forcing reconnect');
        esRef.current.close();
        esRef.current = null;
        markDown('reconnecting');
        connect();
        return;
      }
      fetchFullState.current();
    }, 5000);

    return () => {
      if (esRef.current) {
        esRef.current.close();
        esRef.current = null;
      }
      if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
      if (pollTimer.current) clearInterval(pollTimer.current);
      if (downTimer.current) clearTimeout(downTimer.current);
    };
  }, []); // Empty deps — connect once, never tear down from re-renders

  return { status };
}
