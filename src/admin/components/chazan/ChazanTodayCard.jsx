import React from 'react';
import { colors, adminFonts } from '../../styles/admin-tokens.js';
import { nameForId } from '../../../shared/chazanView.js';
import { calendarUrl } from './CalendarPdf.jsx';

/**
 * Home: "Chazan today: Shacharis X · Mincha Y · Maariv Z", from the rotation TachTach already worked out (state.chazan.days).
 * Only rendered for people who may see the rotation (chazan.edit); a link opens the printable calendar.
 */
export default function ChazanTodayCard({ chazan, onOpen }) {
  const today = chazan?.today;
  const day = today && (chazan.days || []).find((d) => d.date === today);
  if (!chazan?.settings || !chazan.order?.length) return null;
  const slots = (day?.slots || []).filter((s) => s.id || s.how === 'pick');
  return (
    <section data-testid="chazan-today" style={{ border: `1px solid ${colors.line}`, background: colors.card, borderRadius: 'var(--r-lg)', padding: '14px 16px', boxShadow: 'var(--e1)', fontFamily: adminFonts.englishBody }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '8px', flexWrap: 'wrap' }}>
        <div style={{ fontSize: '15px', fontWeight: 800, color: colors.text }}>Chazan today</div>
        <div style={{ display: 'flex', gap: '12px' }}>
          <button type="button" onClick={onOpen} style={{ background: 'none', border: 'none', padding: 0, color: colors.accent, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', fontSize: '13px' }}>Rotation</button>
          <a href={calendarUrl('this')} target="_blank" rel="noopener noreferrer" data-testid="chazan-today-pdf" style={{ color: colors.accent, fontWeight: 700, fontSize: '13px', textDecoration: 'none' }}>Calendar (PDF)</a>
        </div>
      </div>
      {slots.length ? (
        <div style={{ display: 'grid', gap: '4px', marginTop: '8px' }}>
          {slots.map((s) => (
            <div key={s.tefila} style={{ display: 'flex', gap: '10px', fontSize: '15px' }}>
              <span style={{ width: '84px', color: colors.dim, fontWeight: 600 }}>{s.tefila}</span>
              <span style={{ fontWeight: 700, color: s.id ? colors.text : colors.dim }}>{s.id ? nameForId(chazan, s.id) || 'Someone who left' : 'Pick someone'}</span>
            </div>
          ))}
        </div>
      ) : (
        <div style={{ fontSize: '13px', color: colors.dim, marginTop: '6px' }}>{day?.off ? `No chazan today (${day.off}).` : 'No davenings with a chazan today.'}</div>
      )}
    </section>
  );
}
