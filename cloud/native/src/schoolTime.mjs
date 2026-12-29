/**
 * A Date and an Intl that live in ONE school's time zone. A Worker always runs in UTC and has no TZ setting, and several schools
 * can share one process, so each copy of the app gets its own pair instead of changing the global ones. The pages of the cloud
 * version use the same pair in the browser (page/clock.js): there the machine can have any zone, and `clock` puts its time right.
 */
export const DEFAULT_ZONE = 'America/New_York';
/** An unknown zone must not stop a school from starting. */
export function zoneOr(tz, fallback = DEFAULT_ZONE) {
  try { if (typeof tz === 'string' && tz) { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return tz; } } catch { /* unknown zone */ }
  return fallback;
}

const ISO_LOCAL = /^\s*(?:\d{4}|[+-]\d{6})-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:[.,]\d+)?)?\s*$/;
const ISO_DAY = /^\s*(?:\d{4}|[+-]\d{6})(?:-\d\d(?:-\d\d)?)?\s*$/;
const HAS_ZONE = /(?:Z|UTC?|GMT|\d:\d\d.*[+-]\d{2}:?\d{2}|\b[ECMP][SD]T)\s*(?:\(.*\))?\s*$/i; // an offset only counts after a time: '01-15-2026' ends in a year
const QUARTER = 15 * 60 * 1000; // offsets only change on quarter hours

export function makeSchoolDate(tz, D = Date, clock = () => D.now()) {
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', era: 'short', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
  const memo = new Map();
  const offset = (ms) => {
    const k = Math.floor(ms / QUARTER);
    if (memo.has(k)) return memo.get(k);
    const p = {};
    for (const x of fmt.formatToParts(new D(k * QUARTER))) p[x.type] = x.value;
    const u = new D(0);
    u.setUTCFullYear(p.era === 'BC' ? 1 - Number(p.year) : Number(p.year), p.month - 1, Number(p.day));
    u.setUTCHours(Number(p.hour), Number(p.minute), Number(p.second), 0);
    const v = u.getTime() - k * QUARTER;
    if (memo.size > 5000) memo.clear();
    memo.set(k, v);
    return v;
  };
  // Same rule as JavaScript itself: a skipped hour moves forward, a repeated hour takes the first one.
  const wallToUtc = (wall) => {
    if (Number.isNaN(wall)) return NaN;
    const before = offset(wall - 864e5); const after = offset(wall + 864e5);
    if (offset(wall - before) === before) return wall - before;
    if (offset(wall - after) === after) return wall - after;
    return wall - before;
  };
  const parse = (s) => { // a text without a zone is the school's wall time; read as UTC first, because the machine's own zone may skip that hour
    const t = D.parse(s); const str = String(s); const local = ISO_LOCAL.test(str);
    if (Number.isNaN(t) || ISO_DAY.test(str) || (!local && HAS_ZONE.test(str))) return t;
    const wall = D.parse(local ? `${str.trim()}Z` : `${str} UTC`);
    return wallToUtc(Number.isNaN(wall) ? t : wall);
  };
  const pad = (n) => String(n).padStart(2, '0');

  class SchoolDate extends D {
    constructor(...a) {
      if (a.length === 0) super(clock());
      else if (a.length === 1) super(typeof a[0] === 'string' ? parse(a[0]) : a[0]);
      else super(wallToUtc(D.UTC(...a)));
    }
    static parse(s) { return parse(s); }
    static now() { return clock(); }
    static [Symbol.hasInstance](x) { return x instanceof D; } // file times and the like are made by the engine
    getTimezoneOffset() { const t = this.getTime(); return Number.isNaN(t) ? NaN : -offset(t) / 6e4; }
    toString() {
      const t = this.getTime();
      if (Number.isNaN(t)) return 'Invalid Date';
      return `${this.toDateString()} ${this.toTimeString()}`;
    }
    toDateString() {
      const t = this.getTime();
      if (Number.isNaN(t)) return 'Invalid Date';
      const w = new D(t + offset(t)); const s = w.toUTCString();
      return `${s.slice(0, 3)} ${s.slice(8, 11)} ${pad(w.getUTCDate())} ${String(w.getUTCFullYear()).padStart(4, '0')}`;
    }
    toTimeString() {
      const t = this.getTime();
      if (Number.isNaN(t)) return 'Invalid Date';
      const o = offset(t) / 6e4; const w = new D(t + offset(t)); const a = Math.abs(o);
      return `${pad(w.getUTCHours())}:${pad(w.getUTCMinutes())}:${pad(w.getUTCSeconds())} GMT${o < 0 ? '-' : '+'}${pad(Math.floor(a / 60))}${pad(Math.floor(a % 60))}`;
    }
  }
  const def = (name, value) => Object.defineProperty(SchoolDate.prototype, name, { value, writable: true, configurable: true });
  for (const part of ['FullYear', 'Month', 'Date', 'Day', 'Hours', 'Minutes', 'Seconds', 'Milliseconds']) {
    def(`get${part}`, function get() { const t = this.getTime(); return Number.isNaN(t) ? NaN : new D(t + offset(t))[`getUTC${part}`](); });
    if (part === 'Day') continue;
    def(`set${part}`, function set(...a) {
      const t = this.getTime();
      const w = new D(Number.isNaN(t) ? (part === 'FullYear' ? 0 : NaN) : t + offset(t));
      w[`setUTC${part}`](...a);
      return this.setTime(wallToUtc(w.getTime()));
    });
  }
  for (const m of ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString']) {
    def(m, function local(l, o) { return D.prototype[m].call(this, l, { ...(o || {}), timeZone: o?.timeZone ?? tz }); });
  }
  return new Proxy(SchoolDate, { apply: () => new SchoolDate().toString() }); // Date() without `new` is a text
}

export function makeSchoolIntl(tz, I = Intl) {
  const withZone = (o) => ({ ...(o || {}), timeZone: o?.timeZone ?? tz });
  const DateTimeFormat = new Proxy(I.DateTimeFormat, {
    construct: (T, [l, o]) => new T(l, withZone(o)),
    apply: (T, _this, [l, o]) => new T(l, withZone(o)),
  });
  return Object.create(I, { DateTimeFormat: { value: DateTimeFormat, writable: true, configurable: true } });
}
