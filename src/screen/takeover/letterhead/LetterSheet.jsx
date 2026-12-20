import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { modelLetterhead, planWithin, packPages, effectiveSpeed, SPEED_MUL, HOLD_MUL, TYPING } from '../../../shared/letterhead.js';
import { wpmFor } from '../../../shared/longText.js';
import { ensureLetterheadCss } from './css.js';
import { editRoot, editField } from '../../previewEdit/tags.js';
import sigRebbe from './rebbe-signature.png';

/**
 * The Letterhead look of the Letter layout (src/shared/letterhead.js has the rules).
 *
 * Two layout passes (before paint), then one timeline:
 *   1. header lines: the date block and the addressee wrap into visual lines at their real widths;
 *   2. body: the largest typewriter size at which the WHOLE letter fits the body box (floor 28 design px);
 *      a longer letter keeps the floor size and is packed into pages (next lines, never a scroll);
 *   3. timeline: ONE plan (planTimeline) -> Web Animations on a handful of elements (transform, opacity,
 *      clip-path only): the sheet lands, the letterhead inks in, every line is typed with a caret, a marker
 *      follows the typing and then reads along, pages clear and the next lines type, the signature writes on,
 *      the postmark slams. A takeover loops the whole thing. Still mode (Animation = Off, Minimal motion,
 *      reduced motion, the admin's page preview) draws the finished page and steps through pages on a timer.
 */

const SIGNATURES = { rebbe: sigRebbe };
const COMPACT = [1, 0.84, 0.72];
const HIDE = (rtl) => (rtl ? 'inset(0 0 0 100%)' : 'inset(0 100% 0 0)');
const SHOW = 'inset(0 0 0 0)';
const EASE_OUT = 'cubic-bezier(.16,1,.3,1)';

/** Tiny keyframe builder: `at` holds then jumps, `ramp` moves over the segment, offsets are seconds / total. */
function seq(init) {
  const f = [{ t: 0, ...init }];
  let cur = init;
  const api = {
    f,
    at(t, props) { const last = f[f.length - 1]; const tt = Math.max(last.t, t); f.push({ ...cur, t: Math.max(last.t, tt - 0.001) }); f.push({ ...props, t: tt }); cur = props; return api; },
    ramp(t, props, easing) { const last = f[f.length - 1]; if (easing) last.easing = easing; f.push({ ...props, t: Math.max(last.t, t) }); cur = props; return api; },
  };
  return api;
}

function run(list, el, s, total, loop) {
  if (!el || !s) return;
  const frames = s.f.map(({ t, ...rest }) => ({ ...rest, offset: Math.min(1, Math.max(0, t / total)) }));
  if (frames[frames.length - 1].offset < 1) { const { easing, ...last } = frames[frames.length - 1]; void easing; frames.push({ ...last, offset: 1 }); }
  try {
    list.push(el.animate(frames, { duration: total * 1000, iterations: loop ? Infinity : 1, fill: 'both', easing: 'linear' }));
  } catch { /* an engine without a property: the finished page just shows */ }
}

/**
 * Visual lines of each text at `fs` px in a box `W` px wide, measured in the hidden `meas` element. A single word wider than the
 * line (a long web address) is split into pieces so it wraps instead of running off the sheet (the pieces are joined with no space).
 */
function breakLines(meas, texts, fs, W) {
  meas.style.fontSize = fs + 'px';
  meas.style.width = W + 'px';
  const build = (tokenLists) => {
    meas.replaceChildren();
    return tokenLists.map((tokens) => {
      const p = document.createElement('p');
      const spans = tokens.map((tk) => {
        const s = document.createElement('span'); s.textContent = tk.t; p.appendChild(s);
        p.appendChild(document.createTextNode(tk.glue ? '\u200b' : ' ')); // a zero-width break between the pieces of a split word
        return s;
      });
      meas.appendChild(p);
      return spans;
    });
  };
  let lists = texts.map((text) => String(text).split(/\s+/).filter(Boolean).map((t) => ({ t, glue: false })));
  let spansByPara = build(lists);
  const scale = (meas.getBoundingClientRect().width / (meas.offsetWidth || 1)) || 1; // the slide is scaled: rects are screen px, widths here are layout px
  let split = false;
  lists = lists.map((tokens, pi) => {
    const out = [];
    tokens.forEach((tk, i) => {
      const span = spansByPara[pi][i];
      const rects = span.getClientRects();
      const natural = ([...rects].reduce((n, r) => n + r.width, 0) / scale) || span.offsetWidth;
      if (rects.length > 1 && tk.t.length > 4 && span.firstChild) {
        // the browser already wrapped this one word (at a / or -): take its own break points, character by character
        const range = document.createRange(); const node = span.firstChild; const pieces = []; let top = null; let cur = '';
        for (let k = 0; k < node.length; k++) {
          range.setStart(node, k); range.setEnd(node, k + 1);
          const r = range.getClientRects()[0]; const t = r ? r.top : top;
          if (top === null || (t !== null && Math.abs(t - top) < 3)) { cur += node.data[k]; if (top === null) top = t; } else { pieces.push(cur); cur = node.data[k]; top = t; }
        }
        if (cur) pieces.push(cur);
        // a piece between two break points can still be wider than the line (a long run with no - or /): cut it by width too
        const charW = natural / Math.max(1, tk.t.length); const fit = Math.max(2, Math.floor((W - 8) / Math.max(1, charW)));
        const flat = pieces.flatMap((pc) => (pc.length > fit ? pc.match(new RegExp(`.{1,${fit}}`, 'gs')) : [pc]));
        flat.forEach((pc, k) => out.push({ t: pc, glue: k < flat.length - 1 }));
        split = true;
      } else if (natural > W - 2 && tk.t.length > 4) {
        // a word with no break point that is still wider than the line: cut it into pieces by width
        const per = Math.max(2, Math.floor((tk.t.length * (W - 8)) / natural) - 1);
        for (let k = 0; k < tk.t.length; k += per) out.push({ t: tk.t.slice(k, k + per), glue: k + per < tk.t.length });
        split = true;
      } else out.push(tk);
    });
    return out;
  });
  if (split) spansByPara = build(lists);
  return lists.map((tokens, pi) => {
    const lines = []; let cur = '', top = null;
    tokens.forEach((tk, i) => {
      const t = spansByPara[pi][i].offsetTop;
      if (top === null || Math.abs(t - top) < 3) { cur += (cur && !tokens[i - 1]?.glue ? ' ' : '') + tk.t; if (top === null) top = t; } else { lines.push(cur); cur = tk.t; top = t; }
    });
    if (cur) lines.push(cur);
    return lines;
  });
}

const Tl = ({ text, h, c }) => (
  <span className="ty" {...(h != null ? { 'data-h': h } : {})} {...(c ? { 'data-c': '1' } : {})}><span className="tx">{text}</span><i className="cr" /></span>
);

function Postmark({ top, bottom }) {
  return (
    <svg className="stamp" viewBox="0 0 140 88" aria-hidden="true">
      <defs>
        <path id="lh-arc-t" d="M 15 44 A 32 32 0 0 1 79 44" />
      </defs>
      <g fill="none" stroke="var(--stamp)" strokeWidth="2" opacity=".9">
        <circle cx="47" cy="44" r="40" />
        <circle cx="47" cy="44" r="24" strokeWidth="1.4" />
        <path d="M 86 26 q 8 -5 16 0 t 16 0 t 16 0" strokeWidth="2.2" />
        <path d="M 86 38 q 8 -5 16 0 t 16 0 t 16 0" strokeWidth="2.2" />
        <path d="M 86 50 q 8 -5 16 0 t 16 0 t 16 0" strokeWidth="2.2" />
        <path d="M 86 62 q 8 -5 16 0 t 16 0 t 16 0" strokeWidth="2.2" />
      </g>
      <text fontSize="7.6" textAnchor="middle" letterSpacing=".3"><textPath href="#lh-arc-t" startOffset="50%">{top}</textPath></text>
      {bottom ? <text fontSize="6.4" textAnchor="middle" x="47" y="46.5">{bottom}</text> : null}
    </svg>
  );
}

export default function LetterSheet({ item, w, h, anim = 'full', loop = false, speed = 'normal', flush = false, still = false, forcedPage = null, onDuration, onPages }) {
  ensureLetterheadCss();
  // compare by CONTENT, not identity: a parent that re-renders (the clock ticks) must never restart the typing
  const mKey = JSON.stringify([item.content?.letter, item.look?.letter]);
  const m = useMemo(() => modelLetterhead(item), [mKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const port = w < h;
  const k = Math.max(0.5, Math.min(1.7, port ? Math.min(w / 800, h / 1300) : Math.min(w / 1480, h / 760)));
  const faceScale = m.rtl ? 1.2 : m.serif ? 1.1 : 1;
  const stillMode = still || anim === 'off' || forcedPage != null;

  const rootRef = useRef(null), sheetRef = useRef(null), bodyRef = useRef(null), measRef = useRef(null);
  const [ft, setFt] = useState(0);
  const [hl, setHl] = useState(null);     // wrapped header lines { date:[], to:[], greet:[] }
  const [lay, setLay] = useState(null);   // { fs, lh, pages }
  const [cur, setCur] = useState(0);      // page shown in still mode
  const [cl, setCl] = useState(0);        // compact level: 0 normal, 1 and 2 tighten the header / footer before the body paginates
  const c = COMPACT[cl];
  const dimsKey = `${Math.round(w)}x${Math.round(h)}`;

  // fonts arriving change every width: measure again
  useEffect(() => {
    let alive = true;
    const bump = () => { if (alive) setFt((n) => n + 1); };
    document.fonts?.ready?.then(bump).catch(() => {});
    document.fonts?.addEventListener?.('loadingdone', bump);
    return () => { alive = false; document.fonts?.removeEventListener?.('loadingdone', bump); };
  }, []);

  useLayoutEffect(() => { setCl(0); }, [m, k, dimsKey]);

  // pass 1: wrap the header lines at their real widths
  useLayoutEffect(() => {
    const meas = measRef.current, sheet = sheetRef.current;
    if (!meas || !sheet) return;
    const cs = getComputedStyle(sheet);
    const inner = sheet.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const gap = 40 * k * c;
    const dtW = port ? inner : Math.round(inner * 0.4);
    const toW = port ? inner : Math.max(200, inner - dtW - gap);
    const head = (texts, fs, W) => (texts.length ? breakLines(meas, texts, fs, W).flat() : []);
    const date = head(m.date, 25 * k * c, dtW);
    const next = { date, to: head(m.to, 25 * k * c, toW), greet: head(m.sal ? [m.sal] : [], 27 * k * c, inner) };
    setHl((p) => (p && JSON.stringify(p) === JSON.stringify(next) ? p : next));
  }, [m, k, c, port, dimsKey, ft]);

  // pass 2: the biggest typewriter size that fits the whole body, else the floor size in pages
  useLayoutEffect(() => {
    const body = bodyRef.current, meas = measRef.current;
    if (!body || !meas || !hl) return;
    const W = body.clientWidth, H = body.clientHeight;
    if (W < 60 || H < 30) return;
    const lo = Math.round((cl ? 27 : 28) * k * faceScale), hi = Math.round(40 * k * faceScale);
    const words = m.body.join(' ').split(/\s+/).filter(Boolean).length;
    const attempt = (fs) => {
      const paras = breakLines(meas, m.body, fs, W);
      const lh = fs * 1.42;
      const n = paras.reduce((a, p) => a + p.length, 0);
      return { fs, lh, paras, fits: (n + 0.5 * Math.max(0, paras.length - 1)) * lh <= H + 1 };
    };
    let best = null;
    if (words <= 260) { for (let fs = hi; fs >= lo; fs -= 2) { const a = attempt(fs); if (a.fits) { best = a; break; } } }
    if (!best) best = attempt(lo);
    // does not fit whole: tighten the header and footer first (re-measures), paginate only at the tightest level
    if (!best.fits && cl < COMPACT.length - 1) { setCl(cl + 1); return; }
    const pages = best.fits ? [{ paras: best.paras, words }] : packPages(best.paras, H / best.lh - 1, 0.5);
    const next = { fs: best.fs, lh: best.lh, pages };
    setLay((p) => (p && JSON.stringify(p) === JSON.stringify(next) ? p : next));
  }, [m, k, faceScale, hl, cl, dimsKey, ft]);

  const pageCount = lay ? lay.pages.length : 1;
  useEffect(() => { if (forcedPage != null) onPages?.(pageCount); }, [forcedPage, pageCount]); // eslint-disable-line react-hooks/exhaustive-deps

  // Safety net: a line that is still wider than its box (a long web address, a long closing) is shrunk to fit, so nothing runs off the sheet.
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || !lay) return;
    for (const tx of root.querySelectorAll('.pg .tx, .meta .tx, .greet .tx')) {
      tx.style.fontSize = '';
      const box = tx.parentElement?.clientWidth || 0;
      const w = tx.offsetWidth;
      if (box > 40 && w > box + 1) tx.style.fontSize = `${Math.max(8, (parseFloat(getComputedStyle(tx).fontSize) * (box - 2)) / w).toFixed(2)}px`;
    }
  }, [lay, hl, ft, dimsKey]);

  // still mode: finished page, next lines on a timer
  const spd = effectiveSpeed(m.speed, speed); // this letter's own speed, else the screen's reading speed
  const wpm = wpmFor(spd, m.rtl ? 'he' : 'en');
  useEffect(() => {
    if (!stillMode || !lay) return undefined;
    if (forcedPage != null) { setCur(Math.min(forcedPage, pageCount - 1)); return undefined; }
    const per = lay.pages.map((p) => Math.max(8, ((p.words * 60) / wpm) * (HOLD_MUL[m.hold] || 1) + 2));
    onDuration?.(per.reduce((a, b) => a + b, 0) + 2);
    if (pageCount < 2) { setCur(0); return undefined; }
    let i = 0, id;
    const tick = () => { id = setTimeout(() => { i = (i + 1) % pageCount; setCur(i); tick(); }, per[i] * 1000); };
    setCur(0); tick();
    return () => clearTimeout(id);
  }, [stillMode, lay, forcedPage, wpm]); // eslint-disable-line react-hooks/exhaustive-deps

  // the timeline
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || !lay || stillMode) return undefined;
    const full = anim === 'full';
    const anims = [];
    const q = (sel) => [...root.querySelectorAll(sel)];
    const heads = q('.ty[data-h]').sort((a, b) => +a.dataset.h - +b.dataset.h);
    const pgEls = q('.pg');
    const closeEl = root.querySelector('.ty[data-c]');
    const sigEl = root.querySelector('.sig'), stampEl = root.querySelector('.stamp'), mailEl = root.querySelector('.mail');
    const len = (el) => (el.querySelector('.tx')?.textContent || '').length;

    // a very long letter is typed and held faster until it fits MAX_AUTO_SECONDS (nothing is ever cut)
    const { plan } = planWithin({
      headLines: heads.map(len),
      pages: lay.pages.map((p, i) => ({ lines: [...pgEls[i].querySelectorAll('.ty')].map(len), words: p.words })),
      wpm, typeMul: SPEED_MUL[spd], holdMul: HOLD_MUL[m.hold] || 1, hasClose: !!closeEl, closeChars: closeEl ? len(closeEl) : 0, hasSig: !!sigEl, hasStamp: !!stampEl, hasMailed: !!mailEl, loop,
    });
    const T = plan.total;
    const noCaret = pgEls.reduce((n, p) => n + p.querySelectorAll('.ty').length, 0) > 150;
    const mono = !m.serif;
    const rtl = m.rtl;

    const typeLine = (el, s, e) => {
      const tx = el.querySelector('.tx'), cr = el.querySelector('.cr');
      const n = Math.max(1, len(el));
      const easing = mono ? `steps(${n}, end)` : 'linear';
      run(anims, tx, seq({ clipPath: HIDE(rtl) }).at(s, { clipPath: HIDE(rtl) }).ramp(e, { clipPath: SHOW }, easing), T, loop);
      if (noCaret) return; // hundreds of lines: no per-line caret (it would double the animations)
      const x0 = tx.offsetLeft, W = tx.offsetWidth;
      const a = rtl ? x0 + W : x0, b = rtl ? x0 : x0 + W;
      const tr = (x) => `translateX(${Math.round(x)}px)`;
      run(anims, cr, seq({ opacity: 0, transform: tr(a) }).at(s, { opacity: 1, transform: tr(a) }).ramp(e, { opacity: 1, transform: tr(b) }, easing).at(e + 0.4, { opacity: 0, transform: tr(b) }), T, loop);
    };

    // the sheet lands
    const sheet = sheetRef.current;
    run(anims, sheet, seq({ transform: 'translate3d(0,90px,0) rotateX(10deg) rotate(-1.6deg) scale(.95)' }).ramp(1.05, { transform: 'translate3d(0,0,0) rotateX(0deg) rotate(0deg) scale(1)' }, 'cubic-bezier(.18,.9,.2,1.07)'), T, loop);
    const fade = seq({ opacity: 0 }).ramp(0.4, { opacity: 1 }, 'ease-out');
    if (loop) fade.at(T - TYPING.loopFade, { opacity: 1 }).ramp(T, { opacity: 0 }, 'ease-in');
    run(anims, sheet, fade, T, loop);
    if (full) run(anims, root.querySelector('.cam'), seq({ transform: 'scale(1)' }).ramp(T, { transform: 'scale(1.022)' }, 'linear'), T, loop);

    // the letterhead inks in
    const ink = (el, d, from, to) => run(anims, el, seq({ opacity: 0, transform: from }).at(d, { opacity: 0, transform: from }).ramp(d + 0.95, { opacity: 1, transform: to }, EASE_OUT), T, loop);
    ink(root.querySelector('.hb.en'), 0.5, 'translateX(-52px)', 'translateX(0px)');
    ink(root.querySelector('.hb.he'), 0.7, 'translateX(52px)', 'translateX(0px)');
    run(anims, root.querySelector('.rule'), seq({ transform: 'scaleX(0)' }).at(0.95, { transform: 'scaleX(0)' }).ramp(1.8, { transform: 'scaleX(1)' }, EASE_OUT), T, loop);

    // header lines, then the body lines
    heads.forEach((el, i) => typeLine(el, plan.headT[i].s, plan.headT[i].e));
    plan.pages.forEach((p, pi) => {
      const pg = pgEls[pi];
      const o = seq({ opacity: 0 }).at(p.start, { opacity: 1 });
      if (!p.last || loop) o.at(p.fadeAt - (loop && p.last ? TYPING.loopFade : 0), { opacity: 1 }).ramp(p.fadeAt + 0.35 - (loop && p.last ? TYPING.loopFade : 0), { opacity: 0 }, 'ease-in');
      run(anims, pg, o, T, loop);
      [...pg.querySelectorAll('.ty')].forEach((el, i) => typeLine(el, p.lineT[i].s, p.lineT[i].e));
    });

    // the marker: follows the typing, then reads along
    const band = root.querySelector('.band');
    if (band && full) {
      const b = seq({ opacity: 0, transform: 'translateY(0px)' });
      const P = (y, o = 1) => ({ opacity: o, transform: `translateY(${Math.round(y)}px)` });
      plan.pages.forEach((p, pi) => {
        const lines = [...pgEls[pi].querySelectorAll('.ty')];
        if (!lines.length) return;
        const tops = lines.map((l) => l.offsetTop);
        b.at(p.lineT[0].s, P(tops[0]));
        lines.forEach((_, i) => { if (i > 0) b.at(p.lineT[i].s - 0.01, P(tops[i - 1])).ramp(p.lineT[i].s + 0.1, P(tops[i]), 'ease-out'); });
        const span = p.end - p.typedEnd - 1.4;
        if (span >= 2 && lines.length > 1) {
          const dwell = span / lines.length;
          let t = p.typedEnd + 0.5;
          lines.forEach((_, j) => { b.ramp(t + 0.22, P(tops[j]), 'ease-in-out'); t += dwell; b.at(t, P(tops[j])); });
        }
        b.at(p.end - (p.last ? 0.9 : 0.4), P(tops[tops.length - 1])).ramp(p.end - (p.last ? 0.5 : 0.05), P(tops[tops.length - 1], 0), 'ease-in');
      });
      run(anims, band, b, T, loop);
    }

    // closing, signature, postmark, mailing block, page numbers
    if (closeEl && plan.closeT) typeLine(closeEl, plan.closeT.s, plan.closeT.e);
    if (sigEl && plan.sigT) run(anims, sigEl, seq({ opacity: 0, clipPath: HIDE(false) }).at(plan.sigT.s, { opacity: 1, clipPath: HIDE(false) }).ramp(plan.sigT.e, { opacity: 1, clipPath: SHOW }, 'cubic-bezier(.45,.05,.4,1)'), T, loop);
    if (stampEl && plan.stampT) {
      const s = plan.stampT.s;
      run(anims, stampEl, seq({ opacity: 0, transform: 'scale(1.9) rotate(-16deg)' }).at(s, { opacity: 0, transform: 'scale(1.9) rotate(-16deg)' }).ramp(s + TYPING.stamp, { opacity: 0.9, transform: 'scale(1) rotate(-6deg)' }, 'cubic-bezier(.2,.9,.3,1.25)'), T, loop);
      if (full) {
        const th = seq({ transform: 'translateY(0px)' }).at(s + TYPING.stamp - 0.05, { transform: 'translateY(0px)' }).ramp(s + TYPING.stamp + 0.04, { transform: 'translateY(6px)' }, 'ease-out').ramp(s + TYPING.stamp + 0.5, { transform: 'translateY(0px)' }, EASE_OUT);
        run(anims, root.querySelector('.thud'), th, T, loop);
      }
    }
    if (mailEl && plan.mailedT) run(anims, mailEl, seq({ opacity: 0, transform: 'translateY(16px)' }).at(plan.mailedT.s, { opacity: 0, transform: 'translateY(16px)' }).ramp(plan.mailedT.e, { opacity: 1, transform: 'translateY(0px)' }, EASE_OUT), T, loop);
    q('.pn').forEach((el, i) => {
      const p = plan.pages[i];
      const o = seq({ opacity: 0 }).at(p.start, { opacity: 1 });
      if (!p.last || loop) o.at(p.fadeAt, { opacity: 1 }).ramp(p.fadeAt + 0.3, { opacity: 0 }, 'ease-in');
      run(anims, el, o, T, loop);
    });

    onDuration?.(T);
    return () => anims.forEach((a) => { try { a.cancel(); } catch { /* gone */ } });
  }, [lay, stillMode, anim, loop, wpm, spd, m]); // eslint-disable-line react-hooks/exhaustive-deps

  const sig = m.sigImg ? SIGNATURES[m.sigImg] : null;
  const showEnd = !!(m.close || sig || m.stamp || m.mailed.length);
  const cls = ['lhs', flush ? 'flush' : '', port ? 'port' : '', m.rtl ? 'rtl' : '', m.serif ? 'serif' : ''].filter(Boolean).join(' ');
  const nameOf = (lines) => lines[0];
  const rest = (lines) => lines.slice(1);

  const HeadBlock = ({ lines, side }) => (lines.length ? (
    <div className={`hb ${side}`}>
      <div className="nm">{nameOf(lines)}</div>
      {rest(lines).map((l, i) => <div key={i} className={`ln2${i === 0 ? ' mv' : ''}`}>{l}</div>)}
    </div>
  ) : <div className={`hb ${side}`} />);

  const h0 = hl || { date: [], to: [], greet: [] };
  return (
    <div ref={rootRef} className={cls} style={{ '--k': k, '--c': c }} data-lhs data-pages={pageCount} {...editRoot(item)}>
      <div className="cam"><div className="thud"><div ref={sheetRef} className="sheet">
        {(m.head.en.length || m.head.he.length) ? (
          <>
            <div className="head"><HeadBlock lines={m.head.en} side="en" /><HeadBlock lines={m.head.he} side="he" /></div>
            <div className="rule" />
          </>
        ) : null}
        <div className="meta tf">
          <div className="to" style={{ flex: '1 1 0' }} {...editField(item, 'content.letter.to')}>{h0.to.map((l, i) => <Tl key={i} text={l} h={20 + i} />)}</div>
          <div className="dt" {...editField(item, 'content.letter.date')}>
            {m.grace ? <div className="gr"><Tl text={m.grace} h={0} /></div> : null}
            {h0.date.map((l, i) => <Tl key={i} text={l} h={1 + i} />)}
          </div>
        </div>
        {h0.greet.length ? <div className="greet tf" {...editField(item, 'content.letter.salutation')}>{h0.greet.map((l, i) => <Tl key={i} text={l} h={40 + i} />)}</div> : null}
        <div ref={bodyRef} className="body tf" {...editField(item, 'content.letter.body')} style={lay ? { '--fs': `${lay.fs}px`, '--lh': `${lay.lh}px` } : undefined}>
          <div className="band" />
          {lay ? lay.pages.map((pg, pi) => (
            <div key={pi} className="pg" data-p={pi} style={stillMode ? { opacity: pi === cur ? 1 : 0 } : undefined}>
              {pg.paras.map((para, i) => <p key={i}>{para.map((ln, j) => <Tl key={j} text={ln} />)}</p>)}
            </div>
          )) : null}
          {lay && pageCount > 1 ? lay.pages.map((_, pi) => <div key={pi} className="pn tf" style={stillMode ? { opacity: pi === cur ? 1 : 0 } : undefined}>{`– ${pi + 1} / ${pageCount} –`}</div>) : null}
          <div ref={measRef} className="meas tf" style={{ position: 'absolute', visibility: 'hidden', left: 0, top: 0, lineHeight: 1.42, whiteSpace: 'normal', pointerEvents: 'none' }} />
        </div>
        {showEnd ? (
          <div className="end tf">
            <div className="cl" {...editField(item, 'content.letter.signature')}>{m.close ? <Tl text={m.close} c /> : null}{sig ? <img className="sig" src={sig} alt="" /> : null}</div>
            <div className="mb">
              {m.mailed.length ? <div className="mail">{m.mailed.map((l, i) => <div key={i}>{l}</div>)}</div> : null}
              {m.stamp ? <Postmark top={m.stamp.top} bottom={m.stamp.bottom} /> : null}
            </div>
          </div>
        ) : null}
      </div></div></div>
    </div>
  );
}
