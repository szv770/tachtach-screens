import React from 'react';
import { F } from '../design/ui.jsx';

/** A TV of the cloud version that has had no connection for a while: a dim dot and when it last heard anything. Says it to whoever looks for it, to nobody else. */
export default function OfflineSign({ text }) {
  return (
    <div data-testid="offline-sign" dir="ltr" style={{ position: 'absolute', bottom: 8, left: 14, display: 'flex', alignItems: 'center', gap: 7, zIndex: 9000, pointerEvents: 'none', opacity: 0.75 }}>
      <div style={{ flex: 'none', width: 8, height: 8, borderRadius: '50%', background: 'var(--dim)' }} />
      <span className="tt-num" style={{ fontFamily: F.en, fontSize: 14, fontWeight: 500, color: 'var(--dim)', whiteSpace: 'nowrap' }}>{text}</span>
    </div>
  );
}

/** The device does not know what time it is and there is nobody to ask: a still, dark page. No clock, no times, nothing that plays. */
export function NoTime() {
  return (
    <div data-testid="no-time" style={{ width: '100%', height: '100vh', background: '#000', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '3vh', color: 'rgba(255,255,255,.5)', fontFamily: "'Manrope Variable', 'Manrope', sans-serif", fontSize: '2.2vh' }}>
      <img src="/icons/logo-mark.png" alt="" style={{ height: '16vh', opacity: 0.8 }} />
      <span>Waiting for the internet, to know the right time</span>
    </div>
  );
}
