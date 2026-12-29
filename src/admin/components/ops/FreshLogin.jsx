import React, { useState } from 'react';
import { colors, adminFonts, inputStyle } from '../../styles/admin-tokens.js';
import Sheet from '../ui/Sheet.jsx';

export const btn = {
  minHeight: '44px', padding: '0 18px', borderRadius: '999px', border: `1px solid ${colors.border}`, background: 'transparent', color: colors.text,
  fontFamily: adminFonts.englishBody, fontWeight: 700, fontSize: '14px', cursor: 'pointer',
};
export const btnPrimary = { ...btn, background: colors.accent, color: colors.accentInk, border: '1px solid transparent' };
export const card = { background: colors.card, borderRadius: 'var(--r-lg)', boxShadow: 'var(--e1)', border: `1px solid ${colors.line}`, padding: '16px', display: 'grid', gap: '12px' };
export const field = { ...inputStyle, minHeight: '44px', fontFamily: adminFonts.englishBody, fontSize: '16px', boxSizing: 'border-box', width: '100%' };
export const label = { display: 'grid', gap: '6px', fontSize: '13px', fontWeight: 700, color: colors.dim };

/** "Are you sure?" with the password (and the 2-step code) once more. `go({ password, code })` does it; what it throws is shown. */
export default function FreshLogin({ me, title, button, busyText = 'One moment...', ready = true, go, onClose, children }) {
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const digits = code.replace(/\s/g, '');
  const ok = ready && password && (!me?.totpEnabled || /^\d{6}$/.test(digits)) && !busy;
  const submit = async (e) => {
    e.preventDefault();
    if (!ok) return;
    setBusy(true); setErr('');
    try { await go({ password, code: digits }); } catch (e2) { setErr(e2.message); setCode(''); setBusy(false); }
  };
  return (
    <Sheet open onClose={busy ? undefined : onClose} title={title}>
      <form onSubmit={submit} style={{ display: 'grid', gap: '14px', fontSize: '15px', lineHeight: 1.5 }}>
        {children}
        <label style={label}>Your password
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" style={field} />
        </label>
        {me?.totpEnabled && (
          <label style={label}>6-digit code from your authenticator app
            <input inputMode="numeric" pattern="[0-9 ]*" maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" style={field} />
          </label>
        )}
        {err && <div role="alert" style={{ color: colors.danger, fontSize: '14px' }}>{err}</div>}
        <button type="submit" disabled={!ok} style={{ ...btnPrimary, minHeight: '52px', fontSize: '16px', opacity: ok ? 1 : 0.5 }}>{busy ? busyText : button}</button>
        <button type="button" onClick={onClose} disabled={busy} style={{ ...btn, border: 'none', color: colors.dim }}>Cancel</button>
      </form>
    </Sheet>
  );
}
