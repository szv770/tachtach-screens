import React, { useState } from 'react';
import { colors, adminFonts } from '../styles/admin-tokens.js';
import Sheet from './ui/Sheet.jsx';
import Icon from './ui/Icon.jsx';

/** The list itself: every page in plain words, grouped, each with one line about what is there. `footer` sits under the list. */
export function PickerSheet({ open, onClose, title, current, groups, onGo, footer = null, testid = 'section-picker-list' }) {
  return (
      <Sheet open={open} onClose={onClose} title={title}>
      <div data-testid={testid} style={{ display: 'grid', gap: '16px', paddingBottom: '8px', fontFamily: adminFonts.englishBody }}>
          {groups.map((g) => (
            <div key={g.key}>
              {groups.length > 1 && <div style={{ fontSize: '12px', fontWeight: 800, letterSpacing: '.08em', textTransform: 'uppercase', color: colors.muted, margin: '0 0 6px' }}>{g.en}</div>}
              <div style={{ display: 'grid', gap: '6px' }}>
                {g.items.map((s) => {
                  const on = s.key === current;
                  return (
                    <button key={s.key} type="button" data-testid={`pick-${s.key}`} onClick={() => { onClose(); onGo(s.key); }} style={{
                      display: 'flex', alignItems: 'center', gap: '12px', width: '100%', minHeight: '56px', padding: '8px 12px', textAlign: 'left',
                      borderRadius: 'var(--r-md)', border: `1px solid ${on ? colors.accent : colors.line}`, background: on ? colors.sunken : colors.card,
                      color: colors.text, fontFamily: 'inherit', cursor: 'pointer',
                    }}>
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ display: 'block', fontSize: '15px', fontWeight: 800 }}>{s.en}</span>
                        {s.desc && <span style={{ display: 'block', fontSize: '13px', color: colors.dim, lineHeight: 1.35 }}>{s.desc}</span>}
                      </span>
                      {on ? <Icon name="check" size={18} style={{ color: colors.accent }} /> : <Icon name="chevron" size={16} style={{ color: colors.muted }} />}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          {footer}
        </div>
      </Sheet>
  );
}

/**
 * Phone navigation for areas with many pages (Screen: 12, Look & Settings: 15): instead of a long row of pills, one button
 * that says where you are ("Slides ▾"), opening a list of every page in plain words, grouped, each with one line saying
 * what is there (the descriptions in nav.js).
 * groups = [{ key, en, items: [{ key, en, desc }] }]
 */
export default function SectionPicker({ title, current, groups, onGo }) {
  const [open, setOpen] = useState(false);
  const all = groups.flatMap((g) => g.items);
  const here = all.find((s) => s.key === current);
  return (
    <>
      <button type="button" data-testid="section-picker" onClick={() => setOpen(true)} style={{
        display: 'flex', alignItems: 'center', gap: '10px', width: '100%', minHeight: '52px', padding: '8px 14px', marginBottom: '16px',
        borderRadius: 'var(--r-md)', border: `1px solid ${colors.line}`, background: colors.card, boxShadow: 'var(--e1)',
        color: colors.text, fontFamily: adminFonts.englishBody, textAlign: 'left', cursor: 'pointer',
      }}>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: colors.muted }}>{title} · {all.length} pages</span>
          <span style={{ display: 'block', fontSize: '16px', fontWeight: 800 }}>{here?.en || 'Pick a page'}</span>
        </span>
        <span style={{ fontSize: '13px', fontWeight: 700, color: colors.accent }}>Other pages</span>
        <Icon name="chevdown" size={18} style={{ color: colors.accent }} />
      </button>
      <PickerSheet open={open} onClose={() => setOpen(false)} title={title} current={current} groups={groups} onGo={onGo} />
    </>
  );
}
