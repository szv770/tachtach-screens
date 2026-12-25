import React from 'react';
import Clock from '../components/Clock.jsx';
import PinnedNotes from '../components/PinnedNotes.jsx';
import { hebrewDateText, englishDateText, parshaEnglish, WeatherReadout, UpNextCard } from '../components/Rail.jsx';
import { CreditContent, creditShown } from '../components/Credit.jsx';
import { sideNotesLimits } from '../../shared/railNotes.js';
import { F, he, Bidi } from '../design/ui.jsx';
import { isHebrew, plainHebrew } from '../design/time.js';
import { time12 } from '../../shared/stripModels.js';

/**
 * The Video layout's rail: it owns the time (clock, date, now, what's next, the next zmanim, weather now), so no box of the
 * strip repeats any of it. Three styles (settings.videoLayout.rail):
 *   quietday  calm type and the rest of the day (default)   dayline  the same day drawn as a line with dots
 *   quiet     only now and what's next
 * Rows that do not fit wrap into a column that is cut off (never half a row).
 */
const label = (x) => x.name || x.nameHe;
const face = (t, px, w) => (isHebrew(t) ? { fontFamily: F.he, fontSize: he(px), fontWeight: w } : { fontFamily: F.en, fontSize: px, fontWeight: w });
const span = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} hr${m % 60 ? ` ${m % 60} min` : ''}`);

function Dot({ zman, on }) {
  return <i aria-hidden style={{ position: 'absolute', left: -34, top: 8, width: 19, height: 19, boxSizing: 'border-box', borderRadius: zman ? 3 : '50%', transform: zman ? 'rotate(45deg) scale(.8)' : 'none', background: on ? 'var(--accent)' : 'var(--bg)', border: `3px solid ${on || zman ? 'var(--accent)' : 'var(--dim)'}` }} />;
}

function Now({ now, line }) {
  const t = label(now);
  return (
    <div data-rail-now="" style={{ position: 'relative', width: '100%', flex: 'none' }}>
      {line && <Dot on />}
      {!line && <div style={{ fontFamily: F.en, fontSize: 26, fontWeight: 500, color: 'var(--dim)', lineHeight: 1.2 }}>Now</div>}
      <Bidi as="div" text={t} style={{ ...face(t, t.length > 20 ? 32 : 40, 700), lineHeight: 1.12, letterSpacing: '-.01em', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }} />
      <div style={{ height: 8, borderRadius: 4, margin: '12px 0 8px', background: 'color-mix(in srgb, var(--text) 14%, transparent)', overflow: 'hidden' }}>
        <div style={{ width: `${Math.round(Math.max(0.02, Math.min(1, now.fraction)) * 100)}%`, height: '100%', background: 'var(--accent)' }} />
      </div>
      <div className="tt-num" style={{ fontFamily: F.en, fontSize: 26, color: 'var(--dim)', fontWeight: 500 }}>{span(now.left)} left</div>
    </div>
  );
}

export default function VideoRail({ clock, cache = {}, settings = {}, style = 'quietday', line, upNext, notes = [], weather, credit, side = 'left' }) {
  const vis = settings.visibility || {};
  const right = side === 'right';
  const hd = vis.hebrewDate !== false ? hebrewDateText(cache.hebrewDate) : '';
  const parsha = vis.parsha !== false && (cache.parsha?.hebrew || cache.parsha?.name) ? cache.parsha : null;
  const showWeather = settings.weather?.enabled !== false && settings.weather?.showInRail !== false && weather?.current;
  // the loud card already says it: not a second time in the list
  const rows = line.next.filter((x) => !(upNext && !x.zman && x.name === upNext.name && x.at === upNext.startMins));
  const lined = style === 'dayline';
  const lim = sideNotesLimits(settings);
  return (
    <div data-video-rail={style} style={{ display: 'flex', flexDirection: 'column', height: '100%', width: '100%', minHeight: 0, textAlign: 'left' }}>
      <Clock formatted={clock.formatted} ampm={clock.ampm} size={clock.formatted.length > 4 ? 114 : 122} />
      <div style={{ marginTop: 26, flex: 'none' }}>
        {hd && <div className="tt-he" style={{ fontFamily: F.heD, fontSize: he(46), fontWeight: 600, lineHeight: 1.05, whiteSpace: 'nowrap' }}>{hd}</div>}
        <div style={{ fontFamily: F.en, fontSize: 27, color: 'var(--dim)', fontWeight: 500, lineHeight: 1.2, marginTop: hd ? 7 : 0 }}>{englishDateText(clock.time)}</div>
        {parsha && <Bidi as="div" text={parsha.hebrew ? plainHebrew(parsha.hebrew) : parshaEnglish(parsha.name)} style={{ ...face(parsha.hebrew || 'a', 30, 600), lineHeight: 1.2, marginTop: 8 }} />}
      </div>
      <div data-rail-day="" style={{
        position: 'relative', flex: '1 1 0', minHeight: 0, marginTop: 26, paddingLeft: lined ? 34 : 0, display: 'flex', flexFlow: 'column wrap', alignContent: 'flex-start', overflow: 'hidden', rowGap: lined ? 17 : 15,
      }}>
        {lined && <i aria-hidden style={{ position: 'absolute', left: 8, top: 12, bottom: 14, width: 3, borderRadius: 2, background: 'color-mix(in srgb, var(--text) 16%, transparent)' }} />}
        {line.now && <Now now={line.now} line={lined} />}
        {upNext && <div style={{ width: '100%', flex: 'none' }}><UpNextCard item={upNext} /></div>}
        {notes.length > 0 && <div style={{ width: '100%', flex: 'none' }}><PinnedNotes pinned={notes} visibility={vis} align="left" max={Math.min(2, lim.max)} seconds={lim.seconds} /></div>}
        {rows.map((x) => (
          <div key={`${x.at}${x.name}`} data-rail-row="" style={{ position: 'relative', width: '100%', flex: 'none', display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, lineHeight: '34px', color: x.zman ? 'var(--accent)' : 'var(--text)' }}>
            {lined && <Dot zman={x.zman} />}
            <Bidi text={label(x)} style={{ ...face(label(x), 27, 600), minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} />
            <span className="tt-num" style={{ fontFamily: F.num, fontSize: 28, fontWeight: 600, flex: 'none' }}>{time12(x.at)}</span>
          </div>
        ))}
      </div>
      {showWeather && <div style={{ flex: 'none', marginTop: 18 }}><WeatherReadout weather={weather} compact /></div>}
      {creditShown(credit) && <div style={{ flex: 'none', marginTop: 16, maxHeight: 74, overflow: 'hidden' }}><CreditContent credit={credit} spot="corner" align={right ? 'right' : 'left'} maxWidth={320} /></div>}
    </div>
  );
}
