/**
 * Edit tags for the admin's click-to-edit preview. They exist ONLY inside the admin preview frame (`?preview=true`, never the
 * public /live view, never the real TV): everywhere else every helper here returns nothing, so the TV's DOM carries no edit
 * attributes at all. Rules: src/shared/previewEdit.js, behaviour: ./editor.js.
 */
import { getPath } from '../../shared/previewEdit.js';

const loc = typeof window !== 'undefined' ? window.location : null;
export const EDIT_ENABLED = !!loc && new URLSearchParams(loc.search).get('preview') === 'true' && !/^\/live(\/|$)/.test(loc.pathname);

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

/** Where a tagged item came from (set by the slide that built it); undefined outside the preview. */
export const withEdit = (item, kind, id) => (EDIT_ENABLED && item ? { ...item, _edit: { kind, id } } : item);

/** React props for the root of a tagged item. */
export const editRoot = (item) => (EDIT_ENABLED && item?._edit ? { 'data-edit-kind': item._edit.kind, 'data-edit-id': item._edit.id } : {});

/** React props for one editable field (path in item space). */
export const editField = (item, path) => (EDIT_ENABLED && item?._edit ? { 'data-edit-field': path, 'data-edit-value': String(getPath(item, path) ?? '') } : {});

/** The same as an HTML-string fragment (takeover layouts are strings). */
export const editFieldHtml = (item, path) => (EDIT_ENABLED && item?._edit ? ` data-edit-field="${esc(path)}" data-edit-value="${esc(getPath(item, path) ?? '')}"` : '');

/** Root / field props for things that are not an announcement item (the Countdown's occasion text). */
export const editRootOf = (kind, id) => (EDIT_ENABLED && id ? { 'data-edit-kind': kind, 'data-edit-id': String(id) } : {});
/** A schedule block (row root) and its fields: `s.eid` is the entry's id, `s.raw` the stored text (not the formatted display). */
export const editRootSched = (s) => (EDIT_ENABLED && s?.eid ? { 'data-edit-kind': 'schedule', 'data-edit-id': s.eid } : {});
export const editFieldSched = (s, field) => (EDIT_ENABLED && s?.eid && s.raw ? { 'data-edit-field': field, 'data-edit-value': String(s.raw[field] ?? '') } : {});
/** The day the schedule on screen is for (set once on the schedule page). */
export const editDate = (dateISO) => (EDIT_ENABLED && dateISO ? { 'data-edit-date': dateISO } : {});

export const editFieldOf = (field, value) => (EDIT_ENABLED ? { 'data-edit-field': field, 'data-edit-value': String(value ?? '') } : {});
