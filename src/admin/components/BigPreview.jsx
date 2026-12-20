import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { colors, adminFonts, buttonSecondary, buttonPrimary, inputStyle } from '../styles/admin-tokens.js';
import { answerCommit } from './previewEditSave.js';

const KIOSK_W = 1920;
const KIOSK_H = 1080;

/**
 * The 'Big preview': the same preview screen (its own frame, its own slide position, never the real TV) opened almost
 * full-window so text can be clicked and edited right on it. It starts on the slide the small preview was showing, held
 * there (the frame pauses itself in edit mode). Prev / Next / the list move only this frame.
 */
export default function BigPreview({ caps, startId = null, startIndex = 0, slideName, onClose }) {
  const stageRef = useRef(null);
  const frameRef = useRef(null);
  const [scale, setScale] = useState(0.5);
  const [edit, setEdit] = useState(true);
  const [info, setInfo] = useState({ index: startIndex, slides: [] });
  const capsRef = useRef(caps); capsRef.current = caps;
  const landed = useRef(false);
  const editRef = useRef(true);
  const scaleRef = useRef(0.5);
  const timers = useRef([]);

  const post = (msg) => frameRef.current?.contentWindow?.postMessage({ tachtach: 'preview-control', ...msg }, window.location.origin);
  // a person's own Prev / Next / jump wins over the automatic landing on the slide they came from
  const drive = (msg) => { timers.current.forEach(clearTimeout); timers.current = []; landed.current = true; post(msg); };

  useLayoutEffect(() => {
    const measure = () => {
      const el = stageRef.current;
      if (el) setScale(Math.max(0.1, Math.min(el.clientWidth / KIOSK_W, el.clientHeight / KIOSK_H)));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  useEffect(() => {
    const onMessage = (e) => {
      const m = e.data;
      if (e.origin !== window.location.origin || e.source !== frameRef.current?.contentWindow) return;
      if (m?.tachtach === 'edit-commit') { answerCommit(m, e.source, capsRef.current); return; }
      if (m?.tachtach === 'preview-state') {
        const slides = Array.isArray(m.slides) ? m.slides : [];
        setInfo({ index: m.index || 0, slides });
        if (editRef.current) post({ action: 'edit-mode', on: true, scale: scaleRef.current }); // the frame is listening now (the first send on load can come too early)
        if (!landed.current && slides.length) {
          // land on the slide the small preview showed; the frame may still be lining up with the TV, so say it a few times
          landed.current = true;
          const at = Math.max(0, startId ? slides.findIndex((x) => x.id === startId) : startIndex);
          [0, 1200, 3000].forEach((ms) => timers.current.push(setTimeout(() => post({ action: 'goto', index: at }), ms)));
        }
      }
    };
    window.addEventListener('message', onMessage);
    const onKey = (e) => { if (e.key === 'Escape' && !e.defaultPrevented) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('message', onMessage); window.removeEventListener('keydown', onKey); timers.current.forEach(clearTimeout); };
  }, [onClose]);

  editRef.current = edit; scaleRef.current = scale;
  const sendEdit = (on) => post({ action: 'edit-mode', on, scale });
  useEffect(() => { sendEdit(edit); }, [edit, scale]); // eslint-disable-line react-hooks/exhaustive-deps

  const onLoad = () => {
    post({ action: 'follow', on: false });
    sendEdit(edit);
  };
  const btn = { ...buttonSecondary, padding: '6px 12px', fontSize: '13px' };

  return (
    <div role="dialog" aria-label="Big preview" data-testid="big-preview" style={{
      position: 'fixed', inset: 12, zIndex: 3000, background: colors.surface, border: `1px solid ${colors.border}`, borderRadius: 14,
      boxShadow: '0 20px 60px rgba(0,0,0,.45)', display: 'flex', flexDirection: 'column', padding: 12, gap: 10,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontFamily: adminFonts.englishBody }}>
        <strong style={{ fontSize: 15 }}>Big preview</strong>
        <button type="button" role="switch" aria-checked={edit} data-testid="big-edit-toggle" onClick={() => setEdit((v) => !v)} style={{ ...btn, ...(edit ? { background: colors.success, color: '#fff', borderColor: colors.success } : {}) }}>
          {edit ? 'Click to edit: on' : 'Click to edit: off'}
        </button>
        <button type="button" style={btn} onClick={() => drive({ action: 'prev' })} aria-label="Previous slide">‹ Prev</button>
        <button type="button" style={btn} onClick={() => drive({ action: 'next' })} aria-label="Next slide">Next ›</button>
        {info.slides.length > 0 && (
          <select value={Math.min(info.index, info.slides.length - 1)} onChange={(e) => drive({ action: 'goto', index: Number(e.target.value) })} aria-label="Jump to slide" style={{ ...inputStyle, width: 'auto', minWidth: 180, padding: '5px 8px', fontSize: 13 }}>
            {info.slides.map((s, i) => <option key={s.id || i} value={i}>{i + 1}. {slideName(s)}</option>)}
          </select>
        )}
        <span style={{ fontSize: 12, color: colors.muted, flex: 1, minWidth: 200 }}>
          {edit ? 'Click any text to change it, then press Enter. Esc cancels. The real TV updates when you save.' : 'Preview only. The real screen is not affected.'}
        </span>
        <button type="button" data-testid="big-close" style={{ ...buttonPrimary, padding: '6px 16px', fontSize: 13 }} onClick={onClose}>Close</button>
      </div>
      <div ref={stageRef} style={{ position: 'relative', flex: 1, minHeight: 0, background: colors.bg, borderRadius: 8, overflow: 'hidden' }}>
        <div style={{ position: 'absolute', left: '50%', top: '50%', width: KIOSK_W * scale, height: KIOSK_H * scale, transform: 'translate(-50%, -50%)' }}>
          <iframe
            ref={frameRef} src="/screen?preview=true" title="Big screen preview" onLoad={onLoad}
            style={{ width: KIOSK_W, height: KIOSK_H, transform: `scale(${scale})`, transformOrigin: 'top left', border: 'none' }}
          />
        </div>
      </div>
    </div>
  );
}
