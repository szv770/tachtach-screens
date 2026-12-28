/**
 * One school: its database, its key, and the running copy of the app. Sleeps when nobody asks for anything; every wake starts a
 * fresh copy from the database. Reached only from this Worker (front.mjs, and later the developer dashboard), never from a request header.
 */
import { DurableObject } from 'cloudflare:workers';
import { seal, unseal, validKey } from '../../gateway.mjs';
import { startCopy } from './copy.mjs';
import { zoneOr } from './schoolTime.mjs';
import { withoutInternalHeaders } from './headers.mjs';
import { VERSION } from '../out/meta.mjs';

export const LIMIT_BYTES = 8_000_000;
export const WARN_BYTES = 5_000_000;
const PART_BYTES = 1_000_000; // a document is cut into rows of this size: well under the database's own row limit
const KEYS = 'cloud-keys.json';
const text = new TextEncoder();
const utf8 = new TextDecoder();

/** Copies in this process, only so that a school's previous one can be closed when it wakes again (otherwise memory grows with every nap). */
const LIVE = new Map();
let nextPort = 10_000;
const freePort = () => { nextPort = nextPort >= 60_000 ? 10_000 : nextPort + 1; const used = new Set([...LIVE.values()].map((c) => c.port)); while (used.has(nextPort)) nextPort++; return nextPort; };

const plain = (status, message) => new Response(message, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });

export class School extends DurableObject {
  #key = null; #copy = null; #starting = null; #writes = Promise.resolve(); #sizes = new Map(); #busy = 0; #zoneChanged = false;

  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS docs(name TEXT, part INTEGER, data BLOB, PRIMARY KEY(name, part)) WITHOUT ROWID');
    this.sql.exec('CREATE TABLE IF NOT EXISTS meta(name TEXT PRIMARY KEY, value BLOB) WITHOUT ROWID');
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  // ── Database ──────────────────────────────────────────────────────────────
  get schoolId() { return this.ctx.id.name; }
  #meta(name) { return this.sql.exec('SELECT value FROM meta WHERE name = ?', name).toArray()[0]?.value ?? null; }
  #setMeta(name, value) { this.sql.exec('INSERT OR REPLACE INTO meta VALUES(?, ?)', name, value); }
  #hasDocs() { return this.sql.exec('SELECT 1 FROM docs LIMIT 1').toArray().length > 0; }

  async #cryptoKey() {
    if (this.#key) return this.#key;
    const wrapped = this.#meta('key');
    if (!wrapped && this.#hasDocs()) throw new Error('the key of this school is missing'); // never make a second one over existing data
    const got = await this.env.VAULT.schoolKey(this.schoolId, wrapped ? new Uint8Array(wrapped) : null);
    if (got.wrapped) this.#setMeta('key', got.wrapped);
    const raw = new Uint8Array(got.key);
    this.#key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
    raw.fill(0);
    return this.#key;
  }

  /** Resolves only when the document is encrypted and on disk. One at a time, so an older save can never land on a newer one. */
  putDocument(name, json) {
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
  }
  // Three steps of a save with a name of their own, so the tests can make each one slow or fail (test/harness-worker.mjs).
  async encrypt(name, bytes) {
    if (bytes.length > LIMIT_BYTES) {
      throw Object.assign(new Error(`This list is too big to save (${(bytes.length / 1e6).toFixed(1)} MB, the most is ${LIMIT_BYTES / 1e6} MB). Nothing was changed. Delete old entries first.`), { refused: true });
    }
    return seal(await this.#cryptoKey(), this.schoolId, name, bytes);
  }
  writeRows(name, sealed) {
    this.sql.exec('DELETE FROM docs WHERE name = ?', name);
    for (let part = 0; part * PART_BYTES < sealed.length; part++) this.sql.exec('INSERT INTO docs VALUES(?, ?, ?)', name, part, sealed.slice(part * PART_BYTES, (part + 1) * PART_BYTES));
  }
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
    const docs = await this.#readAll();
    if (!docs.has(KEYS)) {
      const json = JSON.stringify({ version: 1, previewKey: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64') });
      await this.putDocument(KEYS, json);
      docs.set(KEYS, json);
    }
    const copy = await startCopy({
      dir: `/tmp/${crypto.randomUUID()}`, port: freePort(), timezone: this.#zoneOf(docs.get('settings.json')), docs, previewKey: JSON.parse(docs.get(KEYS)).previewKey,
      store: { put: (n, j) => this.putDocument(n, j), remove: (n) => this.removeDocument(n), large: () => this.#large() },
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
    return copy;
  }
  async #running() {
    if (this.#copy && this.#zoneChanged && !this.#busy && !this.#starting) { await this.#writes; this.#copy = null; } // the school moved to another time zone: Date is fixed per copy
    if (this.#copy) return this.#copy;
    this.#starting ||= this.#start().finally(() => { this.#starting = null; });
    return this.#starting;
  }
  #large() { return [...this.#sizes].filter(([, bytes]) => bytes > WARN_BYTES).map(([name, bytes]) => ({ name, bytes, limitBytes: LIMIT_BYTES })); }
  /** Only the "[part]" label of a log line leaves the school: the rest can hold names. */
  log(level, args) {
    if (level === 'log') return;
    const label = /^\[[a-z0-9 _-]{1,40}\]/i.exec(String(args[0]))?.[0] ?? '[app]';
    console[level](`${this.schoolId} ${label} ${level}`);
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
      return await copy.handle(new Request(request, { headers }));
    } finally { this.#busy--; }
  }
  /** Step 3 sends updates over this line. For now it only proves that an open line lets the school sleep. The app itself decides who may listen. */
  async #liveLine(copy, request, headers) {
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') return Response.json({ error: 'Not found' }, { status: 404 });
    const ask = new Headers(headers);
    for (const h of [...ask.keys()]) if (/^(upgrade|connection|sec-websocket-)/i.test(h)) ask.delete(h);
    const allowed = await copy.handle(new Request(new URL('/stream', request.url), { headers: ask }));
    if (allowed.status !== 204) return Response.json({ error: 'Not found' }, { status: 404 });
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }
  webSocketMessage() {}
  webSocketClose(ws, code) { try { ws.close(code === 1005 || code === 1006 ? 1000 : code); } catch { /* already closed */ } }

  // ── For this Worker only (no web address leads here) ──────────────────────
  /**
   * First documents of a new school: all of them or none, so a set-up that failed can simply be tried again. Refused once a school is
   * ready, so it can never overwrite one. One call carries 32 MB at most (the engine's limit); a bigger school needs the move tool (step 8).
   */
  async provision(docs) {
    const exists = () => { if (this.#meta('ready')) throw new Error('This school already exists.'); };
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
    await this.onDisk();
  }
  /** What step 2's alarm will call. */
  async refreshOutside() {
    const copy = await this.#running();
    this.#busy++; // a change of time zone waits until this is done
    try { return await copy.jobs.refreshOutside(); } finally { this.#busy--; }
  }
  /** For the test harness (test/harness.mjs extends this class). */
  current() { return this.#copy; }
  running() { return this.#running(); }
}
