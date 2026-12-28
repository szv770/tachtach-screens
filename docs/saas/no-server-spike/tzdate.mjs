// A Date whose LOCAL methods follow one school's time zone instead of the machine's.
export function makeTzDate(tz, D = globalThis.__RealDate || Date) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', era:'short', year:'numeric', month:'numeric', day:'numeric', hour:'numeric', minute:'numeric', second:'numeric' });
  const memo = new Map(); // offsets only change on quarter hours
  const off = (ms) => { const k = Math.floor(ms / 9e5); let v = memo.get(k); if (v !== undefined) return v;
    const p = {}; for (const x of f.formatToParts(new D(k*9e5))) p[x.type] = x.value;
    const y = p.era === 'BC' ? 1 - +p.year : +p.year; const u = new D(0); u.setUTCFullYear(y, p.month-1, +p.day); u.setUTCHours(+p.hour, +p.minute, +p.second, 0);
    v = u.getTime() - k*9e5; if (memo.size > 5000) memo.clear(); memo.set(k, v); return v; };
  const toUtc = (wall) => { if (Number.isNaN(wall)) return NaN; // same rule as JS: a skipped hour moves forward, a repeated hour takes the first
    const a = off(wall - 864e5), b = off(wall + 864e5); const t1 = wall - a; if (off(t1) === a) return t1; const t2 = wall - b; if (off(t2) === b) return t2; return t1; };
  const isoLocal = /^\s*(?:\d{4}|[+-]\d{6})-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:[.,]\d+)?)?\s*$/;
  const zoned = /(?:Z|UTC|GMT|[+-]\d{2}:?\d{2}|\b[ECMP][SD]T)\s*(?:\(.*\))?\s*$/i; const isoDay = /^\s*(?:\d{4}|[+-]\d{6})(?:-\d\d(?:-\d\d)?)?\s*$/;
  const parse = (s) => { const t = D.parse(s); if (Number.isNaN(t)) return t; const str = String(s); if (isoDay.test(str)) return t; if (!isoLocal.test(str) && zoned.test(str)) return t; return toUtc(t); }; // the machine is UTC
  class TzDate extends D {
    constructor(...a) { if (!new.target) return; if (a.length === 0) super(); else if (a.length === 1) super(typeof a[0] === 'string' ? parse(a[0]) : a[0]); else super(toUtc(D.UTC(...a))); }
    static parse(s) { return parse(s); }
    getTimezoneOffset() { const t = this.getTime(); return Number.isNaN(t) ? NaN : -off(t) / 6e4; }
    toString() { const t = this.getTime(); if (Number.isNaN(t)) return 'Invalid Date'; const o = off(t)/6e4, w = new D(t + off(t)), z = (n)=>String(n).padStart(2,'0'); return `${w.toUTCString().slice(0,3)} ${w.toUTCString().slice(8,11)} ${z(w.getUTCDate())} ${w.getUTCFullYear()} ${z(w.getUTCHours())}:${z(w.getUTCMinutes())}:${z(w.getUTCSeconds())} GMT${o<0?'-':'+'}${z(Math.floor(Math.abs(o)/60))}${z(Math.abs(o)%60)}`; }
    toDateString() { return this.toString().slice(0, 15); }
  }
  for (const [m, U] of [['FullYear','FullYear'],['Month','Month'],['Date','Date'],['Day','Day'],['Hours','Hours'],['Minutes','Minutes'],['Seconds','Seconds'],['Milliseconds','Milliseconds']]) {
    TzDate.prototype['get'+m] = function () { const t = this.getTime(); return Number.isNaN(t) ? NaN : new D(t + off(t))['getUTC'+U](); };
    if (m !== 'Day') TzDate.prototype['set'+m] = function (...a) { const t = this.getTime(); const w = new D(Number.isNaN(t) ? (m==='FullYear'?0:NaN) : t + off(t)); w['setUTC'+U](...a); return this.setTime(toUtc(w.getTime())); };
  }
  for (const m of ['toLocaleString','toLocaleDateString','toLocaleTimeString']) TzDate.prototype[m] = function (l, o) { return D.prototype[m].call(this, l, { timeZone: tz, ...(o||{}) }); };
  return TzDate;
}
export function installTz(tz) { const D = globalThis.__RealDate ||= Date; const T = makeTzDate(tz, D);
  // calling Date() without new still has to give a string
  globalThis.Date = new Proxy(T, { apply: () => new T().toString() });
  const I = Intl.DateTimeFormat; if (!I.__tz) { const P = new Proxy(I, { construct: (t, [l, o], nt) => Reflect.construct(t, [l, { ...(o||{}), timeZone: o?.timeZone ?? tz }]), apply: (t, _x, [l, o]) => t(l, { ...(o||{}), timeZone: o?.timeZone ?? tz }) , get:(t,k)=>k==='__tz'?tz:Reflect.get(t,k)}); Intl.DateTimeFormat = P; } }
