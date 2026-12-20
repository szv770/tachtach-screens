/**
 * Zmanim page rows (pure; the kiosk's ZmanimSlide and the tests use it).
 * Today's zmanim stay up until midnight (owner 2026-12-20: after tzeis on Friday night people still look for it).
 * Only when the cached 'today' is really yesterday's (just after midnight, before the refresh) is the cached
 * 'tomorrow' shown as today. From candle lighting on the eve, and all of the last rest day, a 'Shabbos ends' /
 * 'Yom Tov ends' row shows (shabbosPage.js restEndsRow).
 */
import { zmanMinutes as toMinutes } from './dayNight.js';
import { restEndsRow, shabbosOptions, zmanimFresh } from './shabbosPage.js';

export const ZMAN_NAMES = {
  alotHaShachar: ['עלות השחר', 'Alos Hashachar'],
  misheyakir: ['משיכיר', 'Misheyakir'],
  sunrise: ['הנץ החמה', 'Netz Hachamah'],
  sofZmanShma: ['סוף זמן ק״ש', 'Sof Zman Shema'],
  sofZmanTfilla: ['סוף זמן תפילה', 'Sof Zman Tefillah'],
  chatzot: ['חצות היום', 'Chatzos'],
  minchaGedola: ['מנחה גדולה', 'Mincha Gedolah'],
  minchaKetana: ['מנחה קטנה', 'Mincha Ketanah'],
  plagHaMincha: ['פלג המנחה', 'Plag Hamincha'],
  candleLighting: ['הדלקת נרות', 'Candle Lighting'],
  sunset: ['שקיעה', 'Shkiah'],
  tzeit7083deg: ['צאת הכוכבים', 'Tzeis Hakochavim'],
  chatzotLayla: ['חצות הלילה', 'Chatzos Halaylah'],
  shaaZmanit: ['שעה זמנית', 'Shaah Zmanis'],
};
const CORE = ['alotHaShachar', 'misheyakir', 'sunrise', 'sofZmanShma', 'sofZmanTfilla', 'chatzot', 'minchaGedola', 'minchaKetana', 'plagHaMincha', 'sunset', 'tzeit7083deg'];
const ORDER = Object.keys(ZMAN_NAMES);

/** Rows for a zmanim object: [{ key, he, en, v (mins, may exceed 1440), raw, info }] sorted by time. */
export function zmanRows(z, visibleKeys) {
  if (!z) return [];
  const keys = visibleKeys?.length ? ORDER.filter((k) => visibleKeys.includes(k) || k === 'candleLighting') : [...CORE, 'candleLighting'];
  const rows = [];
  for (const k of keys) {
    const raw = z[k];
    if (!raw) continue;
    const [hn, en] = ZMAN_NAMES[k];
    if (k === 'shaaZmanit') { rows.push({ key: k, he: hn, en, v: null, raw, info: true }); continue; }
    let v = toMinutes(raw);
    if (v == null) continue;
    if (k === 'chatzotLayla' && v < 12 * 60) v += 1440;
    rows.push({ key: k, he: hn, en, v, raw });
  }
  const timed = rows.filter((r) => !r.info).sort((a, b) => a.v - b.v);
  return [...timed, ...rows.filter((r) => r.info)];
}

const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Which cached zmanim are today's: { today, tomorrow, fresh }. Pure, for tests. */
export function pickZmanimDays(zmanim, nowD) {
  let today = zmanim?.today || null;
  let tomorrow = zmanim?.tomorrow || null;
  const at = zmanim?.fetchedAt ? new Date(zmanim.fetchedAt) : null;
  if (at && Number.isFinite(at.getTime())) {
    const y = new Date(nowD.getFullYear(), nowD.getMonth(), nowD.getDate() - 1);
    if (isoDay(at) === isoDay(y) && tomorrow) { today = tomorrow; tomorrow = null; return { today, tomorrow, fresh: true }; }
  }
  return { today, tomorrow, fresh: zmanimFresh(zmanim?.fetchedAt, nowD, { assumeFresh: true }) };
}

export const FAST_WORDS = Object.freeze({
  begins: { he: 'תחילת הצום', en: 'Fast begins' },
  ends: { he: 'סוף הצום', en: 'Fast ends' },
});

const withTimed = (rows, extra) => {
  const timed = [...rows.filter((r) => !r.info), extra].sort((a, b) => a.v - b.v);
  return [...timed, ...rows.filter((r) => r.info)];
};

/**
 * Today's rows, plus:
 *   - 'Shabbos ends' / 'Yom Tov ends' (from candle lighting on the eve, and all of the last rest day);
 *   - 'Fast begins' / 'Fast ends' on a fast day (Chabad.org tags the zman they fall on: alos, shkia, candle lighting,
 *     nightfall). The tag is added to that zman's row ('Tzeis Hakochavim · Fast ends'); when that zman is not shown on
 *     this screen, the fast time gets its own row. Pure, for tests.
 */
export function zmanimPageRows(zmanim, nowD, settings) {
  const { today, tomorrow, fresh } = pickZmanimDays(zmanim, nowD);
  let rows = zmanRows(today, settings?.zmanimVisible);
  const end = rows.length ? restEndsRow(nowD, today, tomorrow, { fresh, spelling: shabbosOptions(settings).spelling }) : null;
  if (end) {
    const row = { key: end.key, he: end.he, en: end.en, v: end.v, raw: '', restEnds: true };
    const tz = rows.findIndex((r) => r.key === 'tzeit7083deg');
    if (end.replacesTzeis && tz >= 0) rows = rows.map((r, k) => (k === tz ? { ...r, ...row, key: r.key } : r));
    else rows = withTimed(rows, row);
  }
  if (rows.length && today) {
    for (const [field, w] of [['fastBegins', FAST_WORDS.begins], ['fastEnds', FAST_WORDS.ends]]) {
      const v = toMinutes(today[field]);
      if (v == null) continue;
      const hit = rows.findIndex((r) => !r.info && r.v === v);
      if (hit >= 0) rows = rows.map((r, k) => (k === hit ? { ...r, he: `${r.he} · ${w.he}`, en: `${r.en} · ${w.en}`, fast: field } : r));
      else rows = withTimed(rows, { key: field, he: w.he, en: w.en, v, raw: today[field], fast: field });
    }
  }
  return { rows, today };
}
