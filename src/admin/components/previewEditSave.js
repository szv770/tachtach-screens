import { apiFetch, notify } from '../hooks/useAdminState.js';
import { can } from '../../shared/permissions.js';
import { EDIT_CAP, planCommit } from '../../shared/previewEdit.js';

/**
 * Click to edit (computer only): the preview frame turns the clicked text into an editor and posts `edit-commit`;
 * THIS window saves it with the admin's own login + CSRF (same routes, capability checks, history and undo as the forms),
 * then answers the frame with `edit-result`. The frame itself never writes anything. Rules: src/shared/previewEdit.js.
 */
export async function savePreviewEdit(commit, caps) {
  const cap = EDIT_CAP[commit?.kind];
  if (!cap || !can(caps || [], cap)) return { ok: false, error: 'You do not have access to change this.' };
  let plan = planCommit(commit);
  if (!plan.ok) return plan;
  if (plan.needs === 'daily-letters') {
    plan = planCommit(commit, await apiFetch('/api/daily-letters'));
    if (!plan.ok) return plan;
  }
  if (plan.needs === 'schedule') {
    const [schedule, dates] = await Promise.all([apiFetch('/api/schedule'), apiFetch('/api/schedule/dates')]);
    plan = planCommit(commit, { schedule, dates });
    if (!plan.ok) return plan;
  }
  await apiFetch(plan.request.path, { method: plan.request.method, body: JSON.stringify(plan.request.body) });
  return { ok: true };
}

/** Save an `edit-commit` from a preview frame and tell the frame how it went (and the person, with a toast). */
export function answerCommit(m, frameWin, caps) {
  const reply = (r) => frameWin.postMessage({ tachtach: 'edit-result', reqId: m.reqId, ok: !!r.ok, error: r.error }, window.location.origin);
  return savePreviewEdit(m, caps).then((r) => {
    if (r.ok) notify('Saved, the TV updates now.', 'success'); else notify(r.error, 'error');
    reply(r);
  }).catch((err) => { notify(err.message, 'error'); reply({ ok: false, error: err.message }); });
}
