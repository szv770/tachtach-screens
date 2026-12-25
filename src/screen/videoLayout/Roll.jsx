import React, { useLayoutEffect, useRef, useState } from 'react';
import { useFontsKey } from '../components/slides/shiurim/ui.jsx';
import { useDesign } from '../design/DesignRoot.jsx';
import { countWords, scrollSeconds, wpmFor } from '../../shared/longText.js';

export const DWELL = 9; // seconds a box that fits stays before the strip may change
const HOLD = 3.5;       // still at the start (find your place) and at the end (finish the last line)

/**
 * A window on content that may be bigger than its box. It rolls ONCE, slowly, from the first line to the last, and tells the
 * strip how long that takes, so nothing changes before everything was seen. Whole lines only: the window height is a multiple
 * of `line`. After the end it fades back to the start (a small box stays for a second turn). Motion 'minimal': pages, no gliding.
 */
export default function Roll({ x = false, line = 0, words = '', gap = 14, held, onSeconds, sig, children, style }) {
  const box = useRef(null); const inner = useRef(null); const anim = useRef(null);
  const { motion, longText } = useDesign();
  const fonts = useFontsKey();
  const [h, setH] = useState(null);
  const still = motion === 'minimal';
  const report = useRef(onSeconds); report.current = onSeconds;
  useLayoutEffect(() => {
    const o = box.current; const n = inner.current;
    if (!o || !n) return undefined;
    const avail = o.parentElement.clientHeight;
    const view = x ? o.clientWidth : line ? Math.max(line, Math.floor((avail + 2) / line) * line) : avail;
    if (!x) setH(view);
    const size = x ? n.scrollWidth : n.scrollHeight;
    const d = Math.round(size - view);
    if (d < 4) { report.current?.(DWELL); return undefined; }
    const step = x ? view * 0.8 : line ? Math.max(line, view) : view;
    const secs = still ? Math.ceil(d / step) * 6
      : words ? scrollSeconds({ words: countWords(words), distance: d, contentH: size, wpm: wpmFor(longText.speed, words) }) : d / (x ? 58 : 20);
    const total = secs + HOLD * 2;
    const to = (v) => (x ? `translate3d(${-v}px,0,0)` : `translate3d(0,${-v}px,0)`);
    const frames = still
      ? Array.from({ length: Math.ceil(d / step) + 1 }, (_, i, a) => ({ transform: to(Math.min(d, i * step)), offset: i / a.length, easing: 'step-end' })).concat({ transform: to(d), offset: 1 })
      : [{ transform: to(0), offset: 0 }, { transform: to(0), offset: HOLD / total }, { transform: to(d), offset: 1 - HOLD / total }, { transform: to(d), offset: 1 }];
    const a = n.animate(frames, { duration: total * 1000, fill: 'forwards' });
    anim.current = a;
    a.onfinish = () => { a.cancel(); n.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 600 }); };
    report.current?.(total);
    return () => { a.onfinish = null; a.cancel(); anim.current = null; };
  }, [sig, fonts, still, longText.speed, x, line]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const a = anim.current; if (!a || a.playState === 'finished' || a.playState === 'idle') return;
    if (held) a.pause(); else a.play();
  }, [held]);
  return (
    <div data-roll={x ? 'x' : 'y'} ref={box} style={{ overflow: 'hidden', minWidth: 0, width: '100%', height: x ? '100%' : h ?? '100%', ...style }}>
      <div ref={inner} style={x ? { display: 'flex', gap, height: '100%', width: 'max-content' } : undefined}>{children}</div>
    </div>
  );
}
