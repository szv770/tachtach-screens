import React, { useEffect, useState } from 'react';
import { F, he, Bidi } from '../design/ui.jsx';
import { isHebrew } from '../design/time.js';
import { WeatherIcon } from '../design/graphics.jsx';
import { Avatar } from '../components/slides/shiurim/ui.jsx';
import Roll from './Roll.jsx';

/**
 * The boxes of the Video layout's strip: one drawing per model kind (src/shared/stripModels.js). Everything that can be
 * longer than its box sits in a <Roll>, so it is always seen to the end. Smallest text 26 px (read from 15 ft).
 */
const face = (text, size, weight = 600) => (isHebrew(text) ? { fontFamily: F.he, fontSize: he(size), fontWeight: weight } : { fontFamily: F.en, fontSize: size, fontWeight: weight });
const oneLine = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' };
const FILL = 'color-mix(in srgb, var(--text) 8%, transparent)';

function Head({ m }) {
  if (!m.title && !m.titleHe) return null;
  return (
    <div data-tile-head="" style={{ flex: 'none', display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 20, marginBottom: 6, lineHeight: '34px', color: 'var(--dim)' }}>
      <Bidi text={m.title || ''} style={{ ...face(m.title, 26, 600), ...oneLine, minWidth: 0 }} />
      {m.titleHe && <Bidi text={m.titleHe} fallback="rtl" style={{ fontFamily: F.he, fontSize: he(29), fontWeight: 600, color: 'var(--text)', whiteSpace: 'nowrap', flex: 'none' }} />}
    </div>
  );
}

/** One line that never breaks out: the size steps down with the length, and at the end it is cut with dots. */
const sizeFor = (text, big, room) => Math.max(28, Math.min(big, Math.round(room / Math.max(1, String(text || '').length) / 0.56)));

function List({ m, p }) {
  const wraps = m.rows.some((r) => r.wrap);
  const line = 39; // three whole lines in a box
  const leadW = m.rows.some((r) => r.lead) ? (m.rtl ? 172 : 96) : 0;
  return (
    <Roll {...p} line={line} words={wraps ? m.rows.map((r) => r.text).join(' ') : ''}>
      {m.rows.map((r, i) => (
        <div key={i} dir={m.rtl ? 'rtl' : undefined} style={{ display: 'flex', gap: 18, lineHeight: `${line}px`, minHeight: line, overflow: 'hidden' }}>
          {r.lead && <span className={r.num ? 'tt-num' : undefined} style={{ flex: 'none', width: leadW, textAlign: m.rtl ? 'right' : r.num ? 'right' : 'left', color: 'var(--accent)', whiteSpace: 'nowrap', ...(r.num ? { fontFamily: F.num, fontSize: 30, fontWeight: 700 } : face(r.lead, 29, 600)), lineHeight: `${line}px` }}>{r.lead}</span>}
          <Bidi text={r.text} style={{ ...face(r.text, 30, r.lead && m.rtl ? 500 : 600), lineHeight: `${line}px`, minWidth: 0, flex: 1, ...(r.wrap ? { whiteSpace: 'normal' } : oneLine) }} />
        </div>
      ))}
    </Roll>
  );
}

function Card({ c, roll }) {
  const on = c.state === 'on';
  const two = !roll && c.main.length > 9; // a full name takes two lines rather than being cut
  return (
    <div style={{
      flex: roll ? 'none' : 1, minWidth: 0, borderRadius: 16, padding: roll ? '8px 24px' : '6px 14px', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: roll ? 4 : 1,
      background: on ? 'var(--accent)' : FILL, color: on ? 'var(--onAccent)' : 'var(--text)', opacity: c.state === 'off' ? 0.5 : 1,
    }}>
      <span className="tt-num" style={{ fontFamily: F.en, fontSize: 26, fontWeight: 500, opacity: 0.75, ...oneLine }}>{c.small}</span>
      <Bidi text={c.main} style={{ ...face(c.main, two ? 27 : 31, 700), lineHeight: 1.12, ...(two ? { display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', overflowWrap: 'anywhere' } : oneLine) }} />
    </div>
  );
}
function Cards({ m, p }) {
  if (m.roll) return <Roll x gap={14} {...p}>{m.cards.map((c, i) => <Card key={i} c={c} roll />)}</Roll>;
  return <div style={{ display: 'flex', gap: 12, height: '100%' }}>{m.cards.slice(0, 4).map((c, i) => <Card key={i} c={c} />)}</div>;
}

function Hero({ m, wide }) {
  const room = wide ? 960 : 400;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 22, height: '100%' }}>
      {m.festive ? null : <Avatar photo={m.photo} name={m.name} size={104} />}
      <div style={{ minWidth: 0, flex: 1 }}>
        <Bidi as="div" text={m.main} style={{ ...face(m.main, sizeFor(m.main, m.festive ? 52 : 42, m.festive ? room + 100 : room), 800), lineHeight: 1.15, color: m.festive ? 'var(--accent)' : 'var(--text)', ...oneLine }} />
        {m.sub && <Bidi as="div" text={m.sub} style={{ ...face(m.sub, 28, 500), lineHeight: 1.25, color: 'var(--dim)', marginTop: 4, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }} />}
      </div>
    </div>
  );
}

function Count({ m }) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!m.untilMs) return undefined;
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [m.untilMs]);
  const left = m.untilMs ? Math.max(0, Math.ceil((m.untilMs - Date.now() - (m.offset || 0)) / 1000)) : null;
  const big = left != null ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : m.big;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 26, height: '100%' }}>
      <span className="tt-num" style={{ fontFamily: F.num, fontSize: big.length > 3 ? 82 : 104, fontWeight: 800, letterSpacing: '-.05em', lineHeight: 0.9, color: 'var(--accent)', flex: 'none' }}>{big}</span>
      <div style={{ minWidth: 0, flex: 1 }}>
        <Bidi as="div" text={m.label} style={{ ...face(m.label, 32, 700), lineHeight: 1.2, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }} />
        {m.fraction != null && <div style={{ height: 9, borderRadius: 5, marginTop: 12, background: FILL, overflow: 'hidden' }}><div style={{ width: `${Math.round(m.fraction * 100)}%`, height: '100%', background: 'var(--accent)' }} /></div>}
      </div>
    </div>
  );
}

function Hours({ m }) {
  return (
    <div style={{ display: 'flex', height: '100%', alignItems: 'center' }}>
      {m.hours.map((h) => (
        <div key={h.at} style={{ flex: 1, textAlign: 'center' }}>
          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 8 }}>
            <WeatherIcon icon={h.icon} size={36} fill="var(--raised)" />
            <span className="tt-num" style={{ fontFamily: F.num, fontSize: 40, fontWeight: 700, letterSpacing: '-.03em', lineHeight: 1.1 }}>{h.temp}°</span>
          </div>
          <div className="tt-num" style={{ fontFamily: F.en, fontSize: 26, color: 'var(--dim)', marginTop: 6, whiteSpace: 'nowrap' }}>{h.at}</div>
        </div>
      ))}
    </div>
  );
}

function Word({ m }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 24, height: '100%' }}>
      <div style={{ flex: 'none', maxWidth: '52%', minWidth: 0 }}>
        <Bidi as="div" text={m.word} style={{ ...face(m.word, sizeFor(m.word, 58, 300), 700), fontFamily: isHebrew(m.word) ? F.heD : F.enD, lineHeight: 1.25, color: 'var(--accent)', ...oneLine }} />
        {m.sub && <Bidi as="div" text={m.sub} style={{ ...face(m.sub, 27, 500), color: 'var(--dim)', ...oneLine }} />}
      </div>
      <Bidi as="div" text={m.meaning} style={{ ...face(m.meaning, m.meaning.length > 46 ? 28 : 32, 600), lineHeight: 1.25, flex: 1, minWidth: 0, display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }} />
    </div>
  );
}

function Text({ m, p }) {
  const size = m.big ? 38 : 34; const line = Math.round(size * 1.36);
  return (
    <Roll {...p} line={line} words={m.parts.join(' ')}>
      {m.parts.map((x, i) => (
        <Bidi key={i} as="div" text={x} fallback="ltr" style={{ fontFamily: isHebrew(x) ? F.th : F.te, fontSize: isHebrew(x) ? he(size) : size, lineHeight: `${line}px`, fontWeight: 500, whiteSpace: 'pre-line', marginTop: i ? line : 0, textAlign: 'start' }} />
      ))}
      {(m.source || m.chabad) && <div style={{ fontFamily: F.en, fontSize: 26, lineHeight: `${line}px`, color: 'var(--dim)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{[m.source, m.chabad ? 'Courtesy of Chabad.org' : ''].filter(Boolean).join(' · ')}</div>}
    </Roll>
  );
}

function Say({ m, wide }) {
  const n = m.text.length; const room = wide ? 1100 : 520;
  const size = Math.max(32, Math.min(wide ? 64 : 46, Math.round(room / n / 0.52 * (n > 30 ? 2 : 1))));
  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 8, alignItems: wide ? 'center' : 'flex-start', textAlign: wide ? 'center' : 'left' }}>
      <Bidi as="div" text={m.text} style={{ ...face(m.text, size, 800), fontFamily: isHebrew(m.text) ? F.heD : F.enD, lineHeight: 1.14, maxWidth: '100%', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }} />
      {m.sub && <Bidi as="div" text={m.sub} style={{ ...face(m.sub, 29, 500), color: 'var(--dim)', maxWidth: '100%', ...oneLine }} />}
    </div>
  );
}

function Board({ m, p }) {
  const [first, ...rest] = m.rows;
  return (
    <div style={{ display: 'flex', gap: 24, height: '100%' }}>
      <div style={{ width: 150, flex: 'none', alignSelf: 'center' }}>
        <div style={{ fontFamily: F.enD, fontSize: 29, fontWeight: 700, lineHeight: 1.2 }}>{m.title}</div>
        <Bidi as="div" text={m.titleHe} fallback="rtl" style={{ fontFamily: F.he, fontSize: he(27), color: 'var(--dim)', marginTop: 6, textAlign: 'left' }} />
      </div>
      <Roll x gap={12} {...p}>
        <div style={{ flex: 'none', minWidth: 210, borderRadius: 16, background: 'var(--accent)', color: 'var(--onAccent)', padding: '0 28px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
          <span className="tt-num" style={{ fontFamily: F.num, fontSize: 58, fontWeight: 800, lineHeight: 0.95 }}>{first.rank}</span>
          <Bidi text={first.name} style={{ ...face(first.name, 32, 700), whiteSpace: 'nowrap' }} />
          <span className="tt-num" style={{ fontFamily: F.num, fontSize: 28, fontWeight: 700 }}>{first.value}</span>
        </div>
        <div style={{ display: 'grid', gridTemplateRows: 'repeat(3, minmax(0, 1fr))', gridAutoFlow: 'column', gap: '7px 12px' }}>
          {rest.map((r, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12, background: FILL, borderRadius: 12, padding: '0 18px 0 12px', whiteSpace: 'nowrap' }}>
              <span className="tt-num" style={{ fontFamily: F.num, fontSize: 27, fontWeight: 600, color: 'var(--dim)', minWidth: 32, textAlign: 'center' }}>{r.rank}</span>
              <Bidi text={r.name} style={face(r.name, 28, 600)} />
              <span className="tt-num" style={{ fontFamily: F.num, fontSize: 28, fontWeight: 700, color: 'var(--accent)', marginLeft: 'auto', paddingLeft: 14 }}>{r.value}</span>
            </div>
          ))}
        </div>
      </Roll>
    </div>
  );
}

/** Up to 8 photos a turn, the next 8 the turn after (the start moves on each time this box comes up). */
const cursors = new Map();
function Photos({ m, p }) {
  const [list] = useState(() => {
    const n = m.photos.length; const at = (cursors.get(m.albumId) || 0) % n;
    cursors.set(m.albumId, at + 8);
    return Array.from({ length: Math.min(8, n) }, (_, i) => m.photos[(at + i) % n]);
  });
  return (
    <Roll x gap={12} {...p}>
      {list.map((ph, i) => {
        const r = ph.width && ph.height ? Math.max(0.7, Math.min(1.9, ph.width / ph.height)) : 1.5;
        return <img key={i} src={ph.url} alt="" decoding="async" style={{ flex: 'none', height: '100%', width: Math.round(177 * r), objectFit: 'cover', borderRadius: 16, background: ph.dominantColor || FILL }} />;
      })}
    </Roll>
  );
}

const KINDS = { list: List, cards: Cards, hero: Hero, count: Count, hours: Hours, word: Word, text: Text, say: Say, board: Board, photos: Photos };

export default function Tile({ model: m, wide, held, onSeconds }) {
  const Body = KINDS[m.kind];
  if (!Body) return null;
  // what the content is, without the parts that change by themselves: a new sig starts the roll over
  const p = { held, onSeconds, sig: `${wide}|${JSON.stringify(m.rows || m.parts || m.cards || m.photos?.length || '')}` };
  const rolls = ['list', 'text', 'board', 'photos'].includes(m.kind) || (m.kind === 'cards' && m.roll);
  const bare = m.kind === 'photos';
  return (
    <div data-tile={m.kind} style={{ position: 'absolute', inset: 0, boxSizing: 'border-box', borderRadius: 24, background: 'var(--raised)', padding: bare ? 6 : '16px 26px', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      {!bare && m.kind !== 'board' && <Head m={m} />}
      <div style={{ flex: 1, minHeight: 0, minWidth: 0 }}><Body m={m} p={p} wide={wide} /></div>
      {!rolls && <Still onSeconds={onSeconds} />}
    </div>
  );
}

function Still({ onSeconds }) {
  useEffect(() => { onSeconds?.(9); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
