/**
 * The nightly copy of a school's documents in the FILES bucket, still encrypted with the school's own key, and the way back.
 *   <school>/backup/<name>/<document>     each document as it stands in the database (encrypted); a "/" in its name becomes a "~"
 *   <school>/backup/<name>/index.json     written LAST, so a copy that broke off has none and does not count: the wrapped key of the
 *                                         school, and an encrypted list of the documents with the hash of each
 * <name> is the day, YYYY-MM-DD, or before-<time> for the copy made before a restore. 14 of each are kept. Pictures and videos are
 * not in it: they stand in the same bucket and a restore leaves them alone.
 * A bucket alone is of no use to a thief: the key is wrapped with the master key, which only the vault has.
 */
import { usersProblem, signedOut } from '../../../src/shared/moveSchool.js';

const KEEP = 14;
const NAME = /^(\d{4}-\d\d-\d\d|before-\d{8}T\d{6}Z)$/;
const LIST = 'backup-list'; // sealed under this name + the name of the copy: a list can not pass for another day's
/** Never taken back from a copy while the school lives: TVs connected since then would be dark, and used codes could work again. */
const KEEP_NOW = ['screens.json', 'cloud-keys.json', 'oauth-codes.json'];
const hex = async (b) => Buffer.from(await crypto.subtle.digest('SHA-256', b)).toString('hex');
const text = new TextEncoder(); const utf8 = new TextDecoder();
export const backupName = (name) => typeof name === 'string' && NAME.test(name);
export const beforeName = (now) => `before-${new Date(now).toISOString().replace(/[-:]|\.\d+/g, '')}`;

export class Backup {
  #s;
  /** @param s what the school lends: school, bucket, names(), readRows(name), seal(name, bytes), open(name, sealed), wrappedKey(), now() */
  constructor(s) { this.#s = s; }
  #at(name) { return `${this.#s.school}/backup/${name}/`; }

  async make(name) {
    const s = this.#s; if (!backupName(name)) throw new Error('Not a name for a backup.');
    if (!s.bucket) throw new Error('There is no bucket for backups yet.');
    const at = this.#at(name); const docs = {}; let bytes = 0;
    await s.bucket.delete(`${at}index.json`); // made again on the same day: not whole until the new list stands
    for (const doc of s.names()) { // one at a time: a school has little memory
      const sealed = s.readRows('docs', doc); if (!sealed.length) continue; // deleted meanwhile
      await s.bucket.put(at + doc.replace('/', '~'), sealed);
      docs[doc] = await hex(sealed); bytes += sealed.length;
    }
    const list = await s.seal(`${LIST}/${name}`, text.encode(JSON.stringify({ at: s.now(), docs })));
    await s.bucket.put(`${at}index.json`, JSON.stringify({ v: 1, at: s.now(), key: Buffer.from(s.wrappedKey()).toString('base64'), list: Buffer.from(list).toString('base64') }));
    return { at: s.now(), date: name, docs: Object.keys(docs).length, bytes };
  }

  /** All whole copies, newest first. */
  async list() {
    const { bucket, school } = this.#s; const out = []; let cursor;
    if (!bucket) return out;
    do {
      const page = await bucket.list({ prefix: `${school}/backup/`, cursor });
      for (const o of page.objects) { const m = /\/backup\/([^/]+)\/index\.json$/.exec(o.key); if (m && backupName(m[1])) out.push({ name: m[1], at: o.uploaded.getTime() }); }
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
    return out.sort((a, b) => b.at - a.at);
  }

  /** Keeps the newest 14 days and the newest 14 "before" copies. */
  async prune() {
    const { bucket } = this.#s; const all = await this.list();
    const kinds = [all.filter((b) => !b.name.startsWith('before-')).sort((a, b) => (a.name < b.name ? 1 : -1)), all.filter((b) => b.name.startsWith('before-'))];
    for (const old of kinds.flatMap((k) => k.slice(KEEP))) {
      const at = this.#at(old.name); await bucket.delete(`${at}index.json`); // the list first: half a copy must not look whole
      let page; do { page = await bucket.list({ prefix: at }); if (page.objects.length) await bucket.delete(page.objects.map((o) => o.key)); } while (page.truncated);
    }
  }

  /** The key a copy was made with, for a school whose database is empty. */
  async keyOf(name) { return Buffer.from((await this.#index(name)).key, 'base64'); }
  async #index(name) {
    const { bucket } = this.#s; if (!backupName(name)) throw new Error('Not a name of a backup.');
    const got = await bucket?.get(`${this.#at(name)}index.json`);
    if (!got) throw new Error('There is no whole backup with that name.');
    try { const i = JSON.parse(await got.text()); if (i.v === 1 && typeof i.key === 'string' && typeof i.list === 'string') return i; } catch { /* below */ }
    throw new Error('This backup is damaged. Nothing was changed.');
  }

  /**
   * Checks EVERY document of a copy before anything is touched, and gives what is to be written: Map(name -> encrypted). `only` = these
   * documents and no others. `alive` = the school has data of its own now.
   */
  async open(name, { only = null, alive = true } = {}) {
    const s = this.#s; const bad = () => new Error('This backup is damaged. Nothing was changed.');
    const index = await this.#index(name); let list;
    try { list = JSON.parse(utf8.decode(await s.open(`${LIST}/${name}`, Buffer.from(index.list, 'base64')))); } catch { throw bad(); }
    if (only && !only.every((d) => Object.hasOwn(list.docs, d))) throw new Error('That is not in this backup.');
    const out = new Map();
    for (const [doc, sha] of Object.entries(list.docs)) {
      const got = await s.bucket.get(this.#at(name) + doc.replace('/', '~')); if (!got) throw bad();
      const sealed = new Uint8Array(await got.arrayBuffer()); if (await hex(sealed) !== sha) throw bad();
      let json; try { json = JSON.parse(utf8.decode(await s.open(doc, sealed))); } catch { throw bad(); }
      if (doc === 'users.json' && usersProblem(json)) throw bad();
      if ((only && !only.includes(doc)) || (alive && KEEP_NOW.includes(doc))) continue;
      // Who was signed in then is not signed in now: a session that was ended since must not come back.
      out.set(doc, doc === 'users.json' ? await s.seal(doc, text.encode(JSON.stringify(signedOut(json)))) : sealed);
    }
    if (!only && !Object.hasOwn(list.docs, 'users.json')) throw bad();
    return out;
  }
  keeps(doc) { return KEEP_NOW.includes(doc); }
}
