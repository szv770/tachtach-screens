/**
 * Frame side of click-to-edit (admin Live Preview only; see tags.js, src/shared/previewEdit.js).
 *
 * `startPreviewEdit()` is called once by App.jsx and does NOTHING unless this page is the admin preview frame
 * (EDIT_ENABLED) and is inside the admin window. It then waits for the admin's `{ tachtach:'preview-control', action:'edit-mode' }`.
 * In edit mode a click on any `[data-edit-field]` opens a plain-text editor right over that text (a textarea, positioned on the
 * clicked element, sized for reading in the scaled preview); Enter / Ctrl+Enter / the Save button / clicking away saves, Esc /
 * Cancel leaves. Saving only posts `edit-commit` to the admin window, which does the real save and answers `edit-result`.
 * The frame never gets write power: it has no CSRF token use, no fetch here.
 */
import { EDIT_ENABLED } from './tags.js';
import { isMultiline, maxLengthFor, cleanValue } from '../../shared/previewEdit.js';

const STYLE_ID = 'tt-edit-style';
const CSS = `
html.tt-edit-on [data-edit-field] { cursor: text; outline: 3px dashed transparent; outline-offset: 6px; border-radius: 6px; transition: outline-color .12s; }
html.tt-edit-on [data-edit-field]:hover { outline-color: #2e90fa; }
#tt-edit-ov { position: fixed; z-index: 2147483000; box-sizing: border-box; background: #fff; color: #111; border: 4px solid #2e90fa; border-radius: 14px; box-shadow: 0 10px 40px rgba(0,0,0,.45); display: flex; flex-direction: column; font-family: system-ui, sans-serif; }
#tt-edit-ov textarea { flex: 1; min-height: 0; resize: none; border: 0; outline: 0; background: transparent; color: inherit; padding: 14px 16px; font: inherit; line-height: 1.35; border-radius: 10px; }
#tt-edit-ov .bar { display: flex; gap: 12px; align-items: center; padding: 8px 12px; border-top: 1px solid #d0d5dd; background: #f2f4f7; border-radius: 0 0 10px 10px; }
#tt-edit-ov .msg { flex: 1; color: #b42318; font-weight: 600; min-width: 0; }
#tt-edit-ov button { font: inherit; font-weight: 700; padding: .35em 1em; border-radius: .5em; border: 1px solid #98a2b3; background: #fff; color: #111; cursor: pointer; }
#tt-edit-ov button.go { background: #2e90fa; border-color: #2e90fa; color: #fff; }
#tt-edit-ov button:disabled { opacity: .55; cursor: default; }
`;

let on = false;
let scale = 0.3;
let ov = null;
let pending = null;
let seq = 0;

const parentWin = () => (typeof window !== 'undefined' && window.parent !== window ? window.parent : null);

function closeEditor() {
  const el = ov;
  ov = null; pending = null; // first: removing the focused textarea fires 'blur', which must not save
  el?.remove();
}

function submit(ctx, textarea, saveBtn, msg) {
  const value = cleanValue(textarea.value, ctx.field);
  if (value === cleanValue(ctx.original, ctx.field)) { closeEditor(); return; }
  if (value.length > maxLengthFor(ctx.field)) { msg.textContent = `That is too long (the most is ${maxLengthFor(ctx.field)} characters).`; return; }
  const reqId = `e${++seq}`;
  pending = reqId;
  saveBtn.disabled = true;
  msg.textContent = 'Saving…'; msg.style.color = '#475467';
  parentWin()?.postMessage({ tachtach: 'edit-commit', reqId, kind: ctx.kind, id: ctx.id, field: ctx.field, value, date: ctx.date }, window.location.origin);
}

function openEditor(el) {
  const root = el.closest('[data-edit-kind]');
  const field = el.getAttribute('data-edit-field');
  if (!root || !field) return;
  closeEditor();
  const ctx = {
    kind: root.getAttribute('data-edit-kind'), id: root.getAttribute('data-edit-id'), field,
    date: el.closest('[data-edit-date]')?.getAttribute('data-edit-date') || undefined, original: el.getAttribute('data-edit-value') || '',
  };
  const multi = isMultiline(field);
  const r = el.getBoundingClientRect();
  const vw = window.innerWidth, vh = window.innerHeight;
  // readable in the scaled preview: ~17 screen px at the preview's scale (never smaller than 22 / larger than 56 frame px)
  const fs = Math.max(22, Math.min(56, Math.round(17 / Math.max(0.1, scale))));
  const w = Math.min(vw - 40, Math.max(r.width + 40, 640));
  const barH = fs * 2.4;
  const h = Math.min(vh - 40, Math.max(multi ? fs * 1.35 * 7 : fs * 1.35 * 2.2, r.height + 20) + barH);
  const left = Math.max(20, Math.min(vw - w - 20, r.left + r.width / 2 - w / 2));
  const top = Math.max(20, Math.min(vh - h - 20, r.top + r.height / 2 - h / 2));
  ov = document.createElement('div');
  ov.id = 'tt-edit-ov';
  ov.setAttribute('data-tt-edit-overlay', '1');
  Object.assign(ov.style, { left: `${left}px`, top: `${top}px`, width: `${w}px`, height: `${h}px`, fontSize: `${fs}px` });
  const ta = document.createElement('textarea');
  ta.value = ctx.original;
  ta.setAttribute('aria-label', 'Edit this text');
  ta.maxLength = maxLengthFor(field) + 200;
  if (/[֐-׿]/.test(ctx.original)) ta.dir = 'rtl';
  const bar = document.createElement('div'); bar.className = 'bar';
  const msg = document.createElement('div'); msg.className = 'msg';
  msg.textContent = multi ? 'Ctrl+Enter saves · Esc cancels' : 'Enter saves · Esc cancels';
  msg.style.color = '#667085'; msg.style.fontWeight = '500'; msg.style.fontSize = '.7em';
  const cancel = document.createElement('button'); cancel.type = 'button'; cancel.textContent = 'Cancel';
  const save = document.createElement('button'); save.type = 'button'; save.className = 'go'; save.textContent = 'Save';
  [cancel, save].forEach((b) => b.addEventListener('mousedown', (e) => e.preventDefault())); // keep the focus in the text, so clicking a button is not "clicking away"
  cancel.addEventListener('click', closeEditor);
  save.addEventListener('click', () => submit(ctx, ta, save, msg));
  ta.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); closeEditor(); }
    else if (e.key === 'Enter' && (!multi || e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(ctx, ta, save, msg); }
  });
  ta.addEventListener('paste', (e) => { // plain text only
    e.preventDefault();
    const t = (e.clipboardData || window.clipboardData)?.getData('text') || '';
    ta.setRangeText(multi ? t.replace(/\r\n?/g, '\n') : t.replace(/\s*\n+\s*/g, ' '), ta.selectionStart, ta.selectionEnd, 'end');
  });
  ta.addEventListener('blur', () => { if (ov && !pending) submit(ctx, ta, save, msg); });
  bar.append(msg, cancel, save);
  ov.append(ta, bar);
  document.body.appendChild(ov);
  ta.focus();
  ta.setSelectionRange(ta.value.length, ta.value.length);
  ov._ctx = { msg, save, ta };
}

function setMode(next, s) {
  on = !!next;
  if (Number.isFinite(s) && s > 0) scale = s;
  document.documentElement.classList.toggle('tt-edit-on', on);
  if (!on) closeEditor();
}

export function startPreviewEdit() {
  if (!EDIT_ENABLED || !parentWin()) return () => {};
  if (!document.getElementById(STYLE_ID)) {
    const st = document.createElement('style'); st.id = STYLE_ID; st.textContent = CSS; document.head.appendChild(st);
  }
  const onClick = (e) => {
    if (!on) return;
    if (ov && ov.contains(e.target)) return;
    const el = e.target instanceof Element ? e.target.closest('[data-edit-field]') : null;
    if (!el) return;
    e.preventDefault(); e.stopPropagation();
    openEditor(el);
  };
  const onMessage = (e) => {
    const m = e.data;
    if (e.origin !== window.location.origin || e.source !== window.parent || !m) return;
    if (m.tachtach === 'preview-control' && m.action === 'edit-mode') { setMode(m.on === true, m.scale); return; }
    if (m.tachtach === 'edit-result' && m.reqId && m.reqId === pending) {
      if (m.ok) closeEditor();
      else if (ov?._ctx) {
        pending = null;
        const { msg, save } = ov._ctx;
        save.disabled = false; msg.style.color = '#b42318'; msg.style.fontWeight = '600'; msg.style.fontSize = '.7em';
        msg.textContent = String(m.error || 'Could not save.').slice(0, 160);
      } else pending = null;
    }
  };
  document.addEventListener('click', onClick, true);
  window.addEventListener('message', onMessage);
  return () => { document.removeEventListener('click', onClick, true); window.removeEventListener('message', onMessage); setMode(false); };
}
