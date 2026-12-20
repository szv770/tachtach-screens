import React, { useEffect, useRef, useState } from 'react';

/**
 * Speed meter for testing the screen on a TV stick (owner 2026-12-20). ONLY when the address has `?perf=1`
 * (e.g. the live link https://host/live/<word>?perf=1 opened in the stick's browser). Nothing is sent anywhere:
 * it measures frames with requestAnimationFrame and shows a small table, per slide type / takeover, of
 *   fps   average frames per second while that page was up (60 = perfect, under 40 = visibly choppy)
 *   slow  share of frames that took longer than 50 ms (a visible hitch)
 *   worst the longest single frame in ms
 * so the owner can photograph it after a full round and we know which layers need to become cloud-made videos.
 * Measuring costs almost nothing (one rAF callback, the table re-renders twice a second). A test tool, not part of the
 * design: its fixed colours are deliberate (it must stay readable on every theme) and it never shows without ?perf=1.
 */
export const PERF_ON = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('perf') === '1';

export default function PerfMeter({ label }) {
  const stats = useRef({});
  const labelRef = useRef(label);
  labelRef.current = label;
  const [, tick] = useState(0);

  useEffect(() => {
    if (!PERF_ON) return undefined;
    let raf; let last = performance.now();
    const loop = (t) => {
      const dt = t - last; last = t;
      if (dt < 1000) { // ignore a hidden tab / a pause
        const k = labelRef.current || '?';
        const s = stats.current[k] || (stats.current[k] = { frames: 0, ms: 0, slow: 0, worst: 0 });
        s.frames += 1; s.ms += dt; if (dt > 50) s.slow += 1; if (dt > s.worst) s.worst = dt;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    const iv = setInterval(() => tick((n) => n + 1), 500);
    return () => { cancelAnimationFrame(raf); clearInterval(iv); };
  }, []);

  if (!PERF_ON) return null;
  const rows = Object.entries(stats.current).filter(([, s]) => s.frames > 10);
  const all = rows.reduce((a, [, s]) => ({ frames: a.frames + s.frames, ms: a.ms + s.ms }), { frames: 0, ms: 0 });
  const fps = (s) => (s.ms > 0 ? Math.round((s.frames * 1000) / s.ms) : 0);
  const cell = { padding: '1px 8px', textAlign: 'right' };
  return (
    <div data-perf-meter="" style={{
      position: 'absolute', right: 8, bottom: 8, zIndex: 99999, background: 'rgba(0,0,0,.82)', color: '#fff',
      font: '600 15px/1.3 monospace', padding: '8px 10px', borderRadius: 8, pointerEvents: 'none', maxHeight: '90%', overflow: 'hidden',
    }}>
      <div style={{ marginBottom: 4 }}>{`${window.innerWidth}x${window.innerHeight} @${window.devicePixelRatio || 1}x · all ${fps(all)} fps · now: ${label}`}</div>
      <table style={{ borderCollapse: 'collapse' }}>
        <thead><tr><th style={{ ...cell, textAlign: 'left' }}>page</th><th style={cell}>fps</th><th style={cell}>slow</th><th style={cell}>worst</th></tr></thead>
        <tbody>
          {rows.map(([k, s]) => {
            const f = fps(s);
            return (
              <tr key={k} style={{ color: f < 40 || s.slow / s.frames > 0.05 ? '#ff8a80' : f < 55 ? '#ffd180' : '#b9f6ca' }}>
                <td style={{ ...cell, textAlign: 'left', maxWidth: 360, overflow: 'hidden', whiteSpace: 'nowrap' }}>{k}</td>
                <td style={cell}>{f}</td>
                <td style={cell}>{`${Math.round((s.slow / s.frames) * 100)}%`}</td>
                <td style={cell}>{`${Math.round(s.worst)}ms`}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
