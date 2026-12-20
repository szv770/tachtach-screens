/**
 * Fast days for the rail card (owner 2026-12-20, Micki: show when the fast starts and ends). Pure: kiosk + tests.
 *
 * Which fast falls on a civil date comes from the Hebrew calendar, with the usual moves when the day is Shabbos
 * (Tzom Gedalya, 17 Tammuz and Tisha B'Av to Sunday; Taanis Esther back to Thursday). The TIMES come from the
 * zmanim the screen already has: Chabad.org tags them ('Fast Begins' / 'Fast Ends', parsed into fastBegins /
 * fastEnds by src/fetchers/chabad.js); a calculated (Local) source has no tags, so the zman the fast follows is used
 * (alos / shkia / candle lighting to nightfall).
 *
 * The card shows the whole day before (Tisha B'Av and Yom Kippur begin that evening) and the fast day until it ends.
 */
import { hebrewDateOf } from './kiddushLevana.js';
import { zmanMinutes } from './dayNight.js';

export const FASTS = Object.freeze({
  gedalya: { en: 'Tzom Gedalya', he: 'צום גדליה', evening: false },
  teves: { en: "Asara B'Teves", he: 'עשרה בטבת', evening: false },
  esther: { en: 'Taanis Esther', he: 'תענית אסתר', evening: false },
  tammuz: { en: "Shiva Asar B'Tammuz", he: 'שבעה עשר בתמוז', evening: false },
  av: { en: "Tisha B'Av", he: 'תשעה באב', evening: true },
  yk: { en: 'Yom Kippur', he: 'יום כיפור', evening: true },
});

const pad = (n) => String(n).padStart(2, '0');
const isoOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dowOf = (iso) => new Date(`${iso}T12:00:00Z`).getUTCDay();

/** The fast on a civil date (YYYY-MM-DD), or null: { id, en, he, evening }. */
export function fastOn(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ''))) return null;
  const { month, d } = hebrewDateOf(iso);
  const dow = dowOf(iso);
  const hit = (id) => ({ id, ...FASTS[id] });
  if (month === 'Tishri' && d === 10) return hit('yk');
  if (month === 'Tishri' && ((d === 3 && dow !== 6) || (d === 4 && dow === 0))) return hit('gedalya');
  if (month === 'Tevet' && d === 10) return hit('teves');
  if ((month === 'Adar' || month === 'Adar II') && ((d === 13 && dow !== 6) || (d === 11 && dow === 4))) return hit('esther');
  if (month === 'Tamuz' && ((d === 17 && dow !== 6) || (d === 18 && dow === 0))) return hit('tammuz');
  if (month === 'Av' && ((d === 9 && dow !== 6) || (d === 10 && dow === 0))) return hit('av');
  return null;
}

/** When the fast begins: the tag if the feed has one, else the zman it follows. `eve` = zmanim of the evening before. */
function beginsOf(fast, day, eve) {
  if (fast.evening) {
    if (!eve) return null;
    return eve.fastBegins || (fast.id === 'yk' ? eve.candleLighting : eve.sunset) || null;
  }
  return day?.fastBegins || day?.alotHaShachar || null;
}
const endsOf = (fast, day) => (day ? day.fastEnds || (fast.id === 'yk' ? day.restEnds : null) || day.tzeit7083deg || day.restEnds || null : null);

/**
 * The rail card for now, or null.
 * @param {Date} now
 * @param {{ today?: object, tomorrow?: object }} z  today's / tomorrow's zmanim (strings like '5:45 AM')
 * @returns {null | { id, en, he, when: 'tomorrow'|'tonight'|'today', begins: string|null, ends: string|null, began: boolean }}
 */
export function fastCardFor(now = new Date(), z = {}) {
  const today = isoOf(now);
  const tomorrow = isoOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  const mins = now.getHours() * 60 + now.getMinutes();
  const fToday = fastOn(today);
  if (fToday) {
    const ends = endsOf(fToday, z.today);
    const endMin = zmanMinutes(ends);
    if (endMin == null || mins < endMin) {
      const begins = fToday.evening ? null : beginsOf(fToday, z.today, null);
      return { id: fToday.id, en: fToday.en, he: fToday.he, when: 'today', begins, ends, began: fToday.evening || (zmanMinutes(begins) ?? 0) <= mins };
    }
  }
  const fNext = fastOn(tomorrow);
  if (fNext) {
    const begins = beginsOf(fNext, z.tomorrow, z.today);
    const ends = endsOf(fNext, z.tomorrow);
    const began = fNext.evening && zmanMinutes(begins) != null && mins >= zmanMinutes(begins);
    return { id: fNext.id, en: fNext.en, he: fNext.he, when: fNext.evening ? 'tonight' : 'tomorrow', begins, ends, began };
  }
  return null;
}
