/**
 * A school that is moving in (the school's side; the web side is move.mjs). Three states: nothing ("moving" is not set), moving, done.
 *
 * What arrives waits in tables of its own, encrypted like everything here. "Apply" puts ALL new documents in place in one step, or
 * none, so a move that breaks off leaves what was there before; the app then starts with them, read only, and people can look around.
 * It can be done as often as wanted: only what changed on the other side is sent again. "Finish" makes this the school and ends the
 * code for good. A school that is live can never be opened for a move.
 */
import { MAX_DOC, MOVE_AREAS, countEntries, docProblem, isMoveDoc } from '../../../src/shared/moveSchool.js';
import { forgetFiles } from './move.mjs';

const SHA = /^[0-9a-f]{64}$/;
const DAY = 864e5;
const LONGEST = 7 * DAY;
const REMEMBERED = 30 * DAY; // how long the old computer can still ask if its Finish worked
const hex = async (b) => Buffer.from(await crypto.subtle.digest('SHA-256', b)).toString('hex');
const equal = (a, b) => crypto.subtle.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
const ok = (body) => ({ status: 200, body });
const no = (error, status = 400) => ({ status, body: { error } });
/** Also for a step that waited behind the Finish: a plain 404 would leave the old computer in the dark. */
export const FINISHED = { status: 410, body: { finished: true, error: 'This move is finished.' } };
const plainMap = (m, most) => m && typeof m === 'object' && !Array.isArray(m) && Object.keys(m).length <= most && Object.values(m).every((v) => typeof v === 'string' && SHA.test(v));

export class Moving {
  #s; #turn = Promise.resolve();
  /** @param s what the school lends: sql, tx, meta, setMeta, dropMeta, now, encrypt, open, bucket, school, swap, news */
  constructor(s) { this.#s = s; }
  get #state() { try { return JSON.parse(this.#s.meta('moving') ?? 'null'); } catch { return null; } }
  get on() { return this.#s.meta('moving') !== null; }

  /** Developer's tool only: this school waits for a move until `until`; an earlier code is dead from now on. */
  open({ hash, until }) {
    const s = this.#s; const now = s.now();
    if (!SHA.test(hash) || !Number.isFinite(until) || until <= now || until > now + LONGEST) throw new Error('A move code needs a hash and an end within 7 days.');
    if (!this.on && s.meta('ready')) throw new Error('This school is live. Nothing can be moved into it.');
    s.tx(() => {
      s.sql.exec('CREATE TABLE IF NOT EXISTS arriving(name TEXT, part INTEGER, data BLOB, PRIMARY KEY(name, part)) WITHOUT ROWID');
      s.sql.exec('CREATE TABLE IF NOT EXISTS moved_docs(name TEXT PRIMARY KEY, sha TEXT, count INTEGER, waiting INTEGER) WITHOUT ROWID');
      s.sql.exec('CREATE TABLE IF NOT EXISTS moved_files(path TEXT PRIMARY KEY, sha TEXT, size INTEGER, done INTEGER, part INTEGER, ref TEXT, tags TEXT) WITHOUT ROWID');
      s.setMeta('moving', JSON.stringify({ hash, until }));
    });
    return { until };
  }

  /** 'ok', 'done' (this code did its work: a lost answer can be asked again), or null */
  may(hash) {
    if (typeof hash !== 'string' || !SHA.test(hash)) return null;
    const now = this.#s.now(); const m = this.#state;
    if (m) return equal(m.hash, hash) && now < m.until ? 'ok' : null;
    try { const d = JSON.parse(this.#s.meta('moved') ?? 'null'); return d && equal(d.hash, hash) && now - d.at < REMEMBERED ? 'done' : null; } catch { return null; }
  }

  /** One after the other, each with a fresh look at the code: it can end or be renewed in between. */
  step(what, hash, o = {}) {
    if (what === 'may') return this.may(hash);
    const run = this.#turn.then(() => { const may = this.may(hash); return may === 'ok' ? this[`_${what}`](o, hash) : may === 'done' ? FINISHED : null; });
    this.#turn = run.catch(() => {});
    return run;
  }

  _hello() {
    const { sql, bucket } = this.#s;
    return ok({ v: 1, files: bucket ? Object.fromEntries(sql.exec('SELECT path, sha FROM moved_files WHERE done = 1').toArray().map((r) => [r.path, r.sha])) : null, docs: Object.fromEntries(sql.exec('SELECT name, sha FROM moved_docs').toArray().map((r) => [r.name, r.sha])) });
  }

  async _doc({ name, sha, bytes }) {
    if (!isMoveDoc(name)) return no('This is not a document of a school.');
    if (bytes.length > MAX_DOC) return no('That is too big.', 413);
    if (await hex(bytes) !== sha) return no('It did not arrive whole.', 500);
    let doc; try { doc = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch { return no('That is not JSON.'); }
    const wrong = docProblem(name, doc); if (wrong) return no(wrong);
    const s = this.#s; const sealed = await s.encrypt(name, bytes);
    s.tx(() => {
      s.sql.exec('DELETE FROM arriving WHERE name = ?', name); s.writeRows('arriving', name, sealed);
      s.sql.exec('INSERT OR REPLACE INTO moved_docs VALUES(?, ?, ?, 1)', name, sha, countEntries(name, doc));
    });
    return ok({ count: countEntries(name, doc) });
  }

  /** May this part of a big file come now? Part 1 always starts it anew. */
  _part({ path, n, sha }) {
    if (n === 1) return { ref: null, tags: [] };
    const row = this.#s.sql.exec('SELECT * FROM moved_files WHERE path = ?', path).toArray()[0];
    return row && !row.done && row.sha === sha && row.part === n - 1 ? { ref: row.ref, tags: JSON.parse(row.tags) } : null;
  }
  _filed({ path, size, sha, n, done, ref, tags }) {
    this.#s.sql.exec('INSERT OR REPLACE INTO moved_files VALUES(?, ?, ?, ?, ?, ?, ?)', path, sha, size, done ? 1 : 0, n, ref, JSON.stringify(tags));
    return ok({ done });
  }

  /** The lists of files as the app keeps them (app/swaps/fileStore.mjs): { document: { name: [bytes, written at] } }. */
  #lists(files, filed) {
    const lists = { 'files-uploads.json': {}, 'files-fonts.json': {} }; const at = this.#s.now();
    for (const p of Object.keys(files)) {
      const [area, a, b] = p.split('/');
      (lists[b ? `files-album-${a}.json` : `files-${area}.json`] ??= {})[b ?? a] = [filed.get(p).size, at];
    }
    return lists;
  }

  /** What is really in the bucket, by path. */
  async #stored() {
    const { bucket, school } = this.#s; const out = new Map();
    if (bucket) for (const area of Object.keys(MOVE_AREAS)) {
      let cursor;
      do { const page = await bucket.list({ prefix: `${school}/${area}/`, cursor }); for (const o of page.objects) out.set(o.key.slice(school.length + 1), o.size); cursor = page.truncated ? page.cursor : undefined; } while (cursor);
    }
    return out;
  }

  /** `docs` and `files`: everything the other side has, with its hash. { again } = this is missing here, send it once more. */
  async _apply({ docs, files }) {
    const s = this.#s;
    if (!plainMap(docs, 1000) || !plainMap(files, 50_000) || !Object.hasOwn(docs, 'users.json')) return no('The list is not right.');
    const have = new Map(s.sql.exec('SELECT * FROM moved_docs').toArray().map((r) => [r.name, r]));
    const filed = new Map(s.sql.exec('SELECT path, sha, size, done FROM moved_files').toArray().map((r) => [r.path, r]));
    const stored = await this.#stored();
    const lostDocs = Object.entries(docs).filter(([n, sha]) => have.get(n)?.sha !== sha).map(([n]) => n);
    const lostFiles = Object.entries(files).filter(([p, sha]) => { const f = filed.get(p); return !(f?.done && f.sha === sha && stored.get(p) === f.size); }).map(([p]) => p);
    for (const n of lostDocs) s.sql.exec('DELETE FROM moved_docs WHERE name = ? AND waiting = 1', n);
    for (const p of lostFiles) s.sql.exec('DELETE FROM moved_files WHERE path = ?', p);
    if (lostDocs.length || lostFiles.length) return ok({ again: { docs: lostDocs, files: lostFiles.slice(0, 1000) } });

    // Read back what waits: only what can really be opened again goes in.
    const waiting = [...have.values()].filter((r) => r.waiting && Object.hasOwn(docs, r.name)).map((r) => r.name);
    for (const n of waiting) if (await hex(await s.open(n, s.readRows('arriving', n))) !== docs[n]) return no('A document was damaged on the way. Please try again.', 500);
    const gone = [...have.keys()].filter((n) => !Object.hasOwn(docs, n));
    // The app only knows the files its lists name. New ones only when something changed.
    const now = await hex(new TextEncoder().encode(JSON.stringify(Object.entries(files).sort()))); const sealed = [];
    if (now !== s.meta('moved-files')) for (const [n, list] of Object.entries(this.#lists(files, filed))) sealed.push([n, await s.encrypt(n, new TextEncoder().encode(JSON.stringify(list)))]);
    if (waiting.length || gone.length || sealed.length || !s.meta('ready')) {
      await s.swap(() => {
        for (const n of [...waiting, ...gone]) s.sql.exec('DELETE FROM docs WHERE name = ?', n);
        for (const n of waiting) s.sql.exec('INSERT INTO docs SELECT name, part, data FROM arriving WHERE name = ?', n);
        s.sql.exec('DELETE FROM arriving');
        s.sql.exec('UPDATE moved_docs SET waiting = 0');
        for (const n of gone) s.sql.exec('DELETE FROM moved_docs WHERE name = ?', n);
        if (sealed.length) { s.sql.exec("DELETE FROM docs WHERE name LIKE 'files-%'"); for (const [n, b] of sealed) s.writeRows('docs', n, b); s.setMeta('moved-files', now); }
      });
    }
    // Files that were taken away on the other side since the last time. Only ours: what a move brought.
    const old = [...filed.keys()].filter((p) => !Object.hasOwn(files, p));
    for (let i = 0; i < old.length; i += 1000) await forgetFiles(s.bucket, s.school, old.slice(i, i + 1000));
    for (const p of old) { s.sql.exec('DELETE FROM moved_files WHERE path = ?', p); stored.delete(p); }

    const areas = Object.fromEntries(Object.keys(MOVE_AREAS).map((a) => [a, { files: 0, bytes: 0 }]));
    for (const [p, size] of stored) { const a = areas[p.slice(0, p.indexOf('/'))]; a.files++; a.bytes += size; }
    return ok({ docs: Object.fromEntries(s.sql.exec('SELECT name, count FROM moved_docs').toArray().map((r) => [r.name, r.count])), areas });
  }

  async _finish(o, hash) {
    const r = await this._apply(o); const s = this.#s;
    if (r.status !== 200 || r.body.again) return r;
    await s.start(); // it must run with what came, or it is not the school yet
    s.tx(() => {
      s.dropMeta('moving'); s.dropMeta('moved-files'); s.setMeta('moved', JSON.stringify({ hash, at: s.now() }));
      for (const t of ['arriving', 'moved_docs', 'moved_files']) s.sql.exec(`DROP TABLE ${t}`);
    });
    await s.onDisk();
    await s.wake(); // the photo albums, the clean-up and the backup waited for this
    s.news();
    return ok({ ...r.body, live: true });
  }
}
