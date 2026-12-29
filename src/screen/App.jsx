import React, { useState, useEffect, useCallback, useRef } from 'react';
import { getTokens } from './styles/tokens.js';
import DesignRoot from './design/DesignRoot.jsx';
import Rail from './components/Rail.jsx';
import PerfMeter, { PERF_ON } from './components/PerfMeter.jsx';
import { resolveActiveTheme, dayPhase } from '../shared/dayNight.js';
import { toMinutes } from './design/time.js';
import { useSSE } from './hooks/useSSE.js';
import { useAliveReport } from './hooks/useAliveReport.js';
import { useClock } from './hooks/useClock.js';
import { useSlideRotation } from './hooks/useSlideRotation.js';
import { useVideoLayout } from './videoLayout/useVideoLayout.js';
import VideoLayout from './videoLayout/VideoLayout.jsx';
import VideoSignIn from './videoLayout/VideoSignIn.jsx';
import VideoRail from './videoLayout/VideoRail.jsx';
import { useAnnouncements } from './hooks/useAnnouncements.js';
import Layout from './components/Layout.jsx';
import { pickDailyStory, pickDailyLetter } from '../shared/dailyStories.js';
import { menuVisible } from '../shared/menu.js';
import { board as averagesBoard } from '../shared/averages.js';
import { shiurimVisible, guestsActive, scheduleTagMap } from '../shared/shiurim.js';
import * as OccasionsLib from '../shared/occasions.js';
import { occasionVisible, ctxFrom as occasionCtx } from '../shared/occasions.js';
import { spotlightModel } from '../shared/spotlight.js';
import { withRepeat } from './spotlight/rounds.js';
import { OccasionTakeoverLayer } from './takeover/OccasionTakeover.jsx';
import { OccasionMomentLayer, momentShowing } from './takeover/OccasionMoment.jsx';
import { zonedTimeToUtc } from '../shared/announcements.js';
import SlideCarousel from './components/SlideCarousel.jsx';
import Banner from './components/messages/Banner.jsx';
import { startPreviewEdit } from './previewEdit/editor.js';
import { AnnouncementTakeover } from './components/slides/AnnouncementSlide.jsx';
import { buildRotation, toRotationSlide, toBannerRow, toNoteRow } from './lib/announcementView.js';
import CountdownOverlay from './components/CountdownOverlay.jsx';
import OfflineSign, { NoTime } from './components/OfflineSign.jsx';
import HiddenAccess from './components/HiddenAccess.jsx';
import LiveControls from './components/LiveControls.jsx';
import ScreenScaler from './components/ScreenScaler.jsx';
import ErrorScreen from './components/ErrorScreen.jsx';
import SlideErrorBoundary from './components/SlideErrorBoundary.jsx';
import { getEffectiveSchedule, toISODate, addDaysISO } from '../shared/scheduleResolution.js';
import { birthdaysFor } from '../shared/roster.js';
import { railNote } from '../shared/birthdayCopy.js';
import { tefilaOfEntry } from '../shared/chazan.js';
import { daysModel as chazanDays, tefilaTimes as chazanTimes, railNote as chazanRailNote, namesByTefila as chazanNamesFor } from '../shared/chazanView.js';
import { computeStageNow } from '../shared/stageNow.js';
import { expandForTimers, sanitizeGroups } from '../shared/scheduleGroups.js';
import StageBanner from './components/messages/StageBanner.jsx';
import { isScheduleSlideOn } from '../shared/scheduleDays.js';
import { withoutShabbosSlides } from '../shared/shabbosMode.js';
import { phaseOf, rotationTypeFor, filterShabbosRows, screenModeFor, shabbosOptions, shabbosPageState, zmanimFresh } from '../shared/shabbosPage.js';
import { ShabbosSign } from './components/slides/ShabbosSlide.jsx';
import FrozenScreen from './components/FrozenScreen.jsx';
import { toList, slideMs, followTarget, walkReport } from '../shared/rotationPosition.js';
import { serverNow, serverAhead, learnServerTime, learnFromCopy, lastHeard, fromCopy, timeUnknown } from '../shared/serverClock.js';
import { hasLine, lineIsUp, SLOW_MS } from '../shared/liveLine.js';
import { offlineState, lastUpdated, LOST_MS, LOST_WITH_LINE_MS, SIGN_MS } from '../shared/offlineDay.js';
import { sideNotesLimits } from '../shared/railNotes.js';
import { freezeInForce, coversScreen, isEmergencyTakeover, kioskView, sanitizeConfig } from '../shared/freeze.js';
import { keepCopy } from './lib/tvCopy.js';

/**
 * Normalize a server countdown payload (SSE `countdown-start` or
 * `/api/state`.countdown) into the shape CountdownOverlay renders:
 * { id, eventName, eventNameHe, mode, targetTime, duration }.
 * The server sends name/nameHe/displayMode/secondsRemaining (older builds had
 * no `mode`/`targetTime`), which is why neither the slide nor the takeover
 * branch ever rendered before (audit bug 3).
 */
function normalizeCountdown(data) {
  if (!data) return null;
  const mode = (data.mode || data.displayMode) === 'takeover' ? 'takeover' : 'slide';
  let targetTime = data.targetTime;
  if (!targetTime && typeof data.secondsRemaining === 'number') {
    targetTime = new Date(serverNow() + data.secondsRemaining * 1000).toISOString();
  }
  if (!targetTime) return null;
  return {
    ...data,
    mode,
    targetTime,
    eventName: data.eventName ?? data.name ?? '',
    eventNameHe: data.eventNameHe ?? data.nameHe ?? '',
    duration: data.duration ?? (data.alertBefore ? data.alertBefore * 60 : undefined),
  };
}

/**
 * Reconcile the locally shown countdown with the one the server reports in
 * /api/state (initial load, SSE reconnect, 5 s poll).
 */
function reconcileCountdown(prev, serverCountdown) {
  const next = normalizeCountdown(serverCountdown);
  if (next) return prev && prev.id === next.id && prev.targetTime === next.targetTime ? prev : next;
  // Server has none running. Keep a local one only while it is finishing its
  // end-of-countdown flash (target already passed); otherwise it was
  // cancelled (entry edited/deleted) and should go away.
  if (prev && new Date(prev.targetTime).getTime() <= serverNow()) return prev;
  return null;
}

function parseScheduleTime(timeStr) {
  if (!timeStr) return null;
  const m12 = timeStr.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (m12) {
    let h = parseInt(m12[1]);
    const m = parseInt(m12[2]);
    const ap = m12[3].toUpperCase();
    if (ap === 'PM' && h !== 12) h += 12;
    if (ap === 'AM' && h === 12) h = 0;
    return h * 60 + m;
  }
  const m24 = timeStr.match(/^(\d{1,2}):(\d{2})$/);
  if (m24) return parseInt(m24[1]) * 60 + parseInt(m24[2]);
  return null;
}

const _searchParams = new URLSearchParams(window.location.search);
// /live/<word> is the public view-only copy: it behaves exactly like the admin Live Preview (follows the TV, never reports or controls it).
const _isPreview = _searchParams.get('preview') === 'true' || /^\/live(\/|$)/.test(window.location.pathname);
// Live Preview 'Follow the TV' choice, remembered per browser (the admin writes it; default ON).
function readFollowSetting() {
  try { return window.localStorage.getItem('tt.preview.follow') !== 'off'; } catch { return true; }
}
// ?previewAt=YYYY-MM-DDTHH:MM (admin preview of the Friday / Shabbos pages at a chosen time): ONLY with ?preview=true,
// never on the real TV or the public live view. It also loads that date's own state (like ?previewDate=), and the
// Shabbos rules then run on a clock that starts at that time and moves on with the real one.
const _previewAtRaw = _searchParams.get('preview') === 'true' && !/^\/live(\/|$)/.test(window.location.pathname) ? _searchParams.get('previewAt') : null;
const _previewAtMatch = typeof _previewAtRaw === 'string' ? _previewAtRaw.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/) : null;
const _previewAtMs = _previewAtMatch ? new Date(+_previewAtMatch[1], +_previewAtMatch[2] - 1, +_previewAtMatch[3], +_previewAtMatch[4], +_previewAtMatch[5]).getTime() : null;
const _previewAt = Number.isFinite(_previewAtMs) ? _previewAtMs : null;
const _loadedAt = Date.now();
// ?layout=video|classic: only in the admin's own preview, to try the Video layout without touching the TV
const _tryLayout = _searchParams.get('preview') === 'true' && ['video', 'classic'].includes(_searchParams.get('layout')) ? _searchParams.get('layout') : null;
const _previewDate = _searchParams.get('previewDate') || (_previewAt != null ? _previewAtRaw.slice(0, 10) : null);
const _isDatePreview = Boolean(_previewDate);
const _isErrorPage = window.location.pathname === '/error';
const _errorMessage = _searchParams.get('msg');

// Root router — keeps hooks-based AppContent separate from ErrorScreen
export default function App() {
  if (_isErrorPage) return <ErrorScreen message={_errorMessage} />;
  return <AppContent />;
}

function AppContent() {
  const [told, setState] = useState(null); // what the school last said
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [countdown, setCountdown] = useState(null);
  const [rssCache, setRssCache] = useState({});
  const clock = useClock();

  // The TV of the cloud version without a connection (src/shared/offlineDay.js): the day goes on by what is known or can be calculated.
  const contact = useRef(0); // the school's clock when we last knew that it is there
  const onTv = hasLine() && !_isPreview && !_isDatePreview;
  const nowMs = clock.time.getTime();
  if (onTv) contact.current = Math.max(lineIsUp() ? nowMs : 0, lastHeard(), fromCopy() ? 0 : Math.min(contact.current, nowMs));
  const lost = onTv && !!told && (fromCopy() || (!lineIsUp() && nowMs - contact.current > LOST_MS) || nowMs - lastHeard() > LOST_WITH_LINE_MS);
  const lostHour = lost ? `${toISODate(clock.time)}|${clock.time.getHours()}` : '';
  const state = React.useMemo(() => (lost ? offlineState(told, { now: serverNow(), heardAt: contact.current }) : told), [told, lostHour]); // eslint-disable-line react-hooks/exhaustive-deps

  // Announcements (slides, banners, side notes, takeovers) — what's live now,
  // re-evaluated every second by the shared isActive() rules.
  // the admin preview's ?previewAt= / ?previewDate= moves the Countdown's clock (and its virtual rail card / banner / takeover) too
  const occasionOffset = _previewAt != null ? _previewAt - _loadedAt
    : _previewDate ? zonedTimeToUtc(_previewDate, '11:00', state?.settings?.location?.timezone || undefined).getTime() - _loadedAt : 0;
  const ann = useAnnouncements(state?.announcements, state?.settings?.location?.timezone, { settings: state?.settings, cache: state?.cache, shiurim: state?.shiurim, occasions: state?.occasions, slides: state?.slides, occasionOffset });

  // The schedule that applies today (or on ?previewDate=): that date's own
  // schedule from schedule-dates.json, else the weekly one. `clock` ticks
  // every second, so the date string flips at midnight on its own.
  const scheduleDateISO = _previewDate || toISODate(new Date(serverNow()));
  const effectiveSchedule = React.useMemo(
    () => getEffectiveSchedule(state?.schedule, state?.scheduleDates, scheduleDateISO),
    [state?.schedule, state?.scheduleDates, scheduleDateISO]
  );
  // Groups (src/shared/scheduleGroups.js): the rail's up-next and the attention stages read entry.time,
  // so a block whose groups run at different times becomes one pseudo-entry per distinct slot.
  const scheduleGroupsKey = JSON.stringify(state?.settings?.scheduleGroups || null);
  const scheduleGroups = React.useMemo(() => sanitizeGroups(state?.settings?.scheduleGroups), [scheduleGroupsKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const timerEntries = React.useMemo(() => expandForTimers(effectiveSchedule.entries, scheduleGroups), [effectiveSchedule, scheduleGroups]);

  // Rotation: slides.json rows (ANNOUNCEMENT refs resolved in place) + active
  // slide announcements without a ref, appended at the end.
  // Birthdays (roster, Hebrew dates): the page is in the rotation only on a day somebody has one, and a small rail card says who.
  const birthdaysToday = React.useMemo(
    () => birthdaysFor(state?.roster?.people, scheduleDateISO, state?.roster?.birthdays).today,
    [state?.roster, scheduleDateISO],
  );
  // Chazan rotation: the page is in the rotation only while today or the next 2 days have a davening with a chazan.
  const chazanHasSomething = React.useMemo(
    () => chazanDays(state?.chazan, scheduleDateISO, state?.customDays, 3).some((d) => d.slots.length > 0),
    [state?.chazan, state?.customDays, scheduleDateISO],
  );
  // Daily Story: out of the rotation when every story is hidden.
  const hasStory = React.useMemo(() => !!pickDailyStory(state?.dailyStories, scheduleDateISO), [state?.dailyStories, scheduleDateISO]);
  // Daily Letter: likewise, only on a day that has a letter.
  const hasLetter = React.useMemo(() => !!pickDailyLetter(state?.dailyLetters, scheduleDateISO), [state?.dailyLetters, scheduleDateISO]);
  // Menu (src/shared/menu.js): in the rotation only when there is a menu to show AND it is inside the admin's schedule
  // window ('always', around the meals, or fixed hours). Re-checked each minute; the admin preview's ?previewAt= moves it.
  const menuTz = state?.settings?.location?.timezone;
  const menuClock = _previewAt != null ? new Date(_previewAt + (clock.time.getTime() - _loadedAt))
    : _previewDate ? zonedTimeToUtc(_previewDate, '11:00', menuTz || undefined) : clock.time; // ?previewDate= shows that day at 11:00
  const menuMinute = Math.floor(menuClock.getTime() / 60000);
  const menuNow = React.useMemo(() => new Date(menuMinute * 60000), [menuMinute]);
  const hasMenu = React.useMemo(() => {
    try { return menuVisible(state?.menu, menuNow, menuTz); } catch { return false; }
  }, [state?.menu, menuNow, menuTz]);
  // Shiurim + Guest speaker (src/shared/shiurim.js): SHIURIM is in the rotation only when there is a shiur to show (today's list or the
  // week, inside the admin's 'when it shows' window), SPEAKER only while a guest is announced. Same minute clock as the Menu, so the
  // admin preview's ?previewAt= / ?previewDate= move them too. The schedule link needs the RAW weekly schedule + per-date overrides.
  const shiurimCtx = React.useMemo(() => ({ schedule: state?.schedule, scheduleDates: state?.scheduleDates, groups: scheduleGroups }), [state?.schedule, state?.scheduleDates, scheduleGroups]);
  const hasShiurim = React.useMemo(() => {
    try { return shiurimVisible(state?.shiurim, menuNow, menuTz, shiurimCtx); } catch { return false; }
  }, [state?.shiurim, menuNow, menuTz, shiurimCtx]);
  const hasSpeaker = React.useMemo(() => {
    try { return guestsActive(state?.shiurim, menuNow, menuTz).length > 0; } catch { return false; }
  }, [state?.shiurim, menuNow, menuTz]);
  // Test Averages (src/shared/averages.js): in the rotation only when at least one student has enough scores to rank.
  const hasAverages = React.useMemo(() => {
    try { return !!state?.averages?.students && averagesBoard(state.averages).length > 0; } catch { return false; }
  }, [state?.averages]);
  // Countdown (src/shared/occasions.js): in the rotation only while an occasion is inside its window (or pinned), re-checked
  // each minute on the same clock as the Menu (so ?previewAt= moves it).
  // The Spotlight (src/shared/spotlight.js) counts too: a chosen day inside its own lead time keeps the slide in; on the last
  // evening and the last hour (model.repeat 2) the slide comes up twice per round (owner decision 3, spotlight/rounds.js).
  const spotNow = React.useMemo(() => {
    try { return spotlightModel(menuNow, null, state?.occasions, { ctx: occasionCtx(state?.settings, state?.cache, menuNow) }); } catch { return null; }
  }, [state?.occasions, state?.settings, state?.cache, menuNow]);
  const hasOccasion = React.useMemo(() => {
    if (spotNow?.mode === 'spotlight') return true;
    try { return occasionVisible(state?.occasions, menuNow, occasionCtx(state?.settings, state?.cache, menuNow)); } catch { return false; }
  }, [state?.occasions, state?.settings, state?.cache, menuNow, spotNow]);
  const spotRepeat = spotNow?.mode === 'spotlight' ? spotNow.repeat || 1 : 1;
  // a linked shiur's 'Rabbi X · Place' under its row on the Schedule page (Screen > Shiurim > 'Show the rebbe's name on the schedule')
  const shiurTags = React.useMemo(() => {
    try { return state?.shiurim ? scheduleTagMap(state.shiurim, scheduleDateISO, shiurimCtx) : null; } catch { return null; }
  }, [state?.shiurim, scheduleDateISO, shiurimCtx]);
  // Friday / Shabbos (src/shared/shabbosPage.js): one minute-clock for every Shabbos rule, so the Friday page leaves
  // on the very minute 'hide on Shabbos' slides do. The admin preview's ?previewAt= moves this clock only.
  const shabbosClock = _previewAt != null ? new Date(_previewAt + (clock.time.getTime() - _loadedAt)) : clock.time;
  const shabbosMinute = Math.floor(shabbosClock.getTime() / 60000);
  const zmanimToday = state?.cache?.zmanim?.guard || state?.cache?.zmanim?.today; // guard: only for the rules, when a TV without a connection can not know the times (src/shared/offlineDay.js)
  const zmanimFetchedAt = state?.cache?.zmanim?.fetchedAt;
  const shabbosKey = JSON.stringify(state?.settings?.shabbos ?? null);
  const shabbosNow = React.useMemo(() => {
    const at = new Date(shabbosMinute * 60000);
    const fresh = zmanimFresh(zmanimFetchedAt, at, { assumeFresh: _isDatePreview });
    const o = shabbosOptions(state?.settings);
    let rowType = null; let mode = 'normal';
    try {
      const p = phaseOf(at, zmanimToday, { erevHours: o.erevHours, motzeiMinutes: o.motzeiMinutes, fresh });
      rowType = rotationTypeFor(p, { mins: at.getHours() * 60 + at.getMinutes(), erevHours: o.erevHours });
      mode = screenModeFor(at, zmanimToday, state?.settings, { fresh });
    } catch { /* fail safe: normal screen, no Shabbos rows */ }
    return { at, fresh, rowType, mode };
  }, [shabbosMinute, zmanimToday, zmanimFetchedAt, shabbosKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const allSlides = React.useMemo(
    () => filterShabbosRows(buildRotation(state?.slides || [], ann.slides), shabbosNow.rowType)
      .map((sl) => (sl.type === 'SHABBOS' || sl.type === 'MOTZEI') && sl.hideOnShabbos ? { ...sl, hideOnShabbos: false } : sl)
      .filter((sl) => sl.type !== 'BIRTHDAYS' || birthdaysToday.length > 0)
      .filter((sl) => sl.type !== 'CHAZAN' || chazanHasSomething)
      .filter((sl) => sl.type !== 'DAILY_STORY' || hasStory)
      .filter((sl) => sl.type !== 'DAILY_LETTER' || hasLetter)
      .filter((sl) => sl.type !== 'MENU' || hasMenu)
      .filter((sl) => sl.type !== 'SHIURIM' || hasShiurim)
      .filter((sl) => sl.type !== 'SPEAKER' || hasSpeaker)
      .filter((sl) => sl.type !== 'OCCASION' || hasOccasion)
      .filter((sl) => sl.type !== 'AVERAGES' || hasAverages),
    [state?.slides, ann, birthdaysToday, chazanHasSomething, hasStory, hasMenu, hasShiurim, hasSpeaker, hasOccasion, hasAverages, shabbosNow.rowType],
  );
  const repeatedSlides = React.useMemo(() => withRepeat(allSlides, spotRepeat, 'OCCASION'), [allSlides, spotRepeat]);
  // Slides marked 'Hide on Shabbos and Yom Tov' drop out from candle lighting to nightfall (re-checked each minute).
  // A photo album without one photo that can be shown is left out for ten minutes, then tried again. Never the last slide.
  const [noPhotos, setNoPhotos] = useState({}); // album id -> until (ms)
  const handleNoPhotos = useCallback((slide) => { if (slide?.googleAlbumId) setNoPhotos((was) => ({ ...was, [slide.googleAlbumId]: Date.now() + 10 * 60_000 })); }, []);
  const noPhotosKey = Object.keys(noPhotos).filter((id) => noPhotos[id] > nowMs).sort().join('|');
  const rotationSlides = React.useMemo(() => {
    const list = withoutShabbosSlides(repeatedSlides, shabbosNow.at, zmanimToday);
    const bad = noPhotosKey ? noPhotosKey.split('|') : [];
    const rest = bad.length ? list.filter((sl) => !(sl.type === 'GOOGLE_PHOTOS_SLIDE' && bad.includes(sl.googleAlbumId))) : list;
    return rest.some((sl) => sl.enabled) ? rest : list;
  }, [repeatedSlides, shabbosNow.at, zmanimToday, noPhotosKey]);
  // During Shabbos itself (settings.shabbos.during): 'sign' = one still page, 'off' = blank, both only with exact
  // zmanim and back to normal at nightfall by themselves; a manual Freeze still wins over them.
  const shabbosCover = shabbosNow.mode === 'off' || shabbosNow.mode === 'sign' ? shabbosNow.mode : null;
  const birthdayNote = React.useMemo(
    () => (state?.roster?.birthdays?.rail === false ? null : railNote(birthdaysToday, state?.roster?.birthdays?.names)),
    [state?.roster, birthdaysToday],
  );
  // Freeze / Blank screen (src/shared/freeze.js): while one is in force it wins over takeovers, holds
  // and countdown overlays. The one exception is the admin's 'Emergency announcements still show'
  // setting, which lets a takeover in the Emergency style through.
  // Off-hours that begin while there is no connection: the page looks at the plan itself.
  const lostMinute = lost ? Math.floor(nowMs / 60000) : 0;
  const freezeView = React.useMemo(() => (lostMinute && state?.freezePlan ? kioskView(sanitizeConfig(state.freezePlan), lostMinute * 60000, state.settings?.location?.timezone) : state?.freeze), [state, lostMinute]);
  const freezeActive = freezeInForce(freezeView, clock.time.getTime()) ? freezeView.active : null;
  const freezeOn = !!freezeActive;
  // A Shabbos sign / screen-off covers like a freeze; an Emergency takeover still shows through when that setting is on.
  const coverOn = freezeOn || !!shabbosCover;
  const emergencyShows = coverOn && (freezeOn ? !!freezeView.emergency : freezeView?.emergency !== false) && isEmergencyTakeover(ann.takeover);
  const annTakeoverRaw = coverOn && !emergencyShows ? null : ann.takeover;

  // Countdown hype moments (src/shared/occasions.js takeoverFor(), takeover/OccasionTakeover.jsx): a full-canvas takeover
  // on a milestone day, in the final minute and at the zero moment. Same precedence as every takeover: a freeze or a
  // Shabbos cover hides it (it is never an emergency) and a real announcement takeover wins over it; it replaces the
  // Countdown's own virtual zero takeover (auto-occasion-*) when both are due. Only while the OCCASION slide row is on,
  // on the same clock as the rest of the Countdown (?previewAt= / ?previewDate= move it).
  const occClockMs = clock.time.getTime() + occasionOffset;
  const occSlideOn = !!state?.slides?.some?.((sl) => sl?.type === 'OCCASION' && sl.enabled !== false);
  let occTkRaw = null;
  if (!coverOn && occSlideOn && state?.occasions && typeof OccasionsLib.takeoverFor === 'function') {
    try {
      const at = new Date(occClockMs);
      occTkRaw = OccasionsLib.takeoverFor(state.occasions, at, { ...occasionCtx(state.settings, state.cache, at), slideOn: true }) || null;
    } catch { occTkRaw = null; }
  }
  const occTkKey = occTkRaw ? JSON.stringify(occTkRaw) : '';
  const occTk = React.useMemo(() => occTkRaw, [occTkKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const isAutoOccasion = (t) => typeof t?.id === 'string' && t.id.startsWith('auto-occasion-');
  const occTakeover = occTk && (!annTakeoverRaw || isAutoOccasion(annTakeoverRaw)) ? occTk : null;
  const annTakeover = occTakeover ? null : annTakeoverRaw;
  // Live moments (takeover/OccasionMoment.jsx; state.occasionMoment, SSE occasion-moment): fired by the admin, real time
  // only, auto-end at `until`. Hidden by a freeze / Shabbos cover (like any non-emergency takeover) and while an emergency
  // takeover shows; drawn ABOVE a normal announcement takeover and the Countdown's own takeovers (it lasts seconds).
  // the server clears the moment at `until`; a 'ten' keeps its short burst tail locally (a manual Stop before then ends it at once)
  const lastMomentRef = useRef(null);
  if (state?.occasionMoment) lastMomentRef.current = state.occasionMoment;
  else if (lastMomentRef.current && clock.time.getTime() < lastMomentRef.current.until - 1500) lastMomentRef.current = null;
  const momentRaw = state?.occasionMoment || lastMomentRef.current;
  const momentOn = !coverOn && !(annTakeoverRaw && isEmergencyTakeover(annTakeoverRaw)) && momentShowing(momentRaw, clock.time.getTime());
  const occNameFor = React.useCallback((key) => {
    const id = String(key || '').split('|')[0];
    const o = id && Array.isArray(state?.occasions?.occasions) ? state.occasions.occasions.find((x) => x.id === id) : null;
    return o && (o.nameEn || o.nameHe) ? { en: o.nameEn || '', he: o.nameHe || '' } : null;
  }, [state?.occasions]);
  let momentSound = null;
  try {
    if (momentOn && typeof OccasionsLib.soundFor === 'function') momentSound = OccasionsLib.soundFor(OccasionsLib.normalizeSettings(state?.occasions?.settings), null, 'moment');
  } catch { momentSound = null; }
  // what every 'is a takeover on top?' check reads (rotation pause, banner, up-next, reader hold, the report)
  const takeover = annTakeover || occTakeover || (momentOn ? momentRaw : null);

  // Newest "pause everything else" slide replaces the slide area.
  const holdSlide = React.useMemo(() => (!coverOn && ann.holds[0] ? toRotationSlide(ann.holds[0]) : null), [ann, coverOn]);

  // Takeovers, holds, a freeze and the Shabbos sign / screen-off pause the rotation timer; banners never do.
  // The Video layout (src/screen/videoLayout/, docs/specs/07-SCENES.md): off unless settings.videoLayout.on. While it plays,
  // the rotation runs its frames instead of the pages; everything around the rotation (pause, preview, report) is shared.
  const vlSession = React.useMemo(() => {
    if (!state || !isScheduleSlideOn(state.slides)) return false;
    return !!computeStageNow({
      today: timerEntries, yesterday: expandForTimers(getEffectiveSchedule(state.schedule, state.scheduleDates, addDaysISO(scheduleDateISO, -1)).entries, scheduleGroups),
      categories: effectiveSchedule.categories, nowMins: menuNow.getHours() * 60 + menuNow.getMinutes(),
    }).session;
  }, [state?.slides, state?.schedule, state?.scheduleDates, timerEntries, menuNow]); // eslint-disable-line react-hooks/exhaustive-deps
  const vlNotes = React.useMemo(() => ann.notes.map(toNoteRow), [ann]);
  const vl = useVideoLayout({
    state, preview: _isPreview || _isDatePreview, force: _tryLayout, portrait: state?.settings?.orientation === 'portrait', clockMs: menuClock.getTime(), dateISO: scheduleDateISO,
    slides: rotationSlides, entries: timerEntries, categories: effectiveSchedule.categories, zmanimToday, zmanimFresh: shabbosNow.fresh, notes: vlNotes, birthdayNote,
    inSession: vlSession, shiurimCtx, tz: menuTz, slidesAll: state?.slides, lost,
  });
  const [signIn, setSignIn] = useState(false); // 'Sign in on the TV' (admin): the video's own site, full size and usable
  const vlReload = useRef(vl.reload);
  vlReload.current = vl.reload;
  const slideRotation = useSlideRotation(vl.slides || rotationSlides, { paused: !!takeover || !!holdSlide || coverOn, next: vl.next });

  // Keep a ref to slideRotation so SSE handler always has the latest
  const slideRotationRef = useRef(slideRotation);
  slideRotationRef.current = slideRotation;

  // Live Preview 'Follow the TV' (default ON, remembered per browser; the admin toggles it by postMessage).
  const reported = useRef({ key: null, at: 0, on: null, asked: {} }); // cloud version: the last slide report, and the seconds slides asked for themselves
  const followRef = useRef({ on: _isPreview ? readFollowSetting() : false, payload: null, at: 0, seeded: false });
  const applyFollowRef = useRef(() => {});
  applyFollowRef.current = () => {
    const f = followRef.current;
    if (!_isPreview || !f.payload) return;
    const sr = slideRotationRef.current;
    const report = { ...f.payload, elapsedMs: (f.payload.elapsedMs || 0) + (Date.now() - f.at) };
    const t = followTarget(hasLine() ? walkReport(report) : report, sr.enabledSlides.map((x) => x.id));
    if (!t) return;
    f.seeded = true;
    sr.seekTo(t.index, t.elapsedMs);
    sr.setIsPaused(t.paused);
  };

  // Touch (admin > Health > Live link). The real TV: with "Touch on the main screen" off, web-page slides ignore
  // touch (iframes read --tt-pe). The public live view (/live/*): swipe/tap/zoom controls on the viewer's OWN copy.
  const touchFlags = state?.touch || {};
  const isLiveView = /^\/live(\/|$)/.test(window.location.pathname);
  const tvTouchOff = !_isPreview && touchFlags.screen === false;
  useEffect(() => {
    const root = document.documentElement;
    if (tvTouchOff) root.style.setProperty('--tt-pe', 'none'); else root.style.removeProperty('--tt-pe');
    return () => root.style.removeProperty('--tt-pe');
  }, [tvTouchOff]);
  const [liveFollow, setLiveFollow] = useState(true);
  const liveMove = (fn) => { followRef.current.on = false; setLiveFollow(false); fn(slideRotationRef.current); };
  const liveBack = () => { followRef.current.on = true; setLiveFollow(true); applyFollowRef.current(); };

  // A slide that throws while rendering is caught by SlideErrorBoundary
  // (renders nothing); skip to the next slide after a short pause. The delay
  // stops a rotation where every slide is broken from spinning hot.
  const slideErrorTimer = useRef(null);
  const handleSlideError = useCallback(() => {
    clearTimeout(slideErrorTimer.current);
    slideErrorTimer.current = setTimeout(() => slideRotationRef.current.advance(), 1000);
  }, []);
  useEffect(() => () => clearTimeout(slideErrorTimer.current), []);

  // Fetch initial state with retry
  // Date preview mode: fetch from /api/preview-state?date=YYYY-MM-DD (no SSE, no retry loop)
  useEffect(() => {
    if (_isDatePreview) {
      fetch(`/api/preview-state?date=${encodeURIComponent(_previewDate)}`)
        .then(res => {
          if (!res.ok) throw new Error(`Server returned ${res.status}`);
          return res.json();
        })
        .then(data => {
          setState(data);
          setLoadError(null);
          setLoading(false);
        })
        .catch(err => {
          console.error('[App] Failed to fetch preview state:', err);
          setLoadError(`Preview failed: ${err.message}`);
          setLoading(false);
        });
      return;
    }

    let retryCount = 0;
    let timer;
    const fetchState = () => {
      fetch('/api/state')
        .then(res => {
          if (!res.ok) throw new Error(`Server returned ${res.status}`);
          const copy = !!res.headers.get('x-tt-saved'); // no connection: this TV's own copy (cloud version)
          if (copy) learnFromCopy(res); else learnServerTime(res);
          return res.json().then((data) => { if (!copy && hasLine() && !_isPreview) keepCopy(res, data); return { data, copy }; });
        })
        .then(({ data, copy }) => {
          if (copy && data.countdown && !(new Date(data.countdown.targetTime).getTime() > serverNow())) data.countdown = null; // it ended meanwhile
          setState(prev => (copy && prev ? prev : data));
          setCountdown(prev => reconcileCountdown(prev, data?.countdown));
          setLoadError(null);
          setLoading(false);
        })
        .catch(err => {
          console.error('[App] Failed to fetch initial state:', err);
          retryCount++;
          if (retryCount < 5) {
            setLoadError(`Loading failed, retrying... (attempt ${retryCount + 1})`);
            timer = setTimeout(fetchState, 3000);
          } else {
            setLoadError('Cannot connect to server. Check that the server is running.');
            setLoading(false);
          }
        });
    };
    fetchState();
    return () => clearTimeout(timer);
  }, []);

  // Start-up animation (public/splash/) fades out once the first state is in.
  useEffect(() => { if (!loading) window.ttSplash?.done(); }, [loading]);

  // SSE event handler
  const handleSSE = useCallback((event) => {
    const { type, data } = event;
    switch (type) {
      case 'settings-update':
        setState(prev => prev ? { ...prev, settings: data } : prev);
        break;
      case 'slides-update':
        setState(prev => prev ? { ...prev, slides: data } : prev);
        break;
      case 'messages-update':
        setState(prev => prev ? { ...prev, messages: data } : prev);
        break;
      case 'pinned-update':
        setState(prev => prev ? { ...prev, pinned: data } : prev);
        break;
      case 'announcements-update':
        setState(prev => prev ? { ...prev, announcements: data } : prev);
        break;
      case 'custom-days-update':
        setState(prev => prev ? { ...prev, customDays: data } : prev);
        break;
      case 'google-albums-update':
        setState(prev => prev ? { ...prev, googleAlbums: data } : prev);
        break;
      case 'google-photos-update':
        // A photo sync completed — force re-fetch of state to get updated album data
        fetch('/api/state').then(r => (r.ok && !r.headers.get('x-tt-saved') ? r.json() : Promise.reject(new Error('no answer')))).then(d => setState(prev => prev ? { ...d, _blank: prev._blank } : d)).catch(() => {});
        break;
      case 'cache-refresh':
        setState(prev => prev ? { ...prev, cache: data } : prev);
        break;
      case 'schedule-update':
        setState(prev => prev ? { ...prev, schedule: data } : prev);
        break;
      case 'schedule-dates-update':
        setState(prev => prev ? { ...prev, scheduleDates: data } : prev);
        break;
      case 'freeze-update':
        setState(prev => prev ? { ...prev, freeze: data, freezePlan: null } : prev); // (the plan comes with the next full state)
        break;
      case 'daily-words-update':
        setState(prev => prev ? { ...prev, dailyWords: data } : prev);
        break;
      case 'daily-stories-update':
        setState(prev => prev ? { ...prev, dailyStories: data } : prev);
        break;
      case 'daily-letters-update':
        setState(prev => prev ? { ...prev, dailyLetters: data } : prev);
        break;
      case 'menu-update':
        setState(prev => prev ? { ...prev, menu: data } : prev);
        break;
      case 'averages-update':
        setState(prev => prev ? { ...prev, averages: data } : prev);
        break;
      case 'shiurim-update':
        setState(prev => prev ? { ...prev, shiurim: data } : prev);
        break;
      case 'occasion-moment':
        setState(prev => prev ? { ...prev, occasionMoment: data?.moment || null } : prev);
        break;
      case 'occasions-update':
        setState(prev => prev ? { ...prev, occasions: data } : prev);
        break;
      case 'chazan-update':
        setState(prev => prev ? { ...prev, chazan: data } : prev);
        break;
      case 'roster-update':
        setState(prev => prev ? { ...prev, roster: data } : prev);
        break;
      case 'rss-update':
        if (data?.feedId) {
          setRssCache(prev => ({ ...prev, [data.feedId]: data }));
        }
        break;
      case 'rss-feeds-update':
        setState(prev => prev ? { ...prev, rssFeeds: data } : prev);
        break;
      case 'fonts-update':
        setState(prev => prev ? { ...prev, fonts: data } : prev);
        break;
      case 'countdown-start':
        setCountdown(normalizeCountdown(data));
        break;
      case 'countdown-end':
        setCountdown(null);
        break;
      case 'screen-command': {
        // Commands are for the REAL screen. The Live Preview is its own copy: it follows the TV through
        // `screen-slide` reports (or runs free), so it ignores them, except Blank while it follows.
        if (_isPreview && !(data?.action === 'blank' && followRef.current.on)) break;
        reported.current.at = 0;
        const sr = slideRotationRef.current;
        switch (data?.action) {
          case 'pause':
            sr.setIsPaused(true);
            break;
          case 'resume':
            sr.setIsPaused(false);
            break;
          case 'advance':
            sr.advance();
            break;
          case 'previous':
            sr.previous();
            break;
          case 'blank':
            setState(prev => prev ? { ...prev, _blank: !prev._blank } : prev);
            break;
        }
        break;
      }
      case 'video-link-update':
        // the private address never travels in an event: the TV asks for it again (a preview only learns that one is saved)
        if (_isPreview || _isDatePreview) fetch('/api/state').then((x) => x.json()).then((d) => setState((prev) => (prev ? { ...prev, videoLink: d.videoLink } : prev))).catch(() => {});
        else if (typeof data?.setup === 'boolean') setSignIn(data.setup);
        else vlReload.current(data?.reload === true);
        break;
      case 'kiosk-reload':
        // The server's watchdog saw this screen stop painting: start the page over (the real screen only).
        if (!_isPreview && !_isDatePreview) window.location.reload();
        break;
      case 'screen-slide':
        // Live Preview only (the server never sends this to the real screen): where the TV is right now.
        if (!_isPreview) break;
        followRef.current.payload = data;
        followRef.current.at = Date.now();
        if (followRef.current.on || !followRef.current.seeded) applyFollowRef.current();
        try { window.parent.postMessage({ tachtach: 'tv-slide' }, window.location.origin); } catch { /* not framed */ }
        break;
      case 'connected':
        break;
      default:
        break;
    }
  }, []);

  // Full state sync — called on SSE reconnect and every 30s as a fallback
  const handleFullState = useCallback((data) => {
    setCountdown(prev => reconcileCountdown(prev, data?.countdown));
    setState(prev => {
      if (!prev) return data;
      // Merge full state but preserve local-only keys like _blank
      return { ...data, _blank: prev._blank };
    });
  }, []);

  const { status: sseStatus } = useSSE(handleSSE, handleFullState, { enabled: !_isDatePreview });
  useAliveReport(!_isPreview && !_isDatePreview, noPhotosKey); // "I am painting": the server restarts a frozen screen (src/server/kioskWatchdog.js)

  // Report slide state to server on every slide change (real screen only, not preview or date preview).
  // The server stamps its own clock and rebroadcasts it to the admin Live Preview as `screen-slide`.
  // Anything that restarts the slide timer (new slide, pause/resume, a takeover or freeze ending, a slide asking
  // for a longer duration, the slide list changing) is a new report, so the preview re-syncs and never drifts.
  const heldBy = freezeOn ? 'freeze' : shabbosCover ? `shabbos-${shabbosCover}` : takeover ? 'takeover' : holdSlide ? 'hold' : null;
  const overlay = countdown ? 'countdown' : null;
  const rotationListKey = slideRotation.enabledSlides.map((s) => s.id).join('|');
  useEffect(() => {
    if (_isPreview || _isDatePreview) return;
    if (hasLine()) { // cloud: an ordinary next slide is no news (each report would wake the school); the preview walks the list itself (walkReport)
      const r = reported.current; const on = slideRotation.currentSlide;
      if (on && r.on === on.id && slideRotation.duration !== slideMs(on)) r.asked[on.id] = slideRotation.duration; // (in its first moment a slide still has the seconds of the one before)
      r.on = on?.id ?? null;
      const key = [slideRotation.isPaused, JSON.stringify(toList(slideRotation.enabledSlides, r.asked)), heldBy, overlay].join('~');
      if (key === r.key && Date.now() - r.at < SLOW_MS) return;
      Object.assign(r, { key, at: Date.now() });
    }
    fetch('/api/screen/report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        slideIndex: slideRotation.currentIndex,
        slideId: slideRotation.currentSlide?.id ?? null,
        isPaused: slideRotation.isPaused,
        durationMs: slideRotation.duration,
        slides: toList(slideRotation.enabledSlides, reported.current.asked),
        held: !!heldBy,
        heldBy,
        overlay,
      }),
    }).catch(() => {});
  }, [slideRotation.currentIndex, slideRotation.isPaused, slideRotation.duration, rotationListKey, heldBy, overlay]);

  // Tell the server the real screen size (device pixels, dpr, orientation, canvas) so the admin's
  // Media page can say "best size for this screen". Real screen only; on load, on resize (settled)
  // and every 5 min, because the server keeps it in memory only.
  useEffect(() => {
    if (_isPreview || _isDatePreview) return undefined;
    let timer = null;
    const send = () => {
      const dpr = window.devicePixelRatio || 1;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const portrait = vh > vw;
      const baseW = portrait ? 900 : 1600;
      const baseH = portrait ? 1600 : 900;
      const scale = Math.min(vw / baseW, vh / baseH) || 1;
      fetch('/api/screen/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          display: {
            width: Math.round(vw * dpr), height: Math.round(vh * dpr), dpr,
            orientation: portrait ? 'portrait' : 'landscape',
            canvas: { width: Math.round(vw / scale), height: Math.round(vh / scale) },
          },
        }),
      }).catch(() => {});
    };
    const onResize = () => { clearTimeout(timer); timer = setTimeout(send, 1500); };
    send();
    window.addEventListener('resize', onResize);
    const every = setInterval(send, 5 * 60 * 1000);
    return () => { clearTimeout(timer); clearInterval(every); window.removeEventListener('resize', onResize); };
  }, []);

  // Admin Live Preview remote control. The admin page (same origin) drives only THIS
  // preview iframe — it never touches the real TV — and gets the slide list back to
  // show "Slide 3 of 9". Commands: next / prev / pause / resume / goto(index).
  useEffect(() => {
    if (!_isPreview || _isDatePreview) return undefined;
    const onMessage = (e) => {
      const m = e.data;
      if (e.origin !== window.location.origin || e.source !== window.parent || m?.tachtach !== 'preview-control') return;
      if (m.action === 'edit-mode') {
        // click-to-edit (admin only): hold this PREVIEW on the slide being edited, put the old follow mode back afterwards
        const f = followRef.current;
        if (m.on === true) { if (f.editPrev === undefined) f.editPrev = f.on; f.on = false; slideRotationRef.current.setIsPaused(true); }
        else if (f.editPrev !== undefined) { f.on = f.editPrev; f.editPrev = undefined; slideRotationRef.current.setIsPaused(false); if (f.on) applyFollowRef.current(); }
        return;
      }
      if (m.action === 'follow') {
        followRef.current.on = m.on !== false;
        if (followRef.current.on) applyFollowRef.current();
        return;
      }
      const sr = slideRotationRef.current;
      const n = sr.enabledSlides.length;
      if (!n) return;
      switch (m.action) {
        case 'next': sr.advance(); break;
        case 'prev': sr.goToSlide((sr.currentIndex - 1 + n) % n); break;
        case 'pause': sr.setIsPaused(true); break;
        case 'resume': sr.setIsPaused(false); break;
        case 'goto': if (Number.isInteger(m.index)) sr.goToSlide(m.index); break;
        default: break;
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  // Click-to-edit: only ever starts inside the admin preview frame (never the TV, never /live); see src/screen/previewEdit/.
  useEffect(() => startPreviewEdit(), []);

  const previewSlideKey = slideRotation.enabledSlides.map((s) => s.id).join('|');
  useEffect(() => {
    if (!_isPreview || _isDatePreview || window.parent === window) return;
    window.parent.postMessage({
      tachtach: 'preview-state',
      index: slideRotation.currentIndex,
      paused: slideRotation.isPaused,
      follow: followRef.current.on,
      slides: slideRotation.enabledSlides.map((s) => ({ id: s.id, type: s.type, label: s.label || '', url: s.embedUrl || '' })),
    }, window.location.origin);
  }, [slideRotation.currentIndex, slideRotation.isPaused, previewSlideKey]);

  // The preview's own slide list changed (or loaded after the first TV report): line up with the TV again.
  useEffect(() => { if (_isPreview && followRef.current.payload && (followRef.current.on || !followRef.current.seeded)) applyFollowRef.current(); }, [previewSlideKey]);

  // ── Design: theme (manual, or zmanim day/night), fonts, rail, layout ──────
  const settings = state?.settings || {};
  const todayZmanim = state?.cache?.zmanim?.today || {};
  const nowDate = clock.time;
  const active = resolveActiveTheme(settings, todayZmanim, nowDate);
  const phase = dayPhase(todayZmanim, nowDate);
  const tokens = getTokens(active.themeId, settings.customTheme);
  const visibility = settings.visibility || {};

  // Loading / fatal error state
  if (loading || (!state && loadError)) {
    return (
      <div style={{
        width: '100%', height: '100vh', background: '#111214', display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center', gap: '12px', color: '#ECEDEF',
        fontFamily: "'Manrope Variable', 'Manrope', sans-serif", fontSize: '20px',
      }}>
        {loadError ? (
          <>
            <span style={{ color: '#F08A7E', fontSize: '16px' }}>{loadError}</span>
            {!loading && (
              <button onClick={() => window.location.reload()} style={{
                marginTop: '8px', padding: '8px 24px', background: '#F0B44C', color: '#111214',
                border: 'none', borderRadius: '8px', fontSize: '14px', cursor: 'pointer',
              }}>Retry</button>
            )}
          </>
        ) : <span style={{ opacity: 0.7 }}>Loading…</span>}
      </div>
    );
  }

  // After a power cut without internet a stick may not know what day it is. Then nothing is claimed and nothing moves, on Shabbos either.
  if (onTv && timeUnknown()) return <NoTime />;

  // Blank screen mode
  if (state?._blank) {
    return <div style={{ width: '100%', height: '100vh', background: '#000' }} />;
  }

  const isFullscreen = (holdSlide || slideRotation.currentSlide)?.fullscreen === true;
  const isPortrait = settings.orientation === 'portrait';
  const railSide = (settings.layout?.railSide || settings.clockSide) === 'right' ? 'right' : 'left';

  // Preview iframes (admin) say so, so nobody mistakes the frozen preview for a broken one.
  const freezeHint = _isPreview && freezeOn ? (
    <div style={{
      position: 'absolute', top: 8, left: 8, zIndex: 9998, background: 'var(--accent)', color: 'var(--onAccent)',
      fontFamily: 'var(--f-en)', fontSize: 14, fontWeight: 700, padding: '4px 12px', borderRadius: 8,
    }}>Preview of frozen screen</div>
  ) : null;

  // Blank / Logo only / Message: one full-screen view, everything else unmounted (no rail, banner or slide
  // underneath, nothing animating). Mode 'freeze' falls through to the normal screen with the rotation stopped.
  if (freezeActive && coversScreen(freezeActive.mode)) {
    return (
      <ScreenScaler portrait={isPortrait}>
        <DesignRoot
          settings={settings} fontsList={state?.fonts} themeId={active.themeId} phase={phase} portrait={isPortrait}
          style={{ position: 'absolute', inset: 0 }}
        >
          <FrozenScreen freeze={freezeActive} credit={settings.credit} portrait={isPortrait} motion={settings.motion} />
          {emergencyShows && <AnnouncementTakeover item={ann.takeover} tokens={tokens} clock={clock} />}
          {freezeHint}
        </DesignRoot>
      </ScreenScaler>
    );
  }

  // Shabbos sign / screen off: one full-screen view like a freeze (nothing else mounted, nothing animating).
  if (shabbosCover) {
    const signModel = shabbosCover === 'sign' ? shabbosPageState(shabbosClock, { zmanim: zmanimToday, fresh: shabbosNow.fresh, settings, parsha: state?.cache?.parsha, variant: 'sign' }) : null;
    return (
      <ScreenScaler portrait={isPortrait}>
        <DesignRoot
          settings={settings} fontsList={state?.fonts} themeId={active.themeId} phase={phase} portrait={isPortrait}
          style={{ position: 'absolute', inset: 0 }}
        >
          {shabbosCover === 'sign'
            ? <ShabbosSign model={signModel} portrait={isPortrait} />
            : <FrozenScreen freeze={{ mode: 'blank' }} portrait={isPortrait} />}
          {emergencyShows && <AnnouncementTakeover item={ann.takeover} tokens={tokens} clock={clock} />}
          {_isPreview && (
            <div style={{
              position: 'absolute', top: 8, left: 8, zIndex: 9998, background: 'var(--accent)', color: 'var(--onAccent)',
              fontFamily: 'var(--f-en)', fontSize: 14, fontWeight: 700, padding: '4px 12px', borderRadius: 8,
            }}>{shabbosCover === 'sign' ? 'Preview: the Good Shabbos sign (until nightfall)' : 'Preview: screen off for Shabbos (back on at nightfall)'}</div>
          )}
        </DesignRoot>
      </ScreenScaler>
    );
  }

  // Up-next card: only when a schedule item starts within rail.upNextMinutes
  // (default 5) of now, from the effective per-date schedule. Never on the
  // schedule page, which already shows the next item.
  const upNextWindow = Number(settings.rail?.upNextMinutes) > 0 ? Number(settings.rail.upNextMinutes) : 5;
  const onSchedulePage = (holdSlide || slideRotation.currentSlide)?.type === 'SCHEDULE';
  let upNext = null;
  // Owner rule: with the Schedule slide switched off, no schedule-driven updates.
  // visibility.upNext === false (Look & Settings > What shows) turns the card off altogether.
  if (isScheduleSlideOn(state?.slides) && !onSchedulePage && !takeover && settings.visibility?.upNext !== false) {
    const nowM = nowDate.getHours() * 60 + nowDate.getMinutes();
    const next = (timerEntries || [])
      .filter((e) => e.enabled !== false)
      .map((e) => ({ e, v: toMinutes(e.time) }))
      .filter((o) => o.v != null && o.v > nowM && o.v - nowM <= upNextWindow)
      .sort((a, b) => a.v - b.v)[0];
    if (next) {
      const left = next.v - nowM;
      const secsLeft = Math.max(0, next.v * 60 - (nowM * 60 + nowDate.getSeconds()));
      upNext = {
        name: next.e.name, nameHe: next.e.nameHe, startMins: next.v,
        chazan: chazanNamesFor(state?.chazan, scheduleDateISO, state?.customDays)?.[tefilaOfEntry(next.e, effectiveSchedule.categories)] || null, minsLeft: left, secsLeft,
        // live countdown option (rail.upNextCountdown): the ring then follows seconds too
        fraction: settings.rail?.upNextCountdown ? 1 - secsLeft / (upNextWindow * 60) : 1 - left / upNextWindow,
        countdown: !!settings.rail?.upNextCountdown,
      };
    }
  }

  // Attention stages 2 and 3 (src/shared/stageNow.js): "X just started" banner and the rail's
  // "Now in session" badge. Computed here from the effective schedules of today and yesterday
  // (a block can run past midnight); same gating as the up-next card.
  let stageNow = { started: null, session: null };
  if (isScheduleSlideOn(state?.slides)) {
    const yISO = addDaysISO(scheduleDateISO, -1);
    stageNow = computeStageNow({
      today: timerEntries,
      yesterday: expandForTimers(getEffectiveSchedule(state?.schedule, state?.scheduleDates, yISO).entries, scheduleGroups),
      categories: effectiveSchedule.categories,
      nowMins: nowDate.getHours() * 60 + nowDate.getMinutes() + nowDate.getSeconds() / 60,
    });
  }

  // Rail card 'Mincha chazan: Moshe' from railMinutes before that davening until it starts. Only when the rail has room
  // (no up-next card, and at most one other side note); never on a takeover.
  const chazanTimesToday = chazanTimes(effectiveSchedule.entries, effectiveSchedule.categories, toMinutes); // cheap: no hook after the freeze early return
  const chazanNote = (!upNext && !takeover && ann.notes.length + (birthdayNote ? 1 : 0) < sideNotesLimits(settings).max)
    ? chazanRailNote(state?.chazan, scheduleDateISO, nowDate.getHours() * 60 + nowDate.getMinutes(), chazanTimesToday, state?.customDays)
    : null;

  const rail = (
    <Rail
      clock={clock}
      cache={state?.cache || {}}
      settings={settings}
      customDays={state?.customDays}
      notes={[...(birthdayNote ? [birthdayNote] : []), ...(chazanNote ? [chazanNote] : []), ...ann.notes.map(toNoteRow)]}
      upNext={upNext}
      session={stageNow.session}
      weather={state?.cache?.weather}
      credit={settings.credit}
      portrait={isPortrait}
      side={railSide}
      now={nowDate}
    />
  );

  // AutoScroll readers (Hayom Yom, long sicha/letter) stop while the rotation is paused (admin preview Pause),
  // frozen, or a takeover is on top: animation-play-state via [data-reader-hold] (src/screen/design/reader.js).
  const readerHold = slideRotation.isPaused || freezeOn || !!takeover;
  const curType = (holdSlide || slideRotation.currentSlide)?.type;
  const shabbosModel = curType === 'SHABBOS' || curType === 'MOTZEI'
    ? shabbosPageState(shabbosClock, { zmanim: zmanimToday, fresh: shabbosNow.fresh, settings, parsha: state?.cache?.parsha })
    : null;
  const rightColumn = (
    <div data-reader-hold={readerHold ? '1' : '0'} style={{ display: 'contents' }}>
    <SlideErrorBoundary
      resetKey={`${slideRotation.currentSlide?.id}-${slideRotation.currentIndex}-${countdown?.id || ''}`}
      onError={handleSlideError}
    >
      <SlideCarousel
        currentSlide={slideRotation.currentSlide}
        currentIndex={slideRotation.currentIndex}
        cache={state?.cache || {}}
        tokens={tokens}
        settings={settings}
        hold={holdSlide}
        onVideoEnded={slideRotation.advance}
        onNoPhotos={handleNoPhotos}
        onRequestDuration={slideRotation.currentSlide?.vlBig === 'short' ? undefined : slideRotation.setOverrideDuration}
        googleAlbums={state?.googleAlbums || []}
        schedule={effectiveSchedule}
        countdown={!freezeOn && countdown?.mode === 'slide' && !vl.playing ? countdown : null}
        onCountdownComplete={() => setCountdown(null)}
        credit={settings.credit}
        rssCache={rssCache}
        rssFeeds={state?.rssFeeds || []}
        dailyWords={state?.dailyWords}
        dailyStories={state?.dailyStories}
        dailyLetters={state?.dailyLetters}
        menu={state?.menu}
        menuNow={menuNow}
        menuTz={menuTz}
        averages={state?.averages}
        shiurim={state?.shiurim}
        shiurimCtx={shiurimCtx}
        shiurTags={shiurTags}
        occasions={state?.occasions}
        occasionOffset={occasionOffset + serverAhead()}
        roster={state?.roster}
        chazan={state?.chazan}
        customDays={state?.customDays}
        shabbosModel={shabbosModel}
        dateISO={scheduleDateISO}
        portrait={isPortrait}
        portraitLayout={settings.portraitLayout || 'compact'}
      />
    </SlideErrorBoundary>
    </div>
  );

  const liveBanners = ann.banners.map(toBannerRow);
  // "X just started" replaces the banner row for its few minutes; other banners come back after.
  const banner = stageNow.started && !takeover ? (
    <StageBanner started={stageNow.started} />
  ) : liveBanners.length > 0 ? (
    <Banner banners={liveBanners} bannerSettings={settings.banner} motion={freezeOn ? 'minimal' : settings.motion} />
  ) : null;

  const liveUi = isLiveView && !_isDatePreview && touchFlags.live !== false ? (
    <LiveControls
      slides={slideRotation.enabledSlides}
      index={slideRotation.currentIndex}
      paused={slideRotation.isPaused}
      following={liveFollow}
      currentType={slideRotation.currentSlide?.type}
      onPrev={() => liveMove((sr) => { const n = sr.enabledSlides.length; if (n) sr.goToSlide((sr.currentIndex - 1 + n) % n); })}
      onNext={() => liveMove((sr) => sr.advance())}
      onPause={() => liveMove((sr) => sr.setIsPaused(!sr.isPaused))}
      onGoto={(i) => liveMove((sr) => sr.goToSlide(i))}
      onLive={liveBack}
    />
  ) : null;

  // ?perf=1 only (TV-stick speed test): which page is up now, for the meter's table
  const perfLabel = !PERF_ON ? null
    : freezeOn ? 'Frozen / blank'
      : annTakeover ? `Full screen: ${annTakeover.look?.style || 'default'}`
        : occTakeover ? 'Countdown full screen'
          : momentOn ? 'Countdown moment'
            : countdown?.mode === 'takeover' ? 'Countdown overlay'
              : `${curType || '?'}${slideRotation.currentSlide?.fullscreen ? ' (full)' : ''}`;

  return (
    <>
    {PERF_ON && <PerfMeter label={perfLabel} />}
    <ScreenScaler portrait={isPortrait}>
      <DesignRoot
        settings={settings}
        fontsList={state?.fonts}
        themeId={active.themeId}
        phase={phase}
        upNext={!!upNext}
        portrait={isPortrait}
        style={{ position: 'absolute', inset: 0 }}
      >
        {vl.active ? (
          <VideoLayout
            vl={vl}
            rail={<VideoRail clock={clock} cache={state?.cache || {}} settings={settings} style={vl.opts.rail} line={vl.line} upNext={upNext} weather={state?.cache?.weather} credit={settings.credit} side={railSide}
              notes={vl.playing ? [] : [...(birthdayNote ? [birthdayNote] : []), ...ann.notes.map(toNoteRow)]} />}
            page={slideRotation.currentSlide?.type === 'VL_STRIP' && !holdSlide ? null : rightColumn}
            banner={banner}
            slide={holdSlide || slideRotation.currentSlide}
            covered={signIn || !!takeover || !!holdSlide || freezeOn || countdown?.mode === 'takeover'}
            pinned={countdown?.mode === 'slide' && !freezeOn ? { kind: 'count', title: '', big: '', label: `until ${countdown.eventName || countdown.eventNameHe}`, untilMs: new Date(countdown.targetTime).getTime() } : null}
            held={readerHold}
            side={railSide}
            fullscreen={isFullscreen}
            onRequestDuration={slideRotation.setOverrideDuration}
          />
        ) : (
        <Layout
          leftColumn={rail}
          rightColumn={rightColumn}
          banner={banner}
          theme={active.themeId}
          tokens={tokens}
          fullscreen={isFullscreen}
          credit={settings.credit}
          currentSlideId={(holdSlide || slideRotation.currentSlide)?.id ?? null}
          clockSide={railSide}
          portrait={isPortrait}
        />
        )}
        <AnnouncementTakeover item={annTakeover} tokens={tokens} clock={clock} />
        <OccasionTakeoverLayer tk={occTakeover} clockMs={occClockMs} />
        {momentOn && <OccasionMomentLayer moment={momentRaw} nowMs={clock.time.getTime()} nameFor={occNameFor} sound={momentSound} />}
        {!freezeOn && countdown?.mode === 'takeover' && (
          <CountdownOverlay countdown={countdown} tokens={tokens} onComplete={() => setCountdown(null)} />
        )}
        <HiddenAccess tokens={tokens} />
        {freezeHint}

        {_isDatePreview && (
          <div style={{
            position: 'absolute', top: 0, left: 0, right: 0, zIndex: 9999, background: 'var(--accent)', color: 'var(--onAccent)',
            fontFamily: 'var(--f-en)', fontSize: 14, fontWeight: 700, textAlign: 'center', padding: '6px 16px',
          }}>
            Preview — {_previewAt != null ? `${_previewAtRaw.replace('T', ' ')} (time runs from here)` : _previewDate}
          </div>
        )}

        {onTv && lost && nowMs - contact.current > SIGN_MS && <OfflineSign text={lastUpdated(contact.current, nowMs)} />}
        {sseStatus === 'disconnected' && !onTv && (
          <div style={{
            position: 'absolute', bottom: 8, left: 8, display: 'flex', alignItems: 'center', gap: 6,
            padding: '4px 10px', borderRadius: 8, background: 'rgba(0,0,0,.7)', zIndex: 9000,
          }}>
            <div style={{ width: 8, height: 8, borderRadius: '50%', background: '#EF4444' }} />
            <span style={{ fontFamily: 'var(--f-en)', fontSize: 12, color: 'rgba(255,255,255,.7)' }}>Disconnected</span>
          </div>
        )}
      </DesignRoot>
    </ScreenScaler>
    {liveUi}
    {signIn && <VideoSignIn onDone={() => { setSignIn(false); vl.reload(true); }} />}
    </>
  );
}
