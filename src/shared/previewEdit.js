/**
 * Click-to-edit on the admin Live Preview: the pure rules (no DOM), shared by the kiosk preview frame, the admin and tests
 * (test/previewEdit.test.js).
 *
 * The preview frame NEVER saves anything. A slide tags its editable text with `data-edit-field="<path into the item>"`
 * (path in "item space": `content.letter.body`, `content.headlineEn` ...) inside a root with `data-edit-kind` / `data-edit-id`.
 * The person edits right on the preview, the frame posts `{ tachtach:'edit-commit', kind, id, field, value }` to the admin window,
 * and the admin turns it into ONE request with `planCommit` below and sends it with its own login + CSRF, so a save goes through
 * the same routes, capability checks, history and undo as the admin's own forms.
 */

export const EDIT_KINDS = Object.freeze(['dailyLetter', 'announcement', 'occasion', 'schedule']);

/** The capability a person needs to edit each kind of thing (same ones the routes check). */
export const EDIT_CAP = Object.freeze({
  dailyLetter: 'dailyWord.edit',
  announcement: 'announcements.edit',
  occasion: 'occasions.edit',
  schedule: 'schedule.edit',
});

const LETTER_FIELDS = '(salutation|body|signature|date|dateHe|to|grace|source|sourceHe)';
/** Item-space paths that may be edited, per kind. Anything else is refused before it reaches the server. */
const ALLOWED = {
  dailyLetter: [new RegExp(`^content\\.letter\\.${LETTER_FIELDS}$`)],
  announcement: [
    /^content\.(headlineHe|headlineEn|bodyHe|bodyEn|subtitle|attribution|target|targetHe)$/,
    /^content\.event\.(title|titleHe|day|dayHe|place|placeHe|place2)$/,
    /^content\.notice\.(pre|preHe|focus|focusHe|post|postHe)$/,
    /^content\.quote\.(text|textHe|source|sourceHe)$/,
    /^content\.sicha\.(title|titleHe|body|source)$/,
    /^content\.list\.(heading|headingHe)$/,
    new RegExp(`^content\\.letter\\.${LETTER_FIELDS}$`),
  ],
  occasion: [/^(explainShortEn|explainShortHe|explainEn|explainHe)$/], // the Countdown's one-line 'why it is special' and its longer story
  schedule: [],
};

/** Fields that keep their line breaks (a letter, a body); every other field is one line. */
export const MULTILINE = /(^|\.)(body|to|explainEn|explainHe)$/;
export const isMultiline = (field) => MULTILINE.test(String(field || ''));

const MAX = { 'content.letter.body': 30000, 'content.sicha.body': 30000, explainShortEn: 160, explainShortHe: 160, explainEn: 600, explainHe: 600 };
export const maxLengthFor = (field) => MAX[field] || (isMultiline(field) ? 4000 : 400);

export function isEditable(kind, field) {
  return (ALLOWED[kind] || []).some((re) => re.test(String(field || '')));
}

/** Plain text only: no control characters, no markup tricks, CRLF -> LF; a one-line field loses its line breaks. */
export function cleanValue(value, field) {
  let v = String(value ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '');
  if (isMultiline(field)) v = v.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  else v = v.replace(/\s*\n+\s*/g, ' ').trim();
  return v;
}

export function getPath(obj, path) {
  return String(path).split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), obj);
}

/** { 'content.event.title': v } -> { content: { event: { title: v } } } */
export function nestPatch(path, value) {
  const keys = String(path).split('.');
  const out = {};
  let cur = out;
  keys.forEach((k, i) => { if (i === keys.length - 1) cur[k] = value; else { cur[k] = {}; cur = cur[k]; } });
  return out;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * One saved edit -> the request that saves it.
 *   commit  { kind, id, field, value, date? }
 *   data    what the plan needs to read first (only `dailyLetter` needs the current list: `{ stories, order }`)
 * Returns { ok:true, needs?:'daily-letters', request:{ method, path, body }, value } | { ok:false, error }.
 * With a kind that reads first, call it twice: once without `data` (`needs` says what to fetch), once with.
 */
export function planCommit(commit, data) {
  const { kind, id, field } = commit || {};
  if (!EDIT_KINDS.includes(kind)) return { ok: false, error: 'This part of the screen cannot be edited here yet.' };
  if (typeof id !== 'string' || !id || id.length > 120) return { ok: false, error: 'This text does not belong to anything that can be saved.' };
  if (!isEditable(kind, field)) return { ok: false, error: 'That text cannot be edited on the preview.' };
  const value = cleanValue(commit.value, field);
  if (value.length > maxLengthFor(field)) return { ok: false, error: `That is too long (the most is ${maxLengthFor(field)} characters).` };

  if (kind === 'announcement') {
    return { ok: true, value, request: { method: 'PUT', path: `/api/announcements/${encodeURIComponent(id)}`, body: nestPatch(field, value) } };
  }
  if (kind === 'dailyLetter') {
    if (!data) return { ok: true, needs: 'daily-letters', value };
    const stories = Array.isArray(data.stories) ? data.stories : [];
    const at = stories.findIndex((s) => s?.id === id);
    if (at < 0) return { ok: false, error: 'That letter is not in the list any more.' };
    const key = field.replace(/^content\./, '');           // content.letter.body -> letter.body
    const [top, leaf] = key.split('.');
    const next = stories.map((s, i) => (i === at ? { ...s, [top]: { ...(s[top] || {}), [leaf]: value } } : s));
    return { ok: true, value, request: { method: 'PUT', path: '/api/daily-letters', body: { order: data.order, stories: next } } };
  }
  if (kind === 'occasion') {
    return { ok: true, value, request: { method: 'PUT', path: `/api/occasions/${encodeURIComponent(id)}`, body: { occasion: { [field]: value } } } };
  }
  if (kind === 'schedule') {
    if (!DATE.test(String(commit.date || ''))) return { ok: false, error: 'A schedule change needs a day.' };
    return { ok: false, error: 'Schedule editing is not available yet.' };
  }
  return { ok: false, error: 'Not supported.' };
}
