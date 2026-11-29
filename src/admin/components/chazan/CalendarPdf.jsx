import React, { useState } from 'react';
import { colors, buttonSecondary } from '../../styles/admin-tokens.js';
import { card, h3, small } from './shared.js';

/** The rotation as a printable calendar (PDF from the server: GET /api/chazan/calendar). Opens in a new tab to print or share. */
export const calendarUrl = (range) => `/api/chazan/calendar?range=${encodeURIComponent(range)}`;

export default function CalendarPdf({ compact = false }) {
  const [month, setMonth] = useState('');
  const open = (range) => window.open(calendarUrl(range), '_blank', 'noopener');
  const btn = { ...buttonSecondary, minHeight: '44px' };
  return (
    <div style={{ ...card, ...(compact ? { padding: '12px 14px' } : {}) }} data-testid="chazan-calendar">
      <h3 style={h3}>Calendar to print or share</h3>
      <p style={{ ...small, margin: '0 0 10px' }}>A clean PDF of who leads each davening, made from the rotation as it stands now. Swaps and away dates after it is made are not on it.</p>
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
        <button type="button" style={btn} onClick={() => open('this')} data-testid="chazan-pdf-this">This month</button>
        <button type="button" style={btn} onClick={() => open('next')}>Next month</button>
        <button type="button" style={btn} onClick={() => open('next4')}>Next 4 weeks</button>
        <span style={{ display: 'inline-flex', gap: '6px', alignItems: 'center' }}>
          <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Another month"
            style={{ minHeight: '44px', padding: '0 10px', borderRadius: 'var(--r-sm)', border: `1px solid ${colors.border}`, background: colors.card, color: colors.text, fontSize: '16px' }} />
          <button type="button" style={btn} disabled={!/^\d{4}-\d{2}$/.test(month)} onClick={() => open(month)}>Open</button>
        </span>
      </div>
    </div>
  );
}
