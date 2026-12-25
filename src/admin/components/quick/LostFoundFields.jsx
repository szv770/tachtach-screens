import React from 'react';
import { colors, adminFonts } from '../../styles/admin-tokens.js';
import { Chip, Row, Btn, labelStyle, field } from './bits.jsx';
import { LF_ITEMS, LF_LIMITS } from '../../../shared/lostFound.js';

const hint = { fontFamily: adminFonts.englishBody, fontSize: '13px', color: colors.dim, margin: '6px 0 0', lineHeight: 1.4 };

/** The Lost & found questions inside the Post sheet. `form` = src/shared/lostFound.js LF_START shape. */
export default function LostFoundFields({ form, set, recents = [], onBack }) {
  const found = form.side !== 'lost';
  const side = (key, title, sub) => (
    <button type="button" aria-pressed={form.side === key} data-key={key} onClick={() => set({ side: key })} style={{
      flex: '1 1 140px', minHeight: '64px', padding: '10px 14px', textAlign: 'left', borderRadius: 'var(--r-md)', cursor: 'pointer', fontFamily: adminFonts.englishBody,
      border: `1.5px solid ${form.side === key ? colors.accent : colors.line}`, background: form.side === key ? colors.accentSoft : colors.card, color: form.side === key ? colors.accent : colors.text,
    }}>
      <span style={{ display: 'block', fontSize: '16px', fontWeight: 800 }}>{title}</span>
      <span style={{ display: 'block', fontSize: '13px', color: colors.dim, marginTop: '2px' }}>{sub}</span>
    </button>
  );
  return (
    <div data-testid="lost-found" style={{ marginTop: '4px', display: 'grid', gap: '16px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <strong style={{ flex: 1, fontFamily: adminFonts.englishBody, fontSize: '15px', color: colors.text }}>Lost &amp; found</strong>
        <Btn onClick={onBack} style={{ minHeight: '44px', padding: '0 14px' }}>Free text</Btn>
      </div>
      <div role="group" aria-label="Lost or found" style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
        {side('found', 'Someone found it', 'Looking for the owner')}
        {side('lost', 'Someone lost it', 'Asking who found it')}
      </div>
      <div>
        <div style={labelStyle}>What</div>
        <Row>{LF_ITEMS.map((i) => <Chip key={i.key} dataKey={`item-${i.key}`} on={form.item === i.key} onClick={() => set({ item: i.key })}>{i.label}</Chip>)}</Row>
        {form.item === 'other' && <input aria-label="What is it" value={form.other} maxLength={LF_LIMITS.item} placeholder="For example: Blue jacket" onChange={(e) => set({ other: e.target.value })} style={{ ...field, marginTop: '8px' }} />}
        {found && <p style={hint}>{form.item === 'money' ? 'The screen will not say how much or where. The real owner can tell you.' : 'Leave out details only the owner would know, so they can prove it is theirs.'}</p>}
      </div>
      <div>
        <label htmlFor="lf-person" style={labelStyle}>{found ? 'Who should the owner see?' : 'Who should it be brought to?'}</label>
        <input id="lf-person" value={form.person} maxLength={LF_LIMITS.person} autoComplete="off" dir="auto" placeholder="Name, or the office" onChange={(e) => set({ person: e.target.value })} style={field} />
        {recents.length > 0 && <Row style={{ marginTop: '8px' }}>{recents.map((r) => <Chip key={r} on={form.person === r} onClick={() => set({ person: r })}>{r}</Chip>)}</Row>}
      </div>
      {!found && (
        <div>
          <label htmlFor="lf-where" style={labelStyle}>Where was it last seen? (optional)</label>
          <input id="lf-where" value={form.where} maxLength={LF_LIMITS.where} autoComplete="off" dir="auto" placeholder="For example: the dining room" onChange={(e) => set({ where: e.target.value })} style={field} />
        </div>
      )}
    </div>
  );
}
