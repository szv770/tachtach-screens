/**
 * Lost & found messages (pure; admin Post sheet + tests). Two sides: 'found' (somebody found it, who lost it?) and 'lost'
 * (somebody lost it, who found it?). Makes an ordinary 'notice' post, so History, Undo, ending it early all work as usual.
 *
 * The found message never says how much money or where: the owner proves it is theirs by telling the person in charge.
 */
export const LF_ITEMS = [
  // plural: 'them' in English, 'were found' in the Hebrew verb
  { key: 'money', label: 'Money', he: 'כסף' },
  { key: 'wallet', label: 'Wallet', he: 'ארנק' },
  { key: 'phone', label: 'Phone', he: 'טלפון' },
  { key: 'keys', label: 'Keys', he: 'מפתחות', plural: true },
  { key: 'glasses', label: 'Glasses', he: 'משקפיים', plural: true },
  { key: 'hat', label: 'Hat', he: 'כובע' },
  { key: 'other', label: 'Something else', he: '' },
];
export const LF_LIMITS = { item: 30, person: 60, where: 60 };
export const LF_LENGTHS = [{ key: '3d', label: '3 days', minutes: 3 * 1440 }, { key: '7d', label: '1 week', minutes: 7 * 1440 }];
export const LF_START = { side: 'found', item: 'money', other: '', person: '', where: '' };

const line = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** @returns {{ body: object, error: string|null, ready: boolean }} body always exists (blanks show as ‹…›) so the preview has something. */
export function buildLostFound(form, { display = 'slide', startsAt = null, expiresAt = null } = {}) {
  const f = { ...LF_START, ...form };
  const found = f.side !== 'lost';
  const item = LF_ITEMS.find((i) => i.key === f.item) || LF_ITEMS[0];
  const typed = line(f.other, LF_LIMITS.item);
  const person = line(f.person, LF_LIMITS.person);
  const name = item.key === 'other' ? (typed ? typed[0].toUpperCase() + typed.slice(1) : '‹What›') : item.label;
  const who = person || '‹Name›';
  const where = found ? '' : line(f.where, LF_LIMITS.where);
  const missing = [item.key === 'other' && !typed && 'What', !person && 'Name'].filter(Boolean);

  const focus = `${name} ${found ? 'found' : 'lost'}`;
  const verb = found ? (item.plural ? 'נמצאו' : 'נמצא') : (item.plural ? 'אבדו' : 'אבד');
  const focusHe = item.he ? `${verb} ${item.he}` : '';
  const it = item.plural ? 'them' : 'it';
  const pre = `Did you ${found ? 'lose' : 'find'} ${it}?`;
  const proof = item.key === 'money' ? 'Say how much it was and where you lost it.' : `Say what ${item.plural ? 'they look' : 'it looks'} like and where you lost ${it}.`;
  const post = found ? `Please see ${who}. ${proof}` : `${where ? `Last seen: ${where}. ` : ''}Please bring ${it} to ${who}.`;
  return {
    body: {
      status: 'published', display, hold: false,
      content: {
        target: 'Lost & found', targetHe: 'השבת אבידה',
        notice: { pre, focus, post, preHe: '', focusHe, postHe: '' },
        headlineEn: `${focus}. ${post}`, headlineHe: '',
      },
      look: { layout: 'notice', style: null, fit: 'auto' },
      slide: { duration: 15, label: '' },
      when: { startsAt, expiresAt, recurrence: null },
    },
    error: missing.length ? `Fill in: ${missing.join(', ')}.` : null,
    ready: !missing.length,
  };
}
