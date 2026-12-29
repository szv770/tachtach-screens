import React, { useState } from 'react';
import { colors, adminFonts } from '../styles/admin-tokens.js';
import { opsApi } from '../api/ops.js';
import { notify } from '../hooks/useAdminState.js';
import { tvWords, tvsHeadline } from '../../shared/cloudHealth.js';

/**
 * Home of a school in the cloud, instead of ScreenRestartCard: every TV, is it on, does its picture move, and the page of one or of all
 * loaded again. `st` is /api/screen/status (screens, gone). Needs screen.control; the parent only shows it to people who have it.
 */
export default function CloudTvCard({ st, onDone, paused = false, onPause, onRefreshData }) {
  const [busy, setBusy] = useState(false);
  const tvs = st.screens || []; const now = st.serverNow || Date.now(); const on = tvs.filter((s) => s.online);
  const still = on.some((s) => s.picture === 'frozen');
  const load = async (id) => {
    setBusy(true);
    try { const r = await opsApi.restartScreen('page', id); notify(r?.message || 'The page is loading again.', 'success'); setTimeout(() => onDone?.(), 8000); } catch (e) { notify(e.message, 'error'); }
    setBusy(false);
  };
  const tone = (s) => (!s.online ? (st.gone?.includes(s.id) ? colors.danger : colors.muted) : s.picture === 'frozen' || s.waiting ? colors.warn : colors.success);
  const btn = { minHeight: '48px', padding: '8px 12px', textAlign: 'center', borderRadius: 'var(--r-md)', border: `1px solid ${colors.border}`, background: colors.card, color: colors.text, fontFamily: 'inherit', fontSize: '15px', fontWeight: 700, cursor: 'pointer' };
  const off = (x) => (x ? { opacity: 0.55, cursor: 'default' } : {});
  return (
    <section data-testid="screen-restart" data-frozen={still ? 'true' : 'false'} style={{ border: `1px solid ${still ? colors.warn : colors.line}`, background: colors.card, borderRadius: 'var(--r-lg)', padding: '14px 16px', boxShadow: 'var(--e1)', fontFamily: adminFonts.englishBody }}>
      <div data-testid="screen-restart-headline" style={{ fontSize: '15px', fontWeight: 800, color: colors.text }}>{tvsHeadline(tvs)}</div>
      {!tvs.length && <div style={{ fontSize: '13px', color: colors.dim, marginTop: '2px', lineHeight: 1.45 }}>A new TV is connected under Look & Settings, Screens.</div>}
      {tvs.map((s) => (
        <div key={s.id} data-testid="tv-row" data-online={s.online ? 'true' : 'false'} style={{ display: 'flex', gap: '10px', alignItems: 'center', minHeight: '48px', borderBottom: `1px solid ${colors.line}` }}>
          <span aria-hidden style={{ flex: '0 0 auto', width: 10, height: 10, borderRadius: '50%', background: tone(s) }} />
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: 'block', fontSize: '15px', fontWeight: 700, overflowWrap: 'anywhere' }}>{s.name}</span>
            <span style={{ display: 'block', fontSize: '13px', color: colors.dim, lineHeight: 1.4 }}>{tvWords(s, now)}</span>
          </span>
          {tvs.length > 1 && s.online && <button type="button" disabled={busy} data-testid="reload-one" aria-label={`Load the page of ${s.name} again`} style={{ ...btn, minHeight: '44px', fontSize: '13px', ...off(busy) }} onClick={() => load(s.id)}>Load again</button>}
        </div>
      ))}
      {still && <p style={{ margin: '10px 0 0', fontSize: '13px', color: colors.text, lineHeight: 1.45 }}>A picture stands still. Load the page again. If that does not help, unplug the stick for ten seconds.</p>}
      <div style={{ display: 'grid', gap: '8px', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', marginTop: '12px' }}>
        {onPause && <button type="button" disabled={!on.length} data-testid="home-pause" style={{ ...btn, ...off(!on.length) }} onClick={onPause}>{paused ? 'Resume the slides' : 'Pause the slides'}</button>}
        <button type="button" disabled={busy || !on.length} data-testid="reload-page" style={{ ...btn, ...off(busy || !on.length) }} onClick={() => load()}>{tvs.length > 1 ? 'Load the page of all TVs again' : 'Load the TV page again'}</button>
        {onRefreshData && <button type="button" data-testid="home-refresh" style={btn} onClick={onRefreshData}>Refresh zmanim &amp; data</button>}
      </div>
    </section>
  );
}

/** For everybody who signs in: a TV that should be on is not. */
export function GoneTvs({ st, onOpen }) {
  const gone = (st?.screens || []).filter((s) => st.gone?.includes(s.id)); if (!gone.length) return null;
  const now = st.serverNow || Date.now(); const names = gone.map((s) => s.name).join(', ');
  return (
    <div role="alert" data-testid="home-tv-gone" style={{ background: colors.dangerBg, border: `1px solid ${colors.danger}`, borderRadius: 'var(--r-lg)', padding: '14px 16px', display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
      <div style={{ flex: '1 1 200px', minWidth: 0 }}>
        <div style={{ fontWeight: 800, fontSize: '16px', color: colors.danger, overflowWrap: 'anywhere' }}>{gone.length === 1 ? `The TV "${names}" is off` : `${gone.length} TVs are off: ${names}`}</div>
        <div style={{ fontSize: '14px', color: colors.text, lineHeight: 1.45, marginTop: '2px' }}>{gone.length === 1 ? `${tvWords(gone[0], now).replace('Off · l', 'L')}. ` : ''}Check that the TV and its stick have power and Wi-Fi. It comes back by itself.</div>
      </div>
      {onOpen && <button type="button" onClick={onOpen} style={{ minHeight: '44px', padding: '0 18px', borderRadius: '999px', border: `1px solid ${colors.border}`, background: colors.card, color: colors.text, fontFamily: 'inherit', fontWeight: 700, cursor: 'pointer' }}>Screens</button>}
    </div>
  );
}
