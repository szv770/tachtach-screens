/**
 * What each slide says inside a Video-layout strip box. Pure: (slide, ctx) -> a small plain model, or null when there is
 * nothing to show (then there is no box). The same resolvers the full pages use pick the content, so a box can never
 * disagree with its page. The kiosk draws a model by its `kind` (src/screen/videoLayout/tiles.jsx).
 *
 * ctx = { now, nowMins, dateISO, tz, cache, settings, entries, categories, chazan, customDays, roster, menu, shiurim,
 *         shiurimCtx, occasions, occCtx, averages, dailyWords, dailyStories, feeds, rssFeeds, albums, railKeys }
 */
import { pickDailyWord } from './dailyWords.js';
import { pickDailyStory } from './dailyStories.js';
import { zmanimPageRows } from './zmanimPage.js';
import { parseRambam, parseSeferHamitzvos } from './limudim.js';
import { daysModel, tefilaTimes, focusTefila } from './chazanView.js';
import { birthdaysFor, displayName } from './roster.js';
import { focusDate, currentMeal } from './menu.js';
import { shiurimOn, sortRows, currentNext, guestsActive, pickLang } from './shiurim.js';
import { slideModel } from './occasions.js';
import { board, fmtAvg } from './averages.js';
import { getCurrentPerek } from './pirkeiAvos.js';
import { describeWeather } from './weatherCodes.js';
import { primaryText, listItemText, to12h } from './announcements.js';
import { minutesOf } from './scheduleResolution.js';

export const time12 = (m) => { const x = ((Math.round(m) % 1440) + 1440) % 1440; return `${Math.floor(x / 60) % 12 || 12}:${String(x % 60).padStart(2, '0')}`; };
const t = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const clean = (v) => String(v ?? '').replace(/<[^>]*>/g, ' ').replace(/[ \t]+/g, ' ').trim();

/** Drop the date / shiurim preamble of the Hebrew Hayom Yom, as its page does. */
export function hayomBody(text) {
  const s = String(text || '');
  const a = s.indexOf('שיעורים:');
  if (a < 0) return s;
  const b = s.indexOf('תניא:', a);
  if (b < 0) return s;
  const dot = s.slice(b, b + 80).lastIndexOf('.');
  return dot < 0 ? s : s.slice(b + dot + 1).replace(/^[.\s]+/, '');
}

const hourLabel = (iso) => { const h = Number(String(iso || '').slice(11, 13)); return Number.isFinite(h) ? `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}` : ''; };

const M = {
  LIMUDIM(_s, c) {
    const l = c.cache.limudim || {}; const on = (k) => c.settings.limudimItems?.[k] !== false;
    const he = (c.settings.limudimLang || 'both') !== 'english';
    const pick = (a, b) => t(he ? a || b : b || a);
    const ram = (e, n) => { const p = e && !e.missing ? parseRambam(e) : null; if (!p) return ''; const h = p.hilchos?.[0]; return pick(e.displayHe, e.displayEn).replace(/^(משנה\s+תורה|Mishneh Torah)\s*[,،]?\s*/i, '') || h?.name || n; };
    const sh = on('sefer') && c.cache.seferHamitzvot && !c.cache.seferHamitzvot.missing && parseSeferHamitzvos(c.cache.seferHamitzvot) ? pick(c.cache.seferHamitzvot.displayHe, c.cache.seferHamitzvot.displayEn) : '';
    const rows = [
      on('chumash') && [he ? 'חומש' : 'Chumash', pick(l.chumashHe, l.chumash)],
      on('tehillim') && [he ? 'תהילים' : 'Tehillim', pick(l.tehillimHe, l.tehillim)],
      on('tanya') && [he ? 'תניא' : 'Tanya', pick(l.tanyaHe, l.tanya)],
      on('rambam3') && [he ? 'רמב״ם ג׳' : 'Rambam 3', ram(c.cache.rambam3, '')],
      on('rambam1') && [he ? 'רמב״ם א׳' : 'Rambam 1', ram(c.cache.rambam1, '')],
      sh && [he ? 'ספר המצוות' : 'Mitzvos', sh.replace(/^(ספר המצוות|היום)[:\s]*/, '')],
    ].filter((r) => r && r[1]).map(([lead, text]) => ({ lead, text }));
    return rows.length ? { kind: 'list', title: "Today's learning", titleHe: 'לימוד היום', rtl: he, rows } : null;
  },
  ZMANIM(_s, c) {
    const rows = zmanimPageRows(c.cache.zmanim, c.now, c.settings).rows
      .filter((r) => !r.info && r.v > c.nowMins && !(c.railKeys || []).includes(r.key)).map((r) => ({ lead: time12(r.v), text: r.en, num: true }));
    return rows.length ? { kind: 'list', title: 'Later zmanim', titleHe: 'זמנים', rows } : null;
  },
  CHAZAN(_s, c) {
    const days = daysModel(c.chazan, c.dateISO, c.customDays, 3);
    let d = days[0]; let focus = null;
    if (d?.slots.length) focus = focusTefila(d.slots, tefilaTimes(c.entries, c.categories, minutesOf), c.nowMins);
    if (!d?.slots.length || !focus) d = days.slice(1).find((x) => x.slots.length) || null;
    if (!d) return null;
    const at = focus ? d.slots.findIndex((s) => s.tefila === focus) : -1;
    return {
      kind: 'cards', title: focus ? 'Chazan today' : `Chazan ${d.title.toLowerCase() === 'tomorrow' ? 'tomorrow' : d.dayName}`, titleHe: 'בעל תפילה',
      cards: d.slots.map((s, i) => ({ small: s.tefila, main: s.name || 'To be picked', state: i === at ? 'on' : at > i ? 'off' : '' })),
    };
  },
  BIRTHDAYS(_s, c) {
    const today = birthdaysFor(c.roster?.people, c.dateISO, c.roster?.birthdays).today;
    if (!today.length) return null;
    const names = today.map((b) => displayName(b.person, c.roster?.birthdays?.names));
    if (names.length === 1) return { kind: 'hero', festive: true, title: 'Mazel tov', titleHe: 'מזל טוב', name: names[0], main: names[0], sub: today[0].kind === 'today' ? 'Birthday today' : 'Birthday' };
    return { kind: 'list', title: `Mazel tov, ${names.length} birthdays`, titleHe: 'מזל טוב', rows: names.map((n) => ({ text: n })) };
  },
  OCCASION(_s, c) {
    const h = slideModel(c.occasions, c.now, c.occCtx)?.rows?.[0];
    if (!h) return null;
    const name = h.name.en || h.name.he; const he = h.name.en ? h.name.he : '';
    if (h.form === 'day' || h.form === 'zero') return { kind: 'say', title: h.dayLabel?.en || 'Today', titleHe: he, text: name, sub: h.zero?.en && h.zero.en !== name ? h.zero.en : '' };
    if (!h.words?.big) return null;
    // the last day ticks by itself in the box (beginMs); before that it is a number of days
    return { kind: 'count', title: 'Countdown', titleHe: he, big: h.words.big, label: `${h.form === 'hours' || h.form === 'minutes' ? 'until' : `${h.daysLeft === 1 ? 'day' : 'days'} to`} ${name}`,
      untilMs: h.form === 'minutes' && !h.approx ? h.beginMs : null, fraction: h.leadDays > 0 ? Math.min(1, Math.max(0, 1 - h.daysLeft / h.leadDays)) : null };
  },
  WEATHER(_s, c) {
    const w = c.cache.weather;
    const hours = (w?.hours || []).filter((_, i) => i % 2 === 0).slice(0, 4).map((h) => ({ at: hourLabel(h.time), temp: h.temp, icon: describeWeather(h.code, h.isDay !== false).icon }))
      .filter((h) => Number.isFinite(h.temp));
    return hours.length >= 3 ? { kind: 'hours', title: 'Next hours', titleHe: 'מזג אוויר', hours } : null;
  },
  DAILY_WORD(_s, c) {
    const w = pickDailyWord(c.dailyWords, c.dateISO);
    const word = w && (w.word || w.transliteration);
    return word ? { kind: 'word', title: 'Word of the day', titleHe: 'מילה היום', word, sub: w.word ? t(w.transliteration) : '', meaning: t(w.meaning) } : null;
  },
  MENU(_s, c) {
    const f = c.menu ? focusDate(c.menu, c.now, c.tz) : null;
    const day = f?.closed ? f.following : f;
    if (!day?.meals?.length) return null;
    const isToday = day.date === c.dateISO;
    const { now, next } = isToday ? currentMeal(day.meals, c.nowMins) : {};
    const meal = day.meals.find((m) => m.type === (now || next)) || day.meals[0];
    const name = (i) => t(i?.en || i?.he);
    const rows = meal.items.map(name).filter(Boolean).map((text) => ({ text }));
    const mt = meal.mt || {};
    return rows.length ? { kind: 'list', title: `${mt.en || mt.he || 'Menu'}${isToday ? ' today' : ''}`, titleHe: mt.en ? mt.he || '' : '', rows } : null;
  },
  SHIURIM(_s, c) {
    const rows = sortRows(shiurimOn(c.shiurim, c.dateISO, c.shiurimCtx), c.shiurim, 'time').filter((r) => !r.cancelled);
    const { now = [], next = [], past = [] } = currentNext(rows, c.nowMins) || {};
    const left = rows.filter((r) => !past.includes(r.id));
    if (!left.length) return null;
    const lang = c.shiurim?.settings?.language || 'both';
    const say = (r) => ({ who: pickLang(r.person?.name || r.person?.nameEn, r.person?.nameHe, lang)[0] || '', what: pickLang(r.shiur.title, r.shiur.titleHe, lang)[0] || '', at: time12(r.start), place: c.shiurim?.settings?.showPlace === false ? '' : pickLang(r.place, r.placeHe, lang)[0] || '' });
    if (left.length === 1) {
      const r = left[0]; const x = say(r);
      return { kind: 'hero', title: now.includes(r.id) ? 'Shiur now' : next.includes(r.id) ? 'Next shiur' : 'Shiur today', titleHe: 'שיעור', name: x.who || x.what, photo: c.shiurim?.settings?.showPhotos === false ? null : r.person?.photo || null, main: x.who || x.what, sub: [x.who ? x.what : '', x.at, x.place].filter(Boolean).join(' · ') };
    }
    return { kind: 'list', title: 'Shiurim today', titleHe: 'שיעורים', rows: left.map((r) => { const x = say(r); return { lead: x.at, text: [x.what, x.who].filter(Boolean).join(' · '), num: true }; }) };
  },
  SPEAKER(_s, c) {
    const g = guestsActive(c.shiurim, c.now, c.tz)[0];
    if (!g) return null;
    const lang = c.shiurim?.settings?.language || 'both';
    const name = pickLang(g.guest.name, g.guest.nameHe, lang)[0] || '';
    return { kind: 'hero', title: 'Guest speaker', titleHe: 'אורח', name, photo: c.shiurim?.settings?.showPhotos === false ? null : g.guest.photo || null, main: name,
      sub: [g.whenWords.en, pickLang(g.guest.topic, g.guest.topicHe, lang)[0] || pickLang(g.guest.place, g.guest.placeHe, lang)[0]].filter(Boolean).join(' · ') };
  },
  RSS_SLIDE(s, c) {
    const feed = (c.rssFeeds || []).find((f) => f.id === s.rssFeedId);
    const key = feed?.mapping?.primary || 'title'; const alt = feed?.mapping?.body || 'description';
    const rows = (c.feeds?.[s.rssFeedId] || []).slice(0, 6).map((i) => clean(i[key] || i[alt]).slice(0, 220)).filter(Boolean).map((text) => ({ text, wrap: true }));
    return rows.length ? { kind: 'list', title: t(feed?.name) || 'News', titleHe: '', rows } : null;
  },
  HAYOM_YOM(_s, c) {
    const hy = c.cache.hayomYom || {}; const lang = c.settings.hayomYomLang || 'both';
    const parts = [lang !== 'hebrew' && t(hy.en), lang !== 'english' && t(hayomBody(hy.he))].filter(Boolean);
    return parts.length ? { kind: 'text', wide: true, title: 'Hayom Yom', titleHe: 'היום יום', parts, chabad: c.settings.showChabadCredit !== false } : null;
  },
  DAILY_STORY(_s, c) {
    const s = pickDailyStory(c.dailyStories, c.dateISO);
    const parts = s ? [clean(s.text), clean(s.textHe)].filter(Boolean) : [];
    return parts.length ? { kind: 'text', wide: true, title: t(s.title || s.titleHe) || (s.kind === 'thought' ? 'Thought of the day' : 'Story of the day'), titleHe: s.title ? t(s.titleHe) : '', parts, source: t(s.source) } : null;
  },
  DAILY_QUOTE(_s, c) {
    const q = c.cache.dailyQuote;
    return q?.text && !q.missing ? { kind: 'text', wide: true, big: true, title: 'Quote of the day', titleHe: '', parts: [t(q.text).replace(/^["“”„]+|["“”„]+$/g, '')], source: t(q.source), chabad: c.settings.showChabadCredit !== false } : null;
  },
  PARSHA_TIDBITS(_s, c) {
    const parts = (c.cache.parshaTidbits?.items || []).filter((x) => x.description).slice(0, 4).map((x) => `${t(x.title)}. ${clean(x.description)}`.replace(/([.!?])\. /, '$1 '));
    return parts.length ? { kind: 'text', wide: true, title: 'On the parsha', titleHe: t(c.cache.parsha?.hebrew), parts, chabad: c.settings.showChabadCredit !== false } : null;
  },
  PIRKEI_AVOS(_s, c) {
    const p = c.now.getDay() === 6 ? getCurrentPerek(c.cache.hebrewDate) : null;
    return p ? { kind: 'say', title: 'Pirkei Avos', titleHe: 'פרקי אבות', text: p.hebrewName, sub: p.englishName } : null;
  },
  AVERAGES(_s, c) {
    const rows = c.averages?.students ? board(c.averages) : [];
    const dec = c.averages?.settings?.decimals;
    return rows.length ? { kind: 'board', wide: true, title: 'Test averages', titleHe: 'ממוצעים', rows: rows.slice(0, 40).map((r) => ({ rank: r.rank, name: r.name, value: `${fmtAvg(r.avg, dec)}%` })) } : null;
  },
  MIVTZAH_LEADERBOARD(_s, c) {
    const rows = Array.isArray(c.cache.mivtzah?.leaderboard) ? c.cache.mivtzah.leaderboard : [];
    return rows.length ? { kind: 'board', wide: true, title: 'Mivtzah points', titleHe: 'מבצעים', rows: rows.slice(0, 40).map((r, i) => ({ rank: i + 1, name: t(r.full_name || r.short_code) || '?', value: Number.isFinite(r.total_points) ? r.total_points.toLocaleString('en-US') : '' })) } : null;
  },
  SCHEDULE(_s, c) {
    const list = (c.entries || []).filter((e) => e.enabled !== false).map((e) => ({ e, v: minutesOf(e.time) })).filter((x) => x.v != null).sort((a, b) => a.v - b.v);
    let at = -1; list.forEach((x, i) => { if (x.v <= c.nowMins) at = i; });
    const left = list.slice(Math.max(0, at));
    // the rail already shows the next few: this one is worth a box only when the day still holds more than that
    if (left.length < 7) return null;
    return { kind: 'cards', wide: true, roll: true, title: 'The rest of the day', titleHe: 'סדר היום', cards: left.map((x, i) => ({ small: time12(x.v), main: t(x.e.name || x.e.nameHe), state: i === 0 && at >= 0 ? 'on' : '' })) };
  },
  GOOGLE_PHOTOS_SLIDE(s, c) {
    const photos = c.albums?.[s.googleAlbumId] || [];
    return photos.length ? { kind: 'photos', wide: true, albumId: s.googleAlbumId, photos } : null;
  },
  ANNOUNCEMENT(s) {
    const item = s._ann; const c = item?.content || {}; const layout = item?.look?.layout;
    if (layout === 'list' && c.list) {
      const rows = (c.list.items || []).map((x) => t(listItemText(x))).filter(Boolean).map((text) => ({ text }));
      return rows.length ? { kind: 'list', wide: true, title: t(c.list.heading || c.list.headingHe) || 'Notice', titleHe: '', rows, edit: item.id } : null;
    }
    if (layout === 'event' && c.event) {
      const e = c.event;
      return { kind: 'say', wide: true, title: '', titleHe: '', text: t(e.title || e.titleHe), sub: [t(e.day), e.time ? to12h(e.time) : '', t(e.place || e.placeHe)].filter(Boolean).join(' · ') };
    }
    if (layout === 'quote' && c.quote) return { kind: 'text', wide: true, big: true, title: '', titleHe: '', parts: [t(c.quote.text), t(c.quote.textHe)].filter(Boolean), source: t(c.quote.source) };
    if (layout === 'sicha' && c.sicha) return { kind: 'text', wide: true, title: t(c.sicha.title || c.sicha.titleHe), titleHe: '', parts: [clean(c.sicha.body)], source: t(c.sicha.source) };
    // lost & found: the three lines are separate sentences, so the big words stand alone
    if (layout === 'notice' && c.target && c.notice?.focus && c.notice?.post) return { kind: 'say', wide: true, title: '', titleHe: '', text: t([c.notice.focus, c.notice.focusHe].filter(Boolean).join(' · ')), sub: t(c.notice.post) };
    if (layout === 'notice' || layout === 'quicktime') { const x = t(primaryText(item)); return x ? { kind: 'say', wide: true, title: '', titleHe: '', text: x, sub: t(c.subtitle) } : null; }
    const main = t(c.headlineEn || c.headlineHe || c.bodyEn || c.bodyHe);
    if (!main) return null;
    const rest = [c.headlineEn && c.headlineHe, c.headlineEn || c.headlineHe ? c.bodyEn || c.bodyHe : '', c.subtitle, c.target, c.attribution].map(t).filter(Boolean).join(' · ');
    return { kind: 'say', wide: true, title: '', titleHe: '', text: main, sub: rest };
  },
  VL_NOTE(s) { const x = t(s.note?.textEn || s.note?.textHe); return x ? { kind: 'text', title: 'Note', titleHe: '', big: true, parts: [x] } : null; },
  VL_TODAY(s) { return s.text ? { kind: 'say', title: s.title || 'Today', titleHe: '', text: s.text, sub: s.sub || '' } : null; },
};

/** Never throws: a broken document means no box, not a broken screen. */
export function stripModel(slide, ctx) {
  const f = M[slide?.type];
  if (!f) return null;
  try { return f(slide, ctx); } catch { return null; }
}

/** The slide's own day: a countdown's last day (or the day itself), a guest speaker today. It then gets a big turn too. */
export function isHotDay(slide, ctx) {
  try {
    if (slide.type === 'OCCASION') return ['hours', 'minutes', 'zero', 'day'].includes(slideModel(ctx.occasions, ctx.now, ctx.occCtx)?.rows?.[0]?.form);
    if (slide.type === 'SPEAKER') return ['today', 'now'].includes(guestsActive(ctx.shiurim, ctx.now, ctx.tz)[0]?.phase);
  } catch { /* no big turn */ }
  return false;
}
