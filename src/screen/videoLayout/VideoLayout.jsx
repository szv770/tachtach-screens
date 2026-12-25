import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BackgroundArt } from '../design/graphics.jsx';
import { useDesign } from '../design/DesignRoot.jsx';
import { playerMode } from '../../shared/videoLayout.js';
import VideoStage from './VideoStage.jsx';
import Tile from './tiles.jsx';
import { DWELL } from './Roll.jsx';

/**
 * The Video layout: rail | big video over a strip of boxes. The video sits in one fixed place in the page and is only ever
 * covered, never moved. `page` is today's full page (SlideCarousel): shown over the video space for a big moment, or all the
 * time while there is no video to show.
 */
const RAIL = 400; const GAP = 18;

/** A box that throws (odd data) disappears; the rest of the screen goes on. */
class Safe extends React.Component {
  constructor(p) { super(p); this.state = { bad: false }; }
  static getDerivedStateFromError() { return { bad: true }; }
  componentDidCatch() { this.props.onSeconds?.(2); }
  render() { return this.state.bad ? null : this.props.children; }
}

function Strip({ frame, items, held, minimal, onFrameSeconds }) {
  const times = useRef(new Map());
  const [tick, setTick] = useState(0);
  const cells = (frame?.cells || []).filter((id) => items[id]);
  const key = `${frame?.id}|${cells.join(',')}`;
  const report = useCallback((id, secs) => { times.current.set(id, { at: Date.now(), secs }); setTick((n) => n + 1); }, []);
  useEffect(() => {
    // after the rotation has reset its own time for this new frame
    const t = setTimeout(() => {
      const left = cells.map((id) => { const x = times.current.get(id); return x ? x.secs - (Date.now() - x.at) / 1000 : 0; });
      onFrameSeconds(Math.min(600, Math.ceil(Math.max(DWELL, ...left))));
      for (const id of [...times.current.keys()]) if (!cells.includes(id)) times.current.delete(id);
    }, 60);
    return () => clearTimeout(t);
  }, [key, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const lone = cells.length === 1;
  return (
    <>
      {cells.map((id, i) => (
        <div key={id} data-cell={i} className={minimal ? 'vl-fade' : 'vl-in'} style={{ position: 'absolute', top: 0, bottom: 0, left: i ? `calc(50% + ${GAP / 2}px)` : 0, width: lone ? '100%' : `calc(50% - ${GAP / 2}px)`, transition: 'none' }}>
          <Safe onSeconds={(s) => report(id, s)}><Tile model={items[id].model} wide={lone} held={held} onSeconds={(s) => report(id, s)} /></Safe>
        </div>
      ))}
    </>
  );
}

const CSS = `
@keyframes vlIn{from{opacity:0;transform:translate3d(0,26px,0)}to{opacity:1;transform:none}}
@keyframes vlFade{from{opacity:0}to{opacity:1}}
.vl-in{animation:vlIn .7s cubic-bezier(.2,.75,.2,1) both}
.vl-fade{animation:vlFade .5s linear both}`;

export default function VideoLayout({ vl, rail, page, banner, slide, pinned, covered, held, side = 'left', fullscreen = false, onRequestDuration }) {
  const { motion } = useDesign();
  const right = side === 'right';
  const onStrip = vl.playing && slide?.type === 'VL_STRIP';
  const bigUp = !onStrip; // a big moment, or no video at all: today's full page fills the big space
  const cover = covered ? 'long' : bigUp ? (slide?.vlBig === 'short' ? 'short' : 'long') : null;
  const mode = playerMode({ kind: vl.kind, covered: cover, sound: vl.sound, keepSound: vl.opts.keepSound });
  // while a big moment covers the strip, keep the last frame underneath, so nothing jumps when it ends
  const last = useRef(null); if (onStrip) last.current = slide;
  const minimal = motion === 'minimal';
  const edge = right ? 'left' : 'right';
  return (
    <div data-layout="video" data-video-playing={vl.playing ? '1' : '0'} style={{ position: 'absolute', inset: 0, overflow: 'hidden', background: 'var(--bg)', color: 'var(--text)', direction: 'ltr' }}>
      <style>{CSS}</style>
      <BackgroundArt width={1600} height={900} />
      <aside data-rail-side={side} style={{ position: 'absolute', top: 0, bottom: 0, [side]: 0, width: RAIL, boxSizing: 'border-box', padding: '40px 30px 30px 38px', zIndex: 1 }}>{rail}</aside>
      <div style={{ position: 'absolute', top: 0, bottom: 0, [side]: RAIL, [edge]: 0, zIndex: 2, display: 'grid', gridTemplateRows: 'minmax(0, 675fr) minmax(225px, 225fr)' }}>
        {vl.playing && (
          <div style={{ position: 'relative', overflow: 'hidden', background: '#000', borderRadius: right ? '0 0 26px 0' : '0 0 0 26px' }}>
            <VideoStage link={vl.link} mode={mode} nonce={vl.nonce} real={vl.real} onFail={vl.onFail} />
            {banner && onStrip && <div data-video-banner="" style={{ position: 'absolute', top: 18, left: 18, right: 18, zIndex: 3, display: 'flex', flexDirection: 'column' }}>{banner}</div>}
          </div>
        )}
        {vl.playing && (
          <div style={{ position: 'relative', margin: `${GAP}px ${right ? 0 : 22}px ${GAP}px ${right ? 22 : 0}px` }}>
            {pinned
              ? <div key="pin" className={minimal ? 'vl-fade' : 'vl-in'} style={{ position: 'absolute', inset: 0 }}><Tile model={pinned} wide held={false} /></div>
              : last.current && <Strip frame={last.current} items={vl.plan?.items || {}} held={held || !onStrip} minimal={minimal} onFrameSeconds={onStrip ? onRequestDuration : () => {}} />}
          </div>
        )}
      </div>
      {bigUp && (
        <div data-big="" style={{
          position: 'absolute', zIndex: 4, top: 0, bottom: 0, background: 'var(--bg)', boxSizing: 'border-box', padding: 40, display: 'flex', flexDirection: 'column', gap: 20,
          ...(fullscreen ? { left: 0, right: 0 } : { [side]: RAIL, [edge]: 0, [right ? 'paddingRight' : 'paddingLeft']: 6 }),
        }}>
          <div className="vl-fade" key={slide?.id || 'page'} style={{ flex: 1, minHeight: 0, display: 'flex', position: 'relative' }}>{page}</div>
          {banner}
        </div>
      )}
    </div>
  );
}
