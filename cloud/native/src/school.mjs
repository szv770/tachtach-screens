/**
 * One school: its database, its key, and the running copy of the app. Sleeps when nobody asks for anything; every wake starts a
 * fresh copy from the database. Reached only from this Worker (front.mjs, and later the developer dashboard), never from a request header.
 */
import { lobbyOf } from '../../../src/shared/screenCode.js';
import { DurableObject } from 'cloudflare:workers';
import { keyFrom, seal, unseal, validKey } from '../../gateway.mjs';
import { AsyncLocalStorage } from 'node:async_hooks';
import { startCopy } from './copy.mjs';
import { Lines } from './lines.mjs';
import { schoolBucket } from './files.mjs';
import { schoolVideos } from './videos.mjs';
import { Moving } from './moving.mjs';
import { Backup, beforeName } from './backup.mjs';
import { zoneOr } from './schoolTime.mjs';
import { withoutInternalHeaders } from './headers.mjs';
import { VERSION } from '../out/meta.mjs';

export const LIMIT_BYTES = 8_000_000;
export const WARN_BYTES = 5_000_000;
const PART_BYTES = 1_000_000; // a document is cut into rows of this size: well under the database's own row limit
const KEYS = 'cloud-keys.json';
const MARKS = 'marks'; // a row of `meta`, sealed like a document: when each timed job last worked, or how often it failed
const ALERTS = 'alerts'; // a row of `meta`: which phone alerts went out, and when to look after the TVs again (app/alerts.mjs). Not there = nobody gets alerts
const LEFT_MS = 3 * 60_000; // a TV's line closed: is it back by then?
const SAFETY_MS = 10 * 60_000; // the alarm set before any work, so a crash half way never leaves a school without one
const GAP_MS = 60_000; // the shortest time between two alarms of a school that is not being edited
const START_RETRY = [5, 10, 20, 40, 60]; // minutes, when a school can not start
const KEEP_FILES_MS = 30 * 864e5; // after a restore the clean-up waits this long: the copy made before it still needs its pictures
const CUT_MS = 10 * 60_000; // all connections of a school are cut at most this often
/** How long one job, and all jobs of one alarm together, may wait for other sites: a dead site must not keep a school awake. */
export const LIMITS = { job: 30_000, alarm: 90_000 };
/** Saving one of these changes nothing on a screen, so nobody is told. Anything else, also a document that is new one day, is news. */
const FILE_LIST = /^(files-|google-photos\/)/; // which files there are (app/swaps/fileStore.mjs): the slide or setting that shows one is the news; of an album the app says so itself, once per slice
const QUIET_DOCS = new Set([KEYS, 'users.json', 'activity.json', 'undo.json', 'push.json', 'oauth-codes.json', 'oauth-clients.json']);
/** Who may hold a line depends on these. */
const LINE_DOCS = new Set(['users.json', 'live.json', 'screens.json']);
const HISTORY_DOCS = new Set(['activity.json', 'undo.json']);
/** True while the app answers a GET: what it saves then is never news. Otherwise a page that asks after every news could go round for ever. */
const reading = new AsyncLocalStorage();
const text = new TextEncoder();
const utf8 = new TextDecoder();

/** Copies in this process, only so that a school's previous one can be closed when it wakes again (otherwise memory grows with every nap). */
const LIVE = new Map();
let nextPort = 10_000;
const freePort = () => { nextPort = nextPort >= 60_000 ? 10_000 : nextPort + 1; const used = new Set([...LIVE.values()].map((c) => c.port)); while (used.has(nextPort)) nextPort++; return nextPort; };

const plain = (status, message) => new Response(message, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });

export class School extends DurableObject {
  #key = null; #copy = null; #starting = null; #writes = Promise.resolve(); #sizes = new Map(); #busy = 0; #zoneChanged = false; #marks = null; #planAgain = false; #planned = {}; #working = null; #lines; #saves = 0; #cutting = false; #moving; #backup;

  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS docs(name TEXT, part INTEGER, data BLOB, PRIMARY KEY(name, part)) WITHOUT ROWID');
    this.sql.exec('CREATE TABLE IF NOT EXISTS meta(name TEXT PRIMARY KEY, value BLOB) WITHOUT ROWID');
    const lend = {
      sql: this.sql, school: this.schoolId, bucket: env.FILES ?? null, now: () => this.now(), tx: (fn) => ctx.storage.transactionSync(fn), onDisk: () => this.onDisk(),
      meta: (n) => { const v = this.#meta(n); return v === null || typeof v === 'string' ? v : utf8.decode(v); }, setMeta: (n, v) => this.#setMeta(n, v), dropMeta: (n) => this.#dropMeta(n),
      encrypt: (n, b) => this.encrypt(n, b), seal: async (n, b) => seal(await this.#cryptoKey(), this.schoolId, n, b), open: async (n, b) => new Uint8Array(await unseal(await this.#cryptoKey(), this.schoolId, n, b)),
      readRows: (table, n) => this.#rows(table, n), writeRows: (table, n, b) => this.#putRows(table, n, b), names: () => this.sql.exec('SELECT DISTINCT name FROM docs ORDER BY name').toArray().map((r) => r.name),
      wrappedKey: () => new Uint8Array(this.#meta('key')), swap: (change) => this.#swap(change), start: () => this.#running(), wake: () => this.setAlarm(this.now() + 1000), news: () => { this.#lines.checkAll(); this.#lines.news(); },
    };
    this.#moving = new Moving(lend); this.#backup = new Backup(lend);
    this.#lines = new Lines(ctx, {
      stillGood: async (grants) => (this.#copy ?? await this.#running()).line.stillGood(grants), // the copy that is there: asking for a new one here would close this one in the middle of its last saves
      busy: () => this.#busy > 0, cut: () => this.cut(), now: () => this.now(), log: (e) => this.log('error', ['[line]', e]),
      seen: { read: () => { try { const s = JSON.parse(this.#meta('tv-seen') ?? '{}'); return s && typeof s === 'object' ? s : {}; } catch { return {}; } }, write: (all) => this.#setMeta('tv-seen', JSON.stringify(all)) }, // when each TV was last here
    });
  }

  // ── Database ──────────────────────────────────────────────────────────────
  get schoolId() { return this.ctx.id.name; }
  #meta(name) { return this.sql.exec('SELECT value FROM meta WHERE name = ?', name).toArray()[0]?.value ?? null; }
  #setMeta(name, value) { this.sql.exec('INSERT OR REPLACE INTO meta VALUES(?, ?)', name, value); }
  #dropMeta(name) { this.sql.exec('DELETE FROM meta WHERE name = ?', name); }
  #hasDocs() { return this.sql.exec('SELECT 1 FROM docs LIMIT 1').toArray().length > 0; }

  async #cryptoKey() {
    if (this.#key) return this.#key;
    const wrapped = this.#meta('key');
    if (!wrapped && this.#hasDocs()) throw new Error('the key of this school is missing'); // never make a second one over existing data
    const got = await this.env.VAULT.schoolKey(this.schoolId, wrapped ? new Uint8Array(wrapped) : null);
    if (got.wrapped) this.#setMeta('key', got.wrapped);
    const raw = new Uint8Array(got.key);
    this.#key = await keyFrom(raw);
    raw.fill(0);
    return this.#key;
  }

  /** Resolves only when the document is encrypted and on disk. One at a time, so an older save can never land on a newer one. */
  putDocument(name, json) {
    this.#saves++;
    const run = this.#writes.then(() => this.#put(name, json));
    this.#writes = run.catch(() => {});
    return run;
  }
  async #put(name, json) {
    if (!validKey(name) || !name.endsWith('.json')) throw new Error('That file can not be kept in the cloud version yet.');
    const bytes = text.encode(json);
    const sealed = await this.encrypt(name, bytes);
    this.ctx.storage.transactionSync(() => this.writeRows(name, sealed));
    await this.onDisk();
    this.#sizes.set(name, bytes.length);
    if (name === 'settings.json' && this.#copy && this.#zoneOf(json) !== this.#copy.timezone) this.#zoneChanged = true;
    const copy = this.#copy;
    if (!copy) return; // a first document, or one written while the school starts
    if (copy.jobs.PLAN_DOCS.includes(name) || (this.#lines.count() && copy.jobs.EDGE_DOCS.includes(name))) this.#planAgain = true;
    if (name === 'push.json' && !this.#meta(ALERTS)) this.#lookSoon(GAP_MS); // perhaps the first phone that wants alerts
    if (LINE_DOCS.has(name)) this.#lines.checkAll();
    if (HISTORY_DOCS.has(name)) this.#lines.tell('previews', 'history', {});
    if (!QUIET_DOCS.has(name) && !FILE_LIST.test(name) && !reading.getStore()) this.#lines.news();
  }
  // Three steps of a save with a name of their own, so the tests can make each one slow or fail (test/harness-worker.mjs).
  async encrypt(name, bytes) {
    if (bytes.length > LIMIT_BYTES) {
      throw Object.assign(new Error(`This list is too big to save (${(bytes.length / 1e6).toFixed(1)} MB, the most is ${LIMIT_BYTES / 1e6} MB). Nothing was changed. Delete old entries first.`), { refused: true });
    }
    return seal(await this.#cryptoKey(), this.schoolId, name, bytes);
  }
  writeRows(name, sealed) { this.#putRows('docs', name, sealed); }
  /** `table` is only ever 'docs' or 'arriving' (moving.mjs). */
  #putRows(table, name, sealed) {
    this.sql.exec(`DELETE FROM ${table} WHERE name = ?`, name);
    for (let part = 0; part * PART_BYTES < sealed.length; part++) this.sql.exec(`INSERT INTO ${table} VALUES(?, ?, ?)`, name, part, sealed.slice(part * PART_BYTES, (part + 1) * PART_BYTES));
  }
  #rows(table, name) { return Buffer.concat(this.sql.exec(`SELECT data FROM ${table} WHERE name = ? ORDER BY part`, name).toArray().map((r) => new Uint8Array(r.data))); }
  onDisk() { return this.ctx.storage.sync(); }

  async removeDocument(name) {
    const run = this.#writes.then(async () => {
      this.sql.exec('DELETE FROM docs WHERE name = ?', name);
      this.#sizes.delete(name);
      await this.onDisk();
    });
    this.#writes = run.catch(() => {});
    return run;
  }
  /** Every document, decrypted. A damaged one stops the start: an app that starts without its logins or settings would write new ones over them. */
  async #readAll() {
    const parts = new Map();
    for (const r of this.sql.exec('SELECT name, data FROM docs ORDER BY name, part')) { if (!parts.has(r.name)) parts.set(r.name, []); parts.get(r.name).push(new Uint8Array(r.data)); }
    const key = await this.#cryptoKey();
    const docs = new Map();
    for (const [name, list] of parts) {
      const whole = list.length === 1 ? list[0] : Buffer.concat(list);
      const bytes = await unseal(key, this.schoolId, name, whole);
      this.#sizes.set(name, bytes.byteLength);
      docs.set(name, utf8.decode(bytes));
    }
    return docs;
  }
  #zoneOf(settingsJson) { try { return zoneOr(JSON.parse(settingsJson)?.location?.timezone); } catch { return zoneOr(null); } }

  // ── The running copy ──────────────────────────────────────────────────────
  async #start() {
    LIVE.get(this.schoolId)?.close();
    LIVE.delete(this.schoolId);
    this.#zoneChanged = false;
    await this.#afterRewind();
    const docs = await this.#readAll();
    if (!docs.has(KEYS)) {
      const json = JSON.stringify({ version: 1, previewKey: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64') });
      await this.putDocument(KEYS, json);
      docs.set(KEYS, json);
    }
    const copy = await startCopy({
      dir: `/tmp/${crypto.randomUUID()}`, port: freePort(), timezone: this.#zoneOf(docs.get('settings.json')), docs, previewKey: JSON.parse(docs.get(KEYS)).previewKey,
      store: { put: (n, j) => this.putDocument(n, j), remove: (n) => this.removeDocument(n), large: () => this.#large(), used: () => this.#used(), timedWork: () => this.#timedWork() },
      line: this.#lines.forApp(),
      files: schoolBucket(this.env.FILES, this.schoolId), videos: schoolVideos(this.env.FILES, this.schoolId, this.env.OWN_VIDEOS === '1'),
      lobby: { look: (code) => this.env.LOBBY.getByName(lobbyOf(code)).look(String(code)), claim: (code, { words, host, ticket }) => this.env.LOBBY.getByName(lobbyOf(code)).claim(String(code), { words: String(words), host: String(host), ticket: String(ticket) }) },
      school: { moving: () => this.#moving.on, lastBackup: () => this.#lastBackup(), backsUp: () => !!this.env.FILES && !this.#moving.on, backup: (date) => this.#nightly(date), keepsFiles: () => this.now() < Number(this.#meta('keep-files') ?? 0) },
      log: (level, args) => this.log(level, args),
    });
    try {
      const done = this.#meta('setup');
      // A step that failed is tried again on the next wake; the school works without it meanwhile, as on the Pi.
      if (!done || utf8.decode(done) !== VERSION) { const failed = await copy.jobs.runLocalSetup(); if (!failed.length) this.#setMeta('setup', text.encode(VERSION)); }
      await copy.jobs.everyWake();
    } catch (e) { copy.close(); throw e; }
    copy.started();
    LIVE.set(this.schoolId, copy);
    this.#copy = copy;
    if (await this.ctx.storage.getAlarm() === null) this.#planAgain = true; // it should always have one: a visit repairs that
    return copy;
  }
  async #running() {
    if (this.#starting) return this.#starting;
    const moved = this.#zoneChanged && !this.#busy; // to another time zone: Date is fixed per copy
    if (this.#copy && !moved) return this.#copy;
    this.#starting = (async () => { if (this.#copy) { await this.#settled(); this.#copy = null; } return this.#start(); })().finally(() => { this.#starting = null; });
    return this.#starting;
  }
  /**
   * Many documents at once (a move, a restore): the running copy is closed first, so nothing it still wants to save lands on the new
   * ones; `change` happens whole or not at all; then a new copy starts from what is there. `ready`: work for it that needs the app to be quiet.
   */
  async #swap(change, ready = null) {
    while (this.#starting) await this.#starting.catch(() => {});
    this.#starting = (async () => {
      if (this.#copy) { await this.#settled(); LIVE.delete(this.schoolId); this.#copy.close(); this.#copy = null; }
      await this.#writes;
      await ready?.();
      this.ctx.storage.transactionSync(() => { change(); this.#dropMeta('setup'); this.#dropMeta(MARKS); this.#setMeta('ready', text.encode('1')); });
      this.#marks = {}; this.#sizes.clear(); // not null: a job may be on its way back with its mark
      await this.onDisk();
      return this.#start();
    })().finally(() => { this.#starting = null; });
    await this.#starting;
    await this.setAlarm(this.now() + 1000);
    this.#lines.checkAll(); this.#lines.news(); await this.#lines.flush();
  }
  /** The history row and the undo of a change are saved after its answer: wait until a quarter of a second brought no new save, three seconds at most. */
  async #settled() {
    for (let i = 0, was = -1; i < 12 && was !== this.#saves; i++) { was = this.#saves; await new Promise((r) => { setTimeout(r, 250); }); await this.#writes; }
  }
  /**
   * Ends every connection of this school, also those that ignore a close: nothing smaller ends one (tested 2026-12-28). This object starts
   * anew, nothing saved is lost, the alarm stays, and good pages are back within seconds. Never in the middle of a request or a job.
   */
  cut() {
    if (this.#cutting || Math.abs(this.now() - Number(this.#meta('cut') ?? 0)) < CUT_MS) return;
    this.#cutting = true;
    this.ctx.waitUntil((async () => {
      await this.#settled();
      const quiet = () => !this.#busy && !this.#starting;
      if (quiet()) { this.#setMeta('cut', String(this.now())); await this.ctx.storage.sync(); if (quiet()) this.ctx.abort('connections that ignore a close'); }
      this.#cutting = false; // not now: the next message, or the next try, asks again
    })());
  }
  #large() { return [...this.#sizes].filter(([, bytes]) => bytes > WARN_BYTES).map(([name, bytes]) => ({ name, bytes, limitBytes: LIMIT_BYTES })); }
  #used() { const all = [...this.#sizes].filter(([n]) => n !== KEYS).sort((a, b) => b[1] - a[1]); return { bytes: all.reduce((n, [, b]) => n + b, 0), limitBytes: LIMIT_BYTES, biggest: all[0] ? { name: all[0][0], bytes: all[0][1] } : null }; }
  async #timedWork() { return Object.entries(await this.marks()).map(([id, { ok = null, fails = 0 }]) => ({ id, ok, fails })); }
  /** Only the "[part]" label of a log line leaves the school: the rest can hold names. */
  log(level, args) {
    if (level === 'log') return;
    const label = /^\[[a-z0-9 _-]{1,40}\]/i.exec(String(args[0]))?.[0] ?? '[app]';
    console[level](`${this.schoolId} ${label} ${level}`);
  }

  // ── The alarm (what runs when: app/plan.mjs) ──────────────────────────────
  now() { return Date.now(); }
  limits() { return LIMITS; }
  setAlarm(at) { return this.ctx.storage.setAlarm(at); }
  /** 0 to 59 seconds, always the same for one school: not every school may call the same website in the same second. */
  get #spread() { return [...this.schoolId].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 60, 0) * 1000; }

  async marks() {
    if (this.#marks) return this.#marks;
    let marks = {};
    const sealed = this.#meta(MARKS);
    // Unreadable marks only mean that everything is done once more.
    if (sealed) { try { marks = JSON.parse(utf8.decode(await unseal(await this.#cryptoKey(), this.schoolId, MARKS, new Uint8Array(sealed)))); } catch { this.log('warn', ['[alarm] marks could not be read']); } }
    return (this.#marks ||= marks);
  }
  async #mark(id, mark) {
    this.#marks[id] = mark;
    this.#setMeta(MARKS, await seal(await this.#cryptoKey(), this.schoolId, MARKS, text.encode(JSON.stringify(this.#marks))));
    await this.ctx.storage.sync();
  }
  async #plan(copy) { return copy.jobs.plan({ marks: await this.marks(), now: this.now(), spread: this.#spread }); }

  /**
   * Set the alarm to the next thing that has to happen. At the earliest a second from now; after an alarm (`planned` = the keys it worked
   * with) a minute, unless a person changed a place, an address ... while it was at work: then what was just brought is of the old one.
   */
  async #setNext(planned = null) {
    this.#planAgain = false;
    // Another time zone: the running copy still has the old clock. The alarm starts a new one, and plans with that.
    const plan = this.#zoneChanged || !this.#copy ? null : await this.#plan(this.#copy);
    const waits = planned && plan && !plan.due.some(({ id, key }) => key !== planned[id]);
    const edge = plan ? await this.#edge(this.#copy) : Infinity; // to the second: a screen is waiting
    const look = Math.max(this.#alerts()?.next ?? Infinity, this.now() + 1000);
    const at = Math.min(Math.max(this.now() + (waits ? GAP_MS : 1000), plan?.next ?? 0), Math.max(edge, this.now() + 1), look);
    if (Math.abs((await this.ctx.storage.getAlarm() ?? 0) - at) > 500) await this.setAlarm(at);
  }

  /**
   * A countdown or a freeze that begins or ends by the clock: says what passed since the last look and returns the next moment. Only while
   * somebody listens; a school without an open page does not wake for it. `edge` in the database = the moment the alarm was last set to.
   */
  async #edge(copy) {
    const was = Number(this.#meta('edge')) || Infinity;
    if (!this.#lines.count()) { if (was < Infinity) this.sql.exec("DELETE FROM meta WHERE name = 'edge'"); return Infinity; }
    const now = this.now();
    if (was <= now) { await copy.jobs.tellEdges(was - 1, now); await this.#lines.flush(); }
    const next = await copy.jobs.nextEdge(now);
    if (next !== was) this.#setMeta('edge', String(next));
    return next;
  }

  // ── Phone alerts (app/alerts.mjs) ──
  #alerts() { try { return JSON.parse(this.#meta(ALERTS)); } catch { return null; } }
  #saveAlerts(state) { const json = state && JSON.stringify(state); if (json === this.#meta(ALERTS)) return; if (json) this.#setMeta(ALERTS, json); else this.#dropMeta(ALERTS); }
  /** The alarm rings then at the latest. Needs no running app: a line that closes does not wake more than this. */
  #lookSoon(ms) {
    const at = this.now() + ms; const state = this.#alerts() ?? { tvs: {}, zmanim: false, next: null };
    if (!(state.next !== null && state.next <= at)) this.#saveAlerts({ ...state, next: at });
    this.ctx.waitUntil((async () => { const set = await this.ctx.storage.getAlarm(); if (set === null || set > at) await this.setAlarm(at); })().catch((e) => this.log('error', ['[alerts]', e])));
  }
  async #lookAfterTvs(copy) {
    if (this.#moving.on) return;
    const state = this.#alerts();
    try { await copy.jobs.lookAfterTvs({ state, now: this.now(), save: async (s) => { this.#saveAlerts(s); await this.onDisk(); } }); } catch (e) {
      this.log('error', ['[alerts]', e]);
      if (state) this.#saveAlerts({ ...state, next: this.now() + copy.jobs.LOOK_MS });
    }
  }

  /** Does everything that is due, one job after the other. Asked twice at the same time, it still does it once. */
  runDue() { this.#working ||= this.#work().finally(() => { this.#working = null; }); return this.#working; }
  async #work() {
    const copy = await this.#running();
    const limits = this.limits(); const end = Date.now() + limits.alarm;
    const done = {};
    this.#busy++; // a change of time zone waits until this is done
    try {
      const { due, keys } = await this.#plan(copy);
      this.#planned = keys;
      for (const id of Object.keys(this.#marks)) if (!Object.hasOwn(keys, id)) delete this.#marks[id]; // a feed that was removed
      for (const { id, key, fails } of due) {
        const ms = Math.min(limits.job, end - Date.now());
        if (ms < limits.job / 10) break; // the rest stays due
        await this.#edge(copy);
        const now = this.now();
        // Counted as failed until it is done: a job that takes the whole school down is then not the first one tried again.
        await this.#mark(id, { ...this.#marks[id], tried: now, triedKey: key, fails: fails + 1 });
        done[id] = await this.#meanwhile(copy, this.oneJob(copy, id, ms));
        if (done[id]) await this.#mark(id, done[id] === 'more' ? { ok: this.#marks[id].ok, key, more: true } : { ok: now, key });
      }
    } finally { this.#busy--; }
    return done;
  }
  /** Waits for a job, and tells the screens about a moment that comes meanwhile: a slow website may not hold up a countdown. */
  async #meanwhile(copy, job) {
    let timer;
    const ring = async () => { const edge = Number(this.#meta('edge')) || Infinity; return new Promise((r) => { timer = setTimeout(r, Math.min(5000, Math.max(5, edge - this.now())), 'ring'); }); };
    while (await Promise.race([job, ring()]) === 'ring') await this.#edge(copy);
    clearTimeout(timer);
    return job;
  }
  async oneJob(copy, id, ms) {
    let timer;
    const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error('took too long')), ms + 2000); });
    try { const r = await Promise.race([copy.jobs.runJob(id, ms), late]); return r === 'more' ? r : r === true; } catch (e) { this.log('warn', ['[alarm]', id, e]); return false; } finally { clearTimeout(timer); }
  }

  /**
   * Never throws: the engine would ring again at once, six times, and then drop the alarm for good. The next alarm is set before the
   * work (in case this process dies) and moved to its real time after it.
   */
  async alarm() {
    try {
      if (!this.#meta('ready')) return; // not set up: provision() sets the first alarm
      await this.setAlarm(this.now() + SAFETY_MS);
      await this.#edge(await this.#running());
      await this.runDue();
      await this.#lookAfterTvs(await this.#running());
      await this.#setNext(this.#planned);
      await this.#lines.flush();
      if (this.#meta('alarm-fails')) this.sql.exec("DELETE FROM meta WHERE name = 'alarm-fails'");
    } catch (e) {
      console.error(`${this.schoolId} alarm failed: ${e.name}`);
      this.log('error', ['[alarm]', e]);
      try {
        const fails = Number(this.#meta('alarm-fails') ?? 0);
        this.#setMeta('alarm-fails', fails + 1);
        await this.setAlarm(this.now() + START_RETRY[Math.min(fails, START_RETRY.length - 1)] * 60_000);
      } catch { /* the one set at the start stays */ }
    }
  }

  // ── Requests ──────────────────────────────────────────────────────────────
  async fetch(request) {
    if (!this.#meta('ready')) return plain(503, 'This school is not set up yet.');
    let copy;
    try { copy = await this.#running(); } catch (e) {
      console.error(`${this.schoolId} could not start: ${e.name}`);
      this.log('error', ['[start]', e]);
      return plain(503, 'This school could not start. Please try again in a minute.');
    }
    const headers = withoutInternalHeaders(request.headers);
    this.#busy++;
    try {
      if (new URL(request.url).pathname === '/live-line') return await this.#liveLine(copy, request, headers);
      return await reading.run(['GET', 'HEAD', 'OPTIONS'].includes(request.method), () => copy.handle(new Request(request, { headers })));
    } finally {
      this.#busy--;
      await this.#lines.flush(); // before the answer: who was just removed has already lost the line when the admin reads "removed"
      if (this.#planAgain) await this.#setNext().catch((e) => this.log('error', ['[alarm] could not be moved:', e])); // the alarm that is set stays
    }
  }
  /** The live line (src/lines.mjs). The app decides who may have one, with the gate of its own /stream address. */
  async #liveLine(copy, request, headers) {
    const no = (status) => Response.json({ error: 'Not found' }, { status, headers: { 'cache-control': 'no-store' } });
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') return no(404);
    const ask = new Headers(headers);
    for (const h of [...ask.keys()]) if (/^(upgrade|connection|sec-websocket-)/i.test(h)) ask.delete(h);
    const ticket = crypto.randomUUID();
    ask.set('x-tt-line', ticket);
    const allowed = await copy.handle(new Request(new URL(new URL(request.url).searchParams.get('tv') === '1' ? '/stream?tv=1' : '/stream', request.url), { headers: ask }));
    const got = copy.line.take(ticket);
    if (allowed.status !== 204 || !got) return no(allowed.status === 429 ? 429 : 404);
    if (this.#lines.full(got.grant)) return no(429);
    const { 0: client, 1: server } = new WebSocketPair();
    if (!this.#lines.count()) this.#planAgain = true; // the first page: from now on the alarm also rings for countdowns and freezes
    this.#lines.accept(server, got);
    if (got.grant.kind === 'tv' && this.#alerts()?.tvs[got.grant.tv.split(':')[0]]?.told) this.#lookSoon(copy.jobs.BACK_MS + 1000); // "back online"
    return new Response(null, { status: 101, webSocket: client });
  }
  webSocketMessage(ws) { this.#lines.unwanted(ws); }
  webSocketClose(ws) { this.#lines.closed(ws); if (ws.deserializeAttachment()?.grant?.kind === 'tv' && this.#meta(ALERTS)) this.#lookSoon(LEFT_MS); }
  webSocketError(ws) { this.webSocketClose(ws); }

  // ── For this Worker only (no web address leads here) ──────────────────────
  /** A big file is in the bucket: does the app still want it (files.mjs takeFile)? */
  async fileCame(file) { this.#busy++; try { return await (await this.#running()).jobs.fileCame(file.slice(file.indexOf('/') + 1)); } finally { this.#busy--; } }
  /**
   * First documents of a new school: all of them or none, so a set-up that failed can simply be tried again. Refused once a school is
   * ready, so it can never overwrite one. One call carries 32 MB at most (the engine's limit); a bigger school needs the move tool (step 8).
   */
  async provision(docs) {
    const exists = () => { if (this.#meta('ready')) throw new Error('This school already exists.'); if (this.#moving.on) throw new Error('This school waits for a move.'); };
    exists();
    if (!docs['users.json']) throw new Error('A school needs at least one login.');
    const all = [];
    for (const [name, value] of Object.entries(docs)) {
      if (!validKey(name) || !name.endsWith('.json') || value === undefined) throw new Error(`Not a document: ${name}`);
      const bytes = text.encode(JSON.stringify(value));
      all.push({ name, size: bytes.length, sealed: await this.encrypt(name, bytes) });
    }
    this.ctx.storage.transactionSync(() => { exists(); for (const d of all) this.writeRows(d.name, d.sealed); this.#setMeta('ready', text.encode('1')); });
    for (const d of all) this.#sizes.set(d.name, d.size);
    await this.setAlarm(this.now() + 1000); // zmanim, weather and the rest come by themselves
    await this.onDisk();
  }
  /** Waits for a school that comes from its own computer, or renews the code (moving.mjs). `hash` = of the code: the code itself never comes here. */
  async openMove(o) { const r = this.#moving.open(o); await this.onDisk(); return r; }
  /** From the front door only (move.mjs); every step looks at the code first. */
  move(step, hash, o) { return this.#moving.step(step, hash, o); }

  // ── Copies and the way back (backup.mjs). Only the developer's tool calls these (setup/door.mjs) ──
  #lastBackup() { let last = {}; try { last = JSON.parse(this.#meta('backup') ?? '{}'); } catch { /* none */ } return { ready: !!this.env.FILES, at: null, date: null, docs: 0, ...last }; }
  async #nightly(date) {
    const made = await this.#backup.make(date);
    this.#setMeta('backup', JSON.stringify(made));
    await this.#backup.prune();
    return true;
  }
  async backups() { return { last: this.#lastBackup(), all: await this.#backup.list(), ready: !!this.#meta('ready') }; }
  async backupNow() { return this.#backup.make(beforeName(this.now())); }
  /** Puts a copy back: checked whole, then today's state is kept as a copy of its own, then everything in one step. If the school can not start with it, back again. */
  async restore({ name, only = null }) {
    if (this.#moving.on) throw new Error('This school is moving in. Finish the move first.');
    if (only !== null && !(Array.isArray(only) && only.length && only.every((d) => typeof d === 'string'))) throw new Error('Not a list of documents.');
    const alive = this.#hasDocs();
    if (!alive && only) throw new Error('This school is empty: restore everything.');
    if (!alive && !this.#meta('key')) this.#setMeta('key', new Uint8Array(await this.#backup.keyOf(name))); // the vault opens it only for this very school
    let docs; try { docs = await this.#backup.open(name, { only, alive }); } catch (e) { if (!alive) { this.#dropMeta('key'); this.#key = null; } throw e; }
    let before = null; const was = new Map();
    if (alive) { await this.#settled(); before = (await this.backupNow()).date; }
    const restored = [...docs.keys()];
    const put = (all) => () => {
      this.#setMeta('keep-files', String(this.now() + KEEP_FILES_MS));
      if (!only) for (const { name: n } of this.sql.exec('SELECT DISTINCT name FROM docs').toArray()) { was.set(n, this.#rows('docs', n)); if (!(alive && this.#backup.keeps(n))) this.sql.exec('DELETE FROM docs WHERE name = ?', n); } else for (const n of only) was.set(n, this.#rows('docs', n));
      for (const [n, sealed] of all) if (sealed.length) this.#putRows('docs', n, sealed); else this.sql.exec('DELETE FROM docs WHERE name = ?', n);
    };
    try { await this.#swap(put(docs), () => this.#backup.fit(docs, { alive })); } catch (e) {
      this.log('error', ['[restore]', e]);
      if (alive && was.size) { // empty: it did not come to the change
        const old = new Map(was); await this.#swap(put(old));
      }
      throw new Error('The school could not start with that backup, so it is as it was.');
    }
    return { restored, before };
  }
  /** The whole database as it was at a moment of the last 30 days (Cloudflare's own point-in-time recovery). Starts this object anew. */
  async rewind({ to }) {
    const now = this.now();
    if (!Number.isFinite(to) || to >= now || to < now - 30 * 864e5) throw new Error('A moment within the last 30 days, please.');
    if (this.#moving.on) throw new Error('This school is moving in. Finish the move first.');
    let moved = 0; try { moved = JSON.parse(this.#meta('moved') ?? '{}').at ?? 0; } catch { /* never moved */ }
    if (to <= moved) throw new Error('At that moment the school was still moving in.'); // the move's code would live again
    await this.#settled();
    const before = this.env.FILES && this.#hasDocs() ? (await this.backupNow()).date : null;
    if (this.env.FILES) await this.#backup.noteRewind(before); // first: a restart in between then only signs everybody out
    let undo; try { undo = await this.setRewind(await this.ctx.storage.getBookmarkForTime(to)); } catch (e) { if (this.env.FILES) await this.#backup.dropRewind(); throw e; }
    await this.onDisk();
    this.ctx.waitUntil((async () => { await new Promise((r) => { setTimeout(r, 300); }); this.restartNow(); })()); // after the answer
    return { undo, before };
  }
  /** At every start: when the database has just gone back in time, what must not go back is put right before anybody gets an answer. */
  async #afterRewind() {
    if (!this.env.FILES || this.#moving.on) return;
    let all; try { all = await this.#backup.afterRewind(); } catch (e) { if (e.rewound) throw e; this.log('warn', ['[rewind] the bucket did not answer', e]); return; }
    if (!all) return;
    this.ctx.storage.transactionSync(() => {
      for (const [n, sealed] of all) if (sealed) this.#putRows('docs', n, sealed); else this.sql.exec('DELETE FROM docs WHERE name = ?', n);
      this.#dropMeta(MARKS); this.#setMeta('keep-files', String(this.now() + KEEP_FILES_MS));
    });
    this.#marks = {};
    await this.onDisk(); await this.#backup.dropRewind();
    await this.setAlarm(this.now() + 1000);
  }
  setRewind(bookmark) { return this.ctx.storage.onNextSessionRestoreBookmark(bookmark); }
  restartNow() { this.ctx.abort('back to an earlier moment'); }
  /** For the test harness (test/harness-worker.mjs extends this class). */
  current() { return this.#copy; }
  running() { return this.#running(); }
}
