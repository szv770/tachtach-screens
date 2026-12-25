import React from 'react';
import { colors, adminFonts } from '../styles/admin-tokens.js';
import { can } from '../../shared/permissions.js';
import Icon from './ui/Icon.jsx';

/**
 * The everyday jobs, as big plain buttons at the top of Home (owner 2026-12-20: the admin felt like too much for the principal,
 * office and teachers). Each button opens a flow that already exists; nothing here is new logic. A job only appears when the
 * person holds the capability for it (the server still enforces the real rules).
 */
export function jobsFor(caps, handlers = {}) {
  const jobs = [];
  if (can(caps, 'announcements.post')) {
    jobs.push({ key: 'post', testid: 'home-post-message', label: 'Put up a message', hint: 'On the screen in a few taps', icon: 'megaphone', primary: true, onClick: handlers.onPost });
    jobs.push({ key: 'mazel', testid: 'job-mazel-tov', label: 'Mazel tov', hint: 'Share good news', icon: 'star', onClick: handlers.onMazelTov });
    jobs.push({ key: 'lost', testid: 'job-lost-found', label: 'Lost or found', hint: 'Money, keys, a phone…', icon: 'search', onClick: handlers.onLostFound });
  }
  if (can(caps, 'schedule.edit')) {
    jobs.push({ key: 'today', testid: 'home-change-today', label: 'Change today', hint: 'Cancel or move a time', icon: 'calendar', onClick: () => handlers.onChangeDay?.('today') });
    jobs.push({ key: 'tomorrow', testid: 'home-change-tomorrow', label: 'Change tomorrow', hint: 'Cancel or move a time', icon: 'calendar', onClick: () => handlers.onChangeDay?.('tomorrow') });
  }
  if (can(caps, 'media.upload')) {
    jobs.push({ key: 'photo', testid: 'job-add-photo', label: 'Add a photo', hint: 'Pick one, it goes on the screen', icon: 'image', onClick: handlers.onAddPhoto });
  }
  if (can(caps, 'screen.control')) {
    jobs.push({ key: 'tv', testid: 'job-tv-wrong', label: 'Something’s wrong with the TV', hint: 'Fix a frozen or blank screen', icon: 'pulse', onClick: handlers.onTvWrong });
  }
  if (can(caps, 'ai.connect')) {
    jobs.push({ key: 'ai', testid: 'job-ai', label: 'Use your AI assistant', hint: 'Muse, Claude, ChatGPT…', icon: 'bolt', onClick: handlers.onAi });
  }
  return jobs;
}

export default function HomeJobs({ caps, ...handlers }) {
  const jobs = jobsFor(caps, handlers);
  if (!jobs.length) return null;
  return (
    <section data-testid="home-do" aria-label="What do you want to do?" style={{ display: 'grid', gap: '10px', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 168px), 1fr))', fontFamily: adminFonts.englishBody }}>
      {jobs.map((j) => (
        <button key={j.key} type="button" data-testid={j.testid} onClick={j.onClick} style={{
          display: 'flex', alignItems: 'center', gap: '12px', minHeight: j.primary ? '76px' : '68px', padding: '12px 14px', textAlign: 'left',
          borderRadius: 'var(--r-lg)', cursor: 'pointer', fontFamily: 'inherit',
          ...(j.primary ? { gridColumn: '1 / -1', border: 'none', background: colors.accent, color: colors.accentInk } : { border: `1px solid ${colors.line}`, background: colors.card, color: colors.text, boxShadow: 'var(--e1)' }),
        }}>
          <span style={{ width: 42, height: 42, borderRadius: 13, flexShrink: 0, display: 'grid', placeItems: 'center', background: j.primary ? 'rgba(255,255,255,.18)' : colors.sunken, color: j.primary ? 'inherit' : colors.accent }}><Icon name={j.icon} size={22} /></span>
          <span style={{ minWidth: 0 }}>
            <span style={{ display: 'block', fontSize: j.primary ? '18px' : '15.5px', fontWeight: 800, lineHeight: 1.2 }}>{j.label}</span>
            <span style={{ display: 'block', fontSize: '12.5px', marginTop: '2px', lineHeight: 1.3, opacity: j.primary ? 0.85 : 1, color: j.primary ? 'inherit' : colors.dim }}>{j.hint}</span>
          </span>
        </button>
      ))}
    </section>
  );
}
