/** The real Worker plus a test-only door (/probe) into one school. Built only by test/lib.mjs, never by build.mjs. */
import { School as RealSchool } from '../src/school.mjs';
import { handle } from '../src/front.mjs';

export { Lobby } from '../src/lobby.mjs';

export class School extends RealSchool {
  born = crypto.randomUUID();
  logs = [];
  log(level, args) { this.logs.push(`${level} ${args.map((a) => (a instanceof Error ? a.stack : typeof a === 'string' ? a : JSON.stringify(a))).join(' ')}`.slice(0, 600)); if (this.logs.length > 200) this.logs.shift(); super.log(level, args); }
  fault = {}; // one step of the next save made slow or broken (see probe 'fault')
  async encrypt(name, bytes) { const ms = this.fault.slowOnce; this.fault.slowOnce = 0; if (ms) await new Promise((r) => setTimeout(r, ms)); return super.encrypt(name, bytes); }
  writeRows(name, sealed) { if (this.fault.refuse) throw new Error('made-up: the database refused'); super.writeRows(name, sealed); }
  async onDisk() { if (this.fault.slowDisk) await new Promise((r) => setTimeout(r, this.fault.slowDisk)); return super.onDisk(); }
  // The alarm. Held unless the test asked for it (startCloud({ alarms: true })), so that other tests are not disturbed by it.
  skew = 0; jobLimits = null; rang = []; wanted = null; dieIn = null;
  now() { return Date.now() + this.skew; }
  limits() { return this.jobLimits ?? super.limits(); }
  setAlarm(at) { this.wanted = at; return this.env.ALARMS === 'on' ? super.setAlarm(at - this.skew) : undefined; }
  async alarm(info) { this.rang.push({ at: this.now(), retry: info?.isRetry ?? false }); await super.alarm(info); this.rang.at(-1).ended = this.now(); }
  mayCut = true;
  cut() { if (this.mayCut) super.cut(); }
  async oneJob(copy, id, ms) { if (this.dieIn === id) this.ctx.abort('made-up: the process died'); return super.oneJob(copy, id, ms); }
  rewound = null; // the engine on this machine has no point-in-time recovery: what would be asked of it is kept here
  setRewind(bookmark) { if (!this.fakeTime) return super.setRewind(bookmark); this.rewound = bookmark; return 'made-up-undo'; }
  async restartNow() {
    if (this.fakeTime) this.restarted = true; else return super.restartNow();
    if (this.day) { for (const t of ['docs', 'meta']) { this.sql.exec(`DELETE FROM ${t}`); for (const r of this.day[t]) this.sql.exec(`INSERT INTO ${t} VALUES(${Object.keys(r).map(() => '?').join()})`, ...Object.values(r)); } await this.ctx.storage.sync(); super.restartNow(); }
    return undefined;
  }
  async probe(what, arg) {
    if (['openMove', 'backups', 'backupNow', 'restore', 'rewind', 'fileCame'].includes(what)) return this[what](arg); // as the setup door does
    if (what === 'fakeTime') { this.fakeTime = true; this.ctx.storage.getBookmarkForTime = async (t) => `bookmark-${t}`; return null; }
    if (what === 'keepDay') { this.day = Object.fromEntries(['docs', 'meta'].map((t) => [t, this.sql.exec(`SELECT * FROM ${t}`).toArray()])); return null; } // the day a made-up rewind goes back to
    if (what === 'rewound') return { rewound: this.rewound, restarted: !!this.restarted };
    if (what === 'tables') return this.sql.exec("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").toArray().map((r) => r.name);
    if (what === 'wipe') { for (const t of ['docs', 'meta']) this.sql.exec(`DELETE FROM ${t}`); await this.ctx.storage.sync(); return null; } // the database is lost
    if (what === 'alarm') {
      const row = this.sql.exec("SELECT value FROM meta WHERE name = 'marks'").toArray()[0]?.value;
      return { at: await this.ctx.storage.getAlarm(), wanted: this.wanted, rang: this.rang, marks: await this.marks(), sealed: row ? Buffer.from(row).toString('latin1') : null, born: this.born };
    }
    if (what === 'clock') { Object.assign(this, arg); return null; } // skew, jobLimits, dieIn, mayCut
    if (what === 'skew') return this.skew;
    if (what === 'ringNow') { await this.ctx.storage.setAlarm(Date.now() + (arg ?? 0)); return null; }
    if (what === 'dropAlarm') { await this.ctx.storage.deleteAlarm(); return null; }
    if (what === 'twice') { const both = await Promise.all([this.runDue(), this.runDue()]); return both; }
    if (what === 'callAlarm') { await this.alarm(); return { at: await this.ctx.storage.getAlarm(), wanted: this.wanted }; }
    if (what === 'fault') { this.fault = arg; return null; }
    if (what === 'twoSaves') { this.fault = { slowOnce: 300 }; await Promise.all([this.putDocument('menu.json', '{"v":"older"}'), this.putDocument('menu.json', '{"v":"newer"}')]); return null; }
    if (what === 'meta') { const v = this.sql.exec('SELECT value FROM meta WHERE name = ?', arg).toArray()[0]?.value ?? null; return typeof v === 'string' ? v : v && 'bytes'; }
    if (what === 'attached') return this.ctx.getWebSockets().map((ws) => ws.deserializeAttachment());
    if (what === 'env') return Object.keys(this.env);
    if (what === 'born') return { born: this.born, awake: !!this.current() };
    if (what === 'logs') return this.logs;
    if (what === 'rows') return this.sql.exec('SELECT name, part, length(data) AS bytes FROM docs ORDER BY name, part').toArray();
    if (what === 'wrapped') return this.sql.exec("SELECT value FROM meta WHERE name = 'key'").toArray()[0]?.value ?? null;
    if (what === 'swapRows') { // what a thief with write access to the database could try
      const [a, b] = arg; const rows = this.sql.exec('SELECT part, data FROM docs WHERE name = ?', a).toArray();
      this.sql.exec('DELETE FROM docs WHERE name = ?', b);
      for (const r of rows) this.sql.exec('INSERT INTO docs VALUES(?, ?, ?)', b, r.part, r.data);
      return null;
    }
    if (what === 'takeRow') return this.sql.exec('SELECT data FROM docs WHERE name = ? AND part = 0', arg).toArray()[0]?.data ?? null;
    if (what === 'putBytes') {
      this.sql.exec("DELETE FROM docs WHERE name = 'users.json'"); this.sql.exec("INSERT INTO docs VALUES('users.json', 0, ?)", Buffer.from(arg.users, 'base64'));
      this.sql.exec("INSERT OR REPLACE INTO meta VALUES('key', ?)", Buffer.from(arg.wrapped, 'base64'));
      return null;
    }
    if (what === 'save') { try { await this.putDocument(arg.name, arg.json ?? JSON.stringify('x'.repeat(arg.bytes))); return { ok: true }; } catch (e) { return { ok: false, error: e.message, refused: !!e.refused }; } }
    const copy = await this.running();
    if (what === 'timers') return { held: copy.timers.held, open: copy.timers.open.size };
    if (what === 'app') return copy.app.inspect(arg);
    if (what === 'refresh') return this.runDue();
    throw new Error(`unknown probe ${what}`);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.hostname !== 'probe.test') return handle(request, env);
    const { school, what, arg, provision } = await request.json();
    const stub = env.SCHOOL.getByName(school);
    try {
      if (provision) { await stub.provision(provision); return Response.json({ ok: true }); }
      const out = await stub.probe(what, arg);
      return Response.json(out instanceof ArrayBuffer ? { b64: Buffer.from(out).toString('base64') } : out ?? null);
    } catch (e) { return Response.json({ threw: String(e?.message ?? e) }); }
  },
};
