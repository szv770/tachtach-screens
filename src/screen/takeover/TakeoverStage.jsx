import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useDesign } from '../design/DesignRoot.jsx';
import { styleOf } from '../design/announceStyles.js';
import { renderStyleId, effectiveAnimation } from '../../shared/takeoverStyles.js';
import { modelFor, stageLayout } from '../../shared/takeoverModel.js';
import { layoutOf } from '../../shared/announcements.js';
import { editRoot } from '../previewEdit/tags.js';
import { renderArt } from './art.js';
import { LAYOUT_HTML } from './layouts.js';
import { countdownText } from '../../shared/quickCountdown.js';
import { serverNow } from '../../shared/serverClock.js';
import { fitAll, splitLively, showPage, DEFAULT_PAGE_SECONDS } from './fit.js';
import { ensureTakeoverCss } from './css.js';
import { announceFontVars } from '../../shared/fontRoles.js';
import { readerMode } from '../../shared/longText.js';
import { ensureReaderCss, prefersReducedMotion } from '../design/reader.js';
import { isLetterhead } from '../../shared/letterhead.js';
import LetterSheet from './letterhead/LetterSheet.jsx';

/**
 * One takeover "stage" at a virtual W x H canvas (round-3b design,
 * docs/design/2026-10-14-takeovers-r3/). The kiosk full-screen takeover renders
 * it at the real canvas size; rotation slides and the admin picker render it
 * at the design size and scale it with CSS (StageBox below).
 *
 * The art (static SVG layers with entrance + ambient CSS animation) and the
 * layout text are HTML strings set once per content change; fitting is a
 * one-shot measurement (fit.js), never per frame. The clock text is React so
 * it can tick without touching the animated DOM.
 */

const PAGE_SECONDS = DEFAULT_PAGE_SECONDS;
export { PAGE_SECONDS };

function clockText(clock) {
  if (clock?.formatted) return `${clock.formatted} ${clock.ampm || ''}`.trim();
  const d = new Date(); const h = d.getHours();
  return `${h % 12 === 0 ? 12 : h % 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

export function TakeoverStage({ item, w, h, clock, showClock = true, entrance = true, onPages, onReader, onLetter, animation, fonts, page: forcedPage, readerLoop = false }) {
  ensureTakeoverCss();
  ensureReaderCss();
  const { light, motion, announceFonts, longText } = useDesign();
  // Message & takeover font style (settings.announceFonts): role vars on the stage root.
  const fontPreset = fonts || announceFonts;
  const fontVars = useMemo(() => announceFontVars(fontPreset), [fontPreset]);
  const rootRef = useRef(null);
  const style = renderStyleId(item.look?.style);
  const S = styleOf(style);
  const layout = stageLayout(layoutOf(item));
  const lhSheet = isLetterhead(item); // the typed-sheet look of the Letter layout draws itself (letterhead/LetterSheet.jsx)
  const { anim, lively } = effectiveAnimation(animation ?? item.look?.animation, motion);
  // Long sicha / letter text: one slow AutoScroll (default) or pages (Minimal motion, Animation entrance/off,
  // settings.longText = pages, reduced motion, the admin's page-by-page preview). Rules: src/shared/longText.js.
  const scrolling = readerMode({ mode: longText?.mode, motion, anim, forcedPage: forcedPage != null, reduced: prefersReducedMotion() }) === 'scroll';
  const readerRef = useRef(null);
  readerRef.current = { scroll: scrolling, loop: readerLoop, speed: longText?.speed || 'normal' };
  const onReaderRef = useRef(onReader); onReaderRef.current = onReader;

  const key = JSON.stringify([item.content, layout, item.look?.maxFontPx]);
  const built = useMemo(() => {
    const r = renderArt(style, S, w, h, light);
    const m = modelFor(item, layout);
    return { r, html: lhSheet ? '' : LAYOUT_HTML[layout](m, item) };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, style, w, h, light, fontPreset, lhSheet, JSON.stringify(item.look?.letter)]);

  // The entrance plays once on mount (not on every keystroke in the admin preview).
  const [enterNow, setEnterNow] = useState(entrance && anim !== 'off');
  useEffect(() => {
    if (!enterNow) return undefined;
    const t = setTimeout(() => setEnterNow(false), 1600);
    return () => clearTimeout(t);
  }, [enterNow]);

  const enterRef = useRef(enterNow); enterRef.current = enterNow;
  const pageRef = useRef(0);
  if (forcedPage != null) pageRef.current = forcedPage; // the admin's page-by-page preview picks the page itself
  const [pages, setPages] = useState(1);
  const onPagesRef = useRef(onPages); onPagesRef.current = onPages;

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    let alive = true;
    const run = () => {
      if (!alive || lhSheet) return;
      const res = fitAll(root, { page: pageRef.current, ...readerRef.current });
      setPages(res.pages);
      onPagesRef.current?.(res.pages);
      onReaderRef.current?.(res.scroll);
      if (enterRef.current) splitLively(root);
    };
    run();
    let raf = 0;
    const refit = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(run); };
    document.fonts?.ready?.then(refit).catch(() => {});
    document.fonts?.addEventListener?.('loadingdone', refit);
    return () => { alive = false; cancelAnimationFrame(raf); document.fonts?.removeEventListener?.('loadingdone', refit); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [built, scrolling, longText?.speed, readerLoop, lhSheet]);

  // Quick-time "starts in ..." line: filled in place once a second (text only; the box height is fixed, digits are tabular).
  useEffect(() => {
    const els = rootRef.current ? [...rootRef.current.querySelectorAll('.cd[data-cd]')] : [];
    if (!els.length) return undefined;
    const tick = () => { const now = new Date(serverNow()); els.forEach((el) => { el.textContent = countdownText(+el.dataset.cd, now, el.dataset.he === '1'); }); };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [built]);

  // Long sicha / letter text steps through its pages at a fixed reading size.
  useEffect(() => {
    if (forcedPage != null) { showPage(rootRef.current, Math.min(forcedPage, Math.max(0, pages - 1))); return undefined; }
    if (pages < 2) return undefined;
    const id = setInterval(() => {
      pageRef.current = (pageRef.current + 1) % pages;
      showPage(rootRef.current, pageRef.current);
    }, PAGE_SECONDS * 1000);
    return () => clearInterval(id);
  }, [pages, forcedPage]);

  const { r } = built;
  const ent = motion === 'lively' ? 'lively' : S.ent;
  const livelyCls = lively || S.ent === 'lively';
  const bw = w - r.L - r.R;
  const cls = ['stage', `st-${style}`, r.align, `mo-${ent}`, bw < 1000 ? 'narrow' : '', r.port ? 'port' : '', enterNow ? 'enter' : '', livelyCls ? 'x-lively' : '', `anim-${anim}`, light ? 'light' : ''].filter(Boolean).join(' ');
  const ch = { top: 34, side: 56, bottom: 34, ...(S.chrome || {}) };
  const pos = (p) => ({ tl: { top: ch.top, left: ch.side }, tr: { top: ch.top, right: ch.side }, bl: { bottom: ch.bottom, left: ch.side }, br: { bottom: ch.bottom, right: ch.side } }[p]);
  const showBh = (S.bh || 'tr') !== 'none';
  // the letter sheet is a page of its own: nearly the whole stage whatever the style's text box is (clock / ב״ה stay above it)
  // in a rotation slide (no stage clock) the sheet IS the page: it fills the whole panel, so paper never sits on a same-coloured card; a full-screen takeover keeps a margin + shadow
  const flush = lhSheet && !showClock;
  const sheetBox = flush ? { L: 0, T: 0, B: 0 } : w < h ? { L: 28, T: 72, B: 28 } : { L: 56, T: 70, B: 30 };

  return (
    <div
      ref={rootRef} className="tkr" style={{ width: w, height: h, ...fontVars }}
      data-style={style} data-fonts={fontPreset} data-layout={layout} data-anim={anim}
      data-box={JSON.stringify(r.box)} data-art={JSON.stringify(r.artRects)} {...editRoot(item)}
    >
      <div className={cls} style={{ width: w, height: h }}>
        {/* the sheet is a page of its own: the style's decorative art is drawn around ITS text box and peeked out behind the bigger sheet, so a letterhead keeps only the style's colours */}
        {!lhSheet && <div className="art stage-in" dangerouslySetInnerHTML={{ __html: r.art }} />}
        {showClock && <div className="chrome num" style={pos(S.clock || 'tl')}>{clockText(clock)}</div>}
        {showBh && !flush && <div className="chrome bh" style={pos(S.bh || 'tr')}>{'ב״ה'}</div>}
        {lhSheet ? (
          <div className="box" style={{ left: sheetBox.L, right: sheetBox.L, top: sheetBox.T, bottom: sheetBox.B }}>
            <LetterSheet
              item={item} w={w - 2 * sheetBox.L} h={h - sheetBox.T - sheetBox.B} anim={entrance ? anim : 'off'} loop={readerLoop} speed={longText?.speed || 'normal'}
              flush={flush} still={prefersReducedMotion() || motion === 'minimal' && anim !== 'full'} forcedPage={forcedPage} onDuration={onLetter} onPages={onPages}
            />
          </div>
        ) : (
          <div className="box" style={{ left: r.L, right: r.R, top: r.Tp, bottom: r.B }} dangerouslySetInnerHTML={{ __html: built.html }} />
        )}
      </div>
    </div>
  );
}

/**
 * Size of the virtual canvas for a box of pw x ph layout px: landscape boxes
 * use the 1600 design width (height follows the box's aspect, 800..1400 so
 * 16:10 and squarer panels keep working), tall boxes the 900 portrait width.
 */
export function virtualSize(pw, ph) {
  if (ph > pw * 1.15) return { w: 900, h: Math.min(1700, Math.max(1000, Math.round(900 * ph / pw))) };
  return { w: 1600, h: Math.min(1400, Math.max(800, Math.round(1600 * ph / pw))) };
}

/**
 * Fills its (positioned) parent: measures it and renders the stage either 1:1
 * (`mode="canvas"`, full-screen takeover on the kiosk canvas) or at the design
 * size scaled down to the box (`mode="fit"`, slides and thumbnails).
 */
export function StageBox({ item, mode = 'fit', fixedSize, radius = 0, style, ...rest }) {
  const boxRef = useRef(null);
  const [size, setSize] = useState(fixedSize ? { pw: fixedSize[0], ph: fixedSize[1] } : null);
  useLayoutEffect(() => {
    if (fixedSize) return undefined;
    const el = boxRef.current;
    const measure = () => setSize((prev) => {
      const pw = el.clientWidth, ph = el.clientHeight;
      return prev && prev.pw === pw && prev.ph === ph ? prev : { pw, ph };
    });
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [fixedSize]);

  let inner = null;
  if (size && size.pw > 0 && size.ph > 0) {
    if (mode === 'canvas') {
      inner = <TakeoverStage item={item} w={Math.floor(size.pw)} h={Math.floor(size.ph)} {...rest} />;
    } else {
      const v = virtualSize(size.pw, size.ph);
      const k = size.pw / v.w;
      inner = (
        <div style={{ width: v.w, height: v.h, transform: `scale(${k})`, transformOrigin: 'top left' }}>
          <TakeoverStage item={item} w={v.w} h={v.h} {...rest} />
        </div>
      );
    }
  }
  return (
    <div ref={boxRef} style={{ position: 'absolute', inset: 0, overflow: 'hidden', borderRadius: radius, ...style }}>
      {inner}
    </div>
  );
}
