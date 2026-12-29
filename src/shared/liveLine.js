/**
 * The page's side of the live line (cloud version only): one WebSocket per page that says "something changed".
 * On the Pi hasLine() is false: nothing here connects, and pollEvery is exactly setInterval.
 *
 * The cloud version marks its pages with <html data-live="line"> (cloud/native/build.mjs). Its school falls asleep while the line is
 * open, so nothing may ask it on a clock: pages wait for news and look by themselves only every five minutes.
 */
export const SLOW_MS = 5 * 60_000;
const MINUTE = 60_000;
const PING_MS = 30_000; // answered by Cloudflare itself, the school stays asleep
const PONG_MS = 10_000;
const HIDDEN_MS = 60_000; // a tab that is hidden this long lets go of the line
const PAUSE_MS = 1000; // 1, 2, 4 ... seconds between tries, at most a minute, each up to half shorter by chance: not every page at once
/** Closed on purpose: 4008 = too many lines, a newer page has the place; 4003 = we said something wrong. Waits the long pause, and asks every minute meanwhile. (4001, not allowed any more: an ordinary try, the next cookie may do.) */
const WAIT = [4003, 4008];
const AGAIN_MS = [2000, 5000, 15_000, 60_000, 120_000]; // a look that failed: news is said only once, so it is not left until the next slow look

export const hasLine = () => typeof document !== 'undefined' && document.documentElement?.dataset?.live === 'line';

/**
 * subscribe(fn): fn gets every message { type, data } of the school, and { type: 'line-up' } / { type: 'line-down' }. After 'line-up' ask
 * for the content once: what happened while there was no line is not repeated. { type: 'line-refused' }: the school says this page may not listen. Connects with the first listener, closes with the last.
 * `always`: a TV never lets go, whatever its browser says about being visible.
 */
export function createLine({ url, probeUrl = '/stream', always = false, doc = document, win = window, Socket = WebSocket, ask = (u) => fetch(u, { cache: 'no-store' }), later = (f, ms) => setTimeout(f, ms), cancel = (t) => clearTimeout(t), random = Math.random, now = Date.now }) {
  const subs = new Set();
  let ws = null; let up = false; let tries = 0; let since = 0; let seldom = false; let again = null; let beat = null; let rest = null;
  const hidden = () => !always && doc.visibilityState === 'hidden';
  const tell = (m) => { for (const f of [...subs]) { try { f(m); } catch (e) { console.error('[line]', e); } } };
  const stopTimers = () => { for (const t of [again, beat, rest]) cancel(t); again = beat = rest = null; };

  function drop() { // forget the socket without waiting for its close event, which can take a minute on a dead network
    const old = ws; ws = null; cancel(beat);
    if (old) { old.onopen = old.onmessage = old.onclose = old.onerror = null; try { old.close(); } catch { /* it never opened */ } }
    if (up) { up = false; tell({ type: 'line-down' }); }
  }
  function retry(ms, refused = false) {
    cancel(again); again = null; seldom = refused;
    if (subs.size && !hidden()) again = later(connect, (ms ?? Math.min(MINUTE, PAUSE_MS * 2 ** Math.min(tries++, 10))) * (1 - random() / 2));
  }
  function ping(wait = PING_MS) {
    const mine = ws;
    beat = later(() => {
      if (mine !== ws) return;
      try { mine.send('ping'); } catch { /* the next lines notice */ }
      beat = later(() => { if (mine === ws) { drop(); retry(); } }, PONG_MS);
    }, wait);
  }
  function connect() {
    cancel(again); again = null;
    if (ws || !subs.size || hidden()) return;
    let mine;
    try { mine = new Socket(url); } catch { return retry(); }
    ws = mine; let opened = false;
    mine.onopen = () => { opened = true; up = true; seldom = false; since = now(); ping(); tell({ type: 'line-up' }); };
    mine.onmessage = (e) => {
      if (e.data === 'pong') { cancel(beat); ping(); return; } // only this, not news: the school sees by the pings that a TV has power
      let m = null; try { m = JSON.parse(e.data); } catch { return; }
      if (m?.type === 'bye') return ended(m.data || {}); // the line is closed; its close event can come much later
      if (typeof m?.type === 'string' && !m.type.startsWith('line-')) tell(m);
    };
    const ended = mine.onclose = async ({ code }) => {
      if (mine !== ws) return;
      drop();
      if (opened && now() - since > MINUTE) tries = 0; // a line that dies at once does not start the pauses over
      if (WAIT.includes(code)) return retry(SLOW_MS);
      if (opened) return retry();
      // It never opened, and a browser does not say why. "Not allowed" (signed out, live view off): ask seldom. Else only the line is blocked.
      const status = await ask(probeUrl).then((r) => r.status, () => 0);
      if (ws || again) return;
      const refused = [401, 403, 404].includes(status);
      if (refused) tell({ type: 'line-refused' });
      if (!ws && !again) retry(refused ? SLOW_MS : undefined, refused);
    };
  }
  const look = () => { // shown, hidden, or the network came back
    cancel(rest);
    if (hidden()) { rest = later(() => { stopTimers(); drop(); }, HIDDEN_MS); return; }
    if (!ws && subs.size) { tries = 0; connect(); } else if (up) { cancel(beat); ping(0); } // a phone that slept: is it still there?
  };
  return {
    isUp: () => up,
    /** How often to look without news. */
    pace: () => (up || seldom ? SLOW_MS : MINUTE),
    hidden,
    subscribe(fn) {
      if (!subs.size) { doc.addEventListener('visibilitychange', look); win.addEventListener('online', look); }
      subs.add(fn); connect();
      return () => {
        if (!subs.delete(fn) || subs.size) return;
        doc.removeEventListener('visibilitychange', look); win.removeEventListener('online', look);
        stopTimers(); drop();
      };
    },
  };
}

let line = null;
/** The one line of this page. */
export const pageLine = (o = {}) => (line ||= createLine({ url: `wss://${window.location.host}/live-line`, ...o }));

/** Is the line of this page open right now? */
export const lineIsUp = () => !!line?.isUp();

/**
 * Keep something fresh. On the Pi: setInterval(fn, ms). In the cloud version: at every news (`on`: another message than 'changed') and when
 * the line comes back; without news every five minutes; every minute at most while there is no line; never while the tab is hidden (what
 * was missed is asked for when it is shown). News that come fast are taken together: something slow (large ms) waits up to 10 seconds.
 * A fn whose promise gives false or fails is called again soon (AGAIN_MS).
 */
export function pollEvery(fn, ms, { on = 'changed', theLine = null, later = (f, w) => setTimeout(f, w), cancel = (t) => clearTimeout(t), now = Date.now, doc } = {}) {
  if (!theLine && !hasLine()) { const t = setInterval(fn, ms); return () => clearInterval(t); }
  const l = theLine ?? pageLine(); const d = doc ?? document;
  const gap = Math.min(10_000, Math.max(500, ms / 10));
  let last = -Infinity; let timer = null; let due = false; let missed = false; let fails = 0; let turn = 0;
  const arm = (wait) => { cancel(timer); timer = later(run, wait); };
  const slow = () => { due = false; arm(Math.max(ms, l.pace())); };
  const run = async () => {
    if (l.hidden()) { missed = true; slow(); return; }
    last = now(); slow(); const mine = ++turn; let ok;
    try { ok = await fn() !== false; } catch { ok = false; }
    if (mine !== turn) return; // looked again meanwhile, or stopped
    if (ok) fails = 0; else if (!due && fails < AGAIN_MS.length) arm(AGAIN_MS[fails++]);
  };
  const soon = () => { fails = 0; if (due) return; due = true; arm(Math.max(0, last + gap - now())); };
  const shown = () => { if (missed && !l.hidden()) { missed = false; soon(); } };
  d.addEventListener('visibilitychange', shown);
  slow();
  const off = l.subscribe((m) => { if (m.type === on || m.type === 'line-up') soon(); else if (m.type === 'line-down' && !due) slow(); });
  return () => { turn++; cancel(timer); off(); d.removeEventListener('visibilitychange', shown); };
}
