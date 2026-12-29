import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { videoLayoutOptions, buildPlan, nextIndex, videoRestNow, inVideoHours, parseVideoLink, dayLine } from '../../shared/videoLayout.js';
import { stripModel, isHotDay } from '../../shared/stripModels.js';
import { ctxFrom } from '../../shared/occasions.js';
import { zmanimPageRows, pickZmanimDays } from '../../shared/zmanimPage.js';
import { fastCardFor } from '../../shared/fastDays.js';
import { minutesOf } from '../../shared/scheduleResolution.js';
import { isScheduleSlideOn } from '../../shared/scheduleDays.js';
import { todaysCustomDays } from '../components/Rail.jsx';

const EMPTY = Object.freeze({});
const RETRY_MS = 5 * 60000;

/** The private address, only ever asked for by the real TV while this layout is on. Kept in memory, never stored. */
function usePlayerLink(want) {
  const [link, setLink] = useState(null);
  const [nonce, setNonce] = useState(0);
  const load = useCallback((reload) => {
    fetch('/api/screen/video-link').then((r) => (r.ok ? r.json() : null)).then((j) => {
      const l = j?.url ? parseVideoLink(j.url) : null;
      setLink((cur) => (cur?.url === l?.url ? cur : l?.ok ? l : null));
      if (reload) setNonce((n) => n + 1);
    }).catch(() => {});
  }, []);
  useEffect(() => {
    if (!want) { setLink(null); return undefined; }
    load();
    const id = setInterval(load, RETRY_MS); // the server may have been restarting when we asked
    return () => clearInterval(id);
  }, [want, load]);
  return { link: want ? link : null, nonce, load };
}

/** Lists a box needs that are not in /api/state: feed items and album photos. Refreshed every 10 minutes. */
function useStripLists(slides, on) {
  const [lists, setLists] = useState({ feeds: {}, albums: {} });
  const key = on ? (slides || []).filter((s) => s.enabled && (s.rssFeedId || s.googleAlbumId)).map((s) => `${s.type === 'RSS_SLIDE' ? `r:${s.rssFeedId}` : `a:${s.googleAlbumId}`}`).sort().join('|') : '';
  useEffect(() => {
    if (!key) return undefined;
    let dead = false;
    const run = () => {
      for (const k of new Set(key.split('|'))) {
        const id = k.slice(2); const feed = k[0] === 'r';
        fetch(feed ? `/api/rss/cache/${encodeURIComponent(id)}` : `/api/google-album/${encodeURIComponent(id)}/photos`)
          .then((r) => (r.ok ? r.json() : null)).then((j) => {
            const list = feed ? j?.items : j;
            if (dead || !Array.isArray(list)) return;
            setLists((p) => {
              const bag = feed ? 'feeds' : 'albums';
              return JSON.stringify(p[bag][id]) === JSON.stringify(list) ? p : { ...p, [bag]: { ...p[bag], [id]: list } };
            });
          }).catch(() => {});
      }
    };
    run();
    const id = setInterval(run, 10 * 60000);
    return () => { dead = true; clearInterval(id); };
  }, [key]);
  return lists;
}

/**
 * Everything the Video layout needs, as one hook so App.jsx (and the Classic layout) stay as they were.
 * Returns { active, playing, slides, next, plan, opts, ... }. `slides` is what useSlideRotation should play: this layout's
 * frames, or null for the normal list (Classic, or no video to show: today's full pages then fill the big space).
 */
export function useVideoLayout({
  state, preview, force, portrait, now, clockMs, dateISO, slides, entries, categories, zmanimToday, zmanimFresh, notes, birthdayNote, inSession, shiurimCtx, tz, slidesAll, lost = false,
}) {
  const settings = state?.settings || EMPTY;
  const cache = state?.cache || EMPTY;
  const optKey = JSON.stringify(settings.videoLayout || null);
  const opts = useMemo(() => videoLayoutOptions(settings), [optKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const minute = Math.floor(clockMs / 60000);
  const at = useMemo(() => new Date(minute * 60000), [minute]);
  const nowMins = at.getHours() * 60 + at.getMinutes();
  const wanted = force ? force === 'video' : opts.on;
  const active = !!state && wanted && !portrait && !videoRestNow(at, zmanimToday, zmanimFresh);

  const real = !preview;
  const { link, nonce, load } = usePlayerLink(active && real);
  const [failedAt, setFailedAt] = useState(0);
  const [online, setOnline] = useState(() => navigator.onLine !== false);
  useEffect(() => {
    const f = () => setOnline(navigator.onLine !== false);
    window.addEventListener('online', f); window.addEventListener('offline', f);
    return () => { window.removeEventListener('online', f); window.removeEventListener('offline', f); };
  }, []);
  useEffect(() => { setFailedAt(0); }, [link?.url, nonce]);
  const kind = real ? link?.kind || null : state?.videoLink?.kind || 'youtube';
  const hushed = opts.muteInSession && inSession;
  // a site's own player cannot be muted from outside: quiet time then means no video, and today's pages play instead
  const quietStop = kind === 'page' && (hushed || !opts.sound);
  const has = real ? !!link : true; // the preview and the live link draw a still 'the video plays here' panel, never the stream
  const failed = failedAt > 0 && clockMs - failedAt < RETRY_MS;
  const playing = active && has && !failed && !quietStop && (online || !real) && !lost && inVideoHours(opts, nowMins);

  const lists = useStripLists(slides, active);
  // the day line the rail shows; the strip's zmanim start after it
  const line = useMemo(() => {
    if (!active) return { now: null, next: [] };
    const sched = isScheduleSlideOn(slidesAll) ? entries.filter((e) => e.enabled !== false)
      .map((e) => ({ name: e.name, nameHe: e.nameHe, start: minutesOf(e.time), end: e.endTime ? minutesOf(e.endTime) : null })) : [];
    let z = [];
    try { z = zmanimPageRows(cache.zmanim, at, settings).rows.filter((r) => !r.info); } catch { z = []; }
    return dayLine({ entries: sched, zmanim: z, nowMins, max: opts.rail === 'quiet' ? 2 : 5 });
  }, [active, entries, cache.zmanim, settings, nowMins, opts.rail, slidesAll]); // eslint-disable-line react-hooks/exhaustive-deps

  const plan = useMemo(() => {
    if (!playing) return null;
    const ctx = {
      now: at, nowMins, dateISO, tz, cache, settings, entries, categories, chazan: state?.chazan, customDays: state?.customDays, roster: state?.roster,
      menu: state?.menu, shiurim: state?.shiurim, shiurimCtx, occasions: state?.occasions, occCtx: ctxFrom(settings, cache, at), averages: state?.averages,
      dailyWords: state?.dailyWords, dailyStories: state?.dailyStories, rssFeeds: state?.rssFeeds, ...lists, railKeys: line.next.filter((x) => x.zman).map((x) => x.key),
    };
    const today = [];
    const vis = settings.visibility || EMPTY;
    let fast = null;
    try { fast = vis.fastDay !== false ? fastCardFor(at, pickZmanimDays(cache.zmanim, at)) : null; } catch { fast = null; }
    if (fast) today.push({ id: 'vl-fast', text: fast.en, title: `Fast day ${fast.when}`, sub: [fast.begins && !fast.began ? `Begins ${fast.begins}` : '', fast.ends ? `Ends ${fast.ends}` : ''].filter(Boolean).join(' · ') });
    if (vis.omer !== false && cache.omer?.count) today.push({ id: 'vl-omer', text: `Day ${cache.omer.count} of the Omer`, title: 'Sefiras HaOmer' });
    for (const d of todaysCustomDays(state?.customDays, cache.hebrewDate, at)) if (d.title) today.push({ id: `vl-day-${d.id || d.title}`, text: d.title, sub: d.subtitle });
    const extra = [
      ...today.map((x) => ({ ...x, type: 'VL_TODAY', enabled: true })),
      ...(birthdayNote && !slides.some((s) => s.enabled && s.type === 'BIRTHDAYS') ? [birthdayNote] : []).concat(vis.messages === false ? [] : notes).map((n) => ({ id: `vl-note-${n.id}`, type: 'VL_NOTE', enabled: true, note: n })),
    ];
    const usable = slides.filter((s) => s.enabled && !((s.type === 'MIVTZAH_LIVE_EMBED' || s.type === 'WEB_PAGE') && !String(s.embedUrl || '').trim()) && !(s.type === 'PIRKEI_AVOS' && at.getDay() !== 6));
    return buildPlan([...extra, ...usable], opts, (s) => stripModel(s, ctx), (s) => isHotDay(s, ctx));
  }, [playing, at, state, slides, entries, notes, birthdayNote, lists, opts, dateISO, shiurimCtx, line]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the list identity steady while only the contents of boxes change, so the rotation timer is never disturbed.
  const planRef = useRef(null); planRef.current = plan;
  const listKey = plan ? plan.list.map((x) => `${x.id}:${x.duration ?? ''}`).join('|') : '';
  const list = useMemo(() => planRef.current?.list || null, [listKey]);
  const mem = useRef({});
  const optsRef = useRef(opts); optsRef.current = opts;
  const next = useCallback((i) => (planRef.current ? nextIndex(planRef.current, i, mem.current, Date.now(), optsRef.current.momentEvery * 60000) : null), []);

  return {
    active, playing, slides: list, next: list ? next : null, plan, opts, line, link, nonce, kind, reload: load, real,
    sound: opts.sound && !hushed, onFail: useCallback(() => setFailedAt(Date.now()), []),
  };
}
