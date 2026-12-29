/**
 * The nightly copy of a school's documents in the FILES bucket, still encrypted with the school's own key, and the way back.
 *   <school>/backup/<name>/<document>     each document as it stands in the database (encrypted); a "/" in its name becomes a "~"
 *   <school>/backup/<name>/index.json     written LAST, so a copy that broke off has none and does not count: the wrapped key of the
 *                                         school, and an encrypted list of the documents with the hash of each
 * <name> is the day, YYYY-MM-DD, or before-<time> for the copy made before a restore. 14 of each are kept. Pictures and videos are
 * not in it: they stand in the same bucket and a restore leaves them alone. The lists of them (files-*.json) are never taken from a
 * copy as they are: lists() makes them anew from what is really in the bucket.
 *   <school>/backup/rewind                "the database is going back in time, <name> is how it was just before": looked for at every start
 * A bucket alone is of no use to a thief: the key is wrapped with the master key, which only the vault has.
 */
import { MOVE_AREAS, usersProblem, signedOut } from '../../../src/shared/moveSchool.js';

const KEEP = 14;
const NAME = /^(\d{4}-\d\d-\d\d|before-\d{8}T\d{6}Z)$/;
const LIST = 'backup-list'; // sealed under this name + the name of the copy: a list can not pass for another day's
const REWIND = 'rewind';
/** Never taken back from a copy while the school lives: TVs connected since then would be dark, and used codes or an old live word could work again. */
const KEEP_NOW = ['screens.json', 'cloud-keys.json', 'oauth-codes.json', 'live.json'];
const FILE_LIST = /^files-(uploads|fonts|album-.+)\.json$/;
const hex = async (b) => Buffer.from(await crypto.subtle.digest('SHA-256', b)).toString('hex');
const text = new TextEncoder(); const utf8 = new TextDecoder();
const bad = () => Object.assign(new Error('This backup is damaged. Nothing was changed.'), { damaged: true });
export const backupName = (name) => typeof name === 'string' && NAME.test(name);
export const beforeName = (now) => `before-${new Date(now).toISOString().replace(/[-:]|\.\d+/g, '')}`;

/**
 * The people of an older day, with the AI keys and the invite and sign-in links of today: a key that was taken away, or a link that was
 * used, must not work again. `today` = the list of people as it is now.
 */
export function peopleOf(old, today) {
  const keys = new Map((today?.users ?? []).map((u) => [u.id, u.apiTokens ?? []])); const ids = new Set(old.users.map((u) => u.id));
  return { ...old, users: old.users.map((u) => ({ ...u, apiTokens: keys.get(u.id) ?? [] })), links: (today?.links ?? []).filter((l) => ids.has(l.userId)) };
}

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
    if (!got) throw Object.assign(new Error('There is no whole backup with that name.'), { damaged: true });
    try { const i = JSON.parse(await got.text()); if (i.v === 1 && typeof i.key === 'string' && typeof i.list === 'string') return i; } catch { /* below */ }
    throw bad();
  }

  /**
   * Checks EVERY document of a copy before anything is touched, and gives what is to be written: Map(name -> encrypted). `only` = these
   * documents and no others. `alive` = the school has data of its own now.
   */
  async open(name, { only = null, alive = true } = {}) {
    const list = await this.#list(name);
    if (only && !only.every((d) => Object.hasOwn(list.docs, d))) throw new Error('That is not in this backup.');
    const out = new Map();
    for (const [doc, sha] of Object.entries(list.docs)) {
      const { sealed, json } = await this.#doc(name, doc, sha);
      if (doc === 'users.json' && usersProblem(json)) throw bad();
      if ((only && !only.includes(doc)) || (alive && KEEP_NOW.includes(doc))) continue;
      // Who was signed in then is not signed in now: a session that was ended since must not come back.
      out.set(doc, doc === 'users.json' ? await this.#seal(doc, signedOut(json)) : sealed);
    }
    if (!only && !Object.hasOwn(list.docs, 'users.json')) throw bad();
    return out;
  }
  keeps(doc) { return KEEP_NOW.includes(doc); }

  async #list(name) {
    const index = await this.#index(name);
    try { return JSON.parse(utf8.decode(await this.#s.open(`${LIST}/${name}`, Buffer.from(index.list, 'base64')))); } catch { throw bad(); }
  }
  async #doc(name, doc, sha) {
    const got = await this.#s.bucket.get(this.#at(name) + doc.replace('/', '~')); if (!got) throw bad();
    const sealed = new Uint8Array(await got.arrayBuffer()); if (await hex(sealed) !== sha) throw bad();
    try { return { sealed, json: JSON.parse(utf8.decode(await this.#s.open(doc, sealed))) }; } catch { throw bad(); }
  }
  #seal(doc, json) { return this.#s.seal(doc, text.encode(JSON.stringify(json))); }
  /** A document of the database as it is now; null when there is none or it can not be read. */
  async #now(doc) { const rows = this.#s.readRows('docs', doc); if (!rows.length) return null; try { return JSON.parse(utf8.decode(await this.#s.open(doc, rows))); } catch { return null; } }

  /** The last step before a copy goes in, when the app writes nothing any more: `docs` (from open) gets today's keys and the lists of the files that are there. */
  async fit(docs, { alive }) {
    if (alive && docs.has('users.json')) docs.set('users.json', await this.#seal('users.json', peopleOf(JSON.parse(utf8.decode(await this.#s.open('users.json', docs.get('users.json')))), await this.#now('users.json'))));
    for (const [doc, sealed] of await this.#lists(docs)) docs.set(doc, sealed);
  }

  /** The lists of files (app/swaps/fileStore.mjs) as the bucket has them. What a list knows of a file (when, how wide) is kept; a file no list names is written down as new. */
  async #lists(docs) {
    const s = this.#s; const lists = new Map(); if (!s.bucket) return lists;
    const known = new Map();
    for (const doc of new Set([...s.names(), ...docs.keys(), 'files-uploads.json', 'files-fonts.json'])) if (FILE_LIST.test(doc)) {
      const old = docs.has(doc) ? JSON.parse(utf8.decode(await s.open(doc, docs.get(doc)))) : {};
      known.set(doc, { ...old, ...await this.#now(doc) }); lists.set(doc, {});
    }
    for (const area of Object.keys(MOVE_AREAS)) {
      const start = `${s.school}/${area}/`; let cursor;
      do {
        const page = await s.bucket.list({ prefix: start, cursor });
        for (const o of page.objects) {
          const [a, b] = o.key.slice(start.length).split('/'); const doc = b ? `files-album-${a}.json` : `files-${area}.json`; const name = b ?? a;
          if (!FILE_LIST.test(doc)) continue;
          const was = Object.hasOwn(known.get(doc) ?? {}, name) ? known.get(doc)[name] : [0, s.now()];
          if (!lists.has(doc)) lists.set(doc, {});
          lists.get(doc)[name] = [o.size, ...was.slice(1)];
        }
        cursor = page.truncated ? page.cursor : undefined;
      } while (cursor);
    }
    for (const [doc, list] of lists) lists.set(doc, await this.#seal(doc, list));
    return lists;
  }

  // ── Back in time: nothing in the database can know that it happened, so a note in the bucket says it ──
  /** `before`: the copy made just before, or null when the database was empty. */
  async noteRewind(before) { await this.#s.bucket.put(`${this.#s.school}/backup/${REWIND}`, await this.#seal(REWIND, { before })); }
  async dropRewind() { await this.#s.bucket.delete(`${this.#s.school}/backup/${REWIND}`); }
  /** null, or what has to be written over the database of that earlier day: Map(name -> encrypted, or null = there is none today). */
  async afterRewind() {
    const got = await this.#s.bucket.get(`${this.#s.school}/backup/${REWIND}`); if (!got) return null;
    let before; try { ({ before } = JSON.parse(utf8.decode(await this.#s.open(REWIND, new Uint8Array(await got.arrayBuffer()))))); } catch { return new Map(); } // not ours
    const out = new Map(); const lists = new Map(); let today = null;
    if (before) {
      today = { users: [] }; // a copy that can not be read: no key at all is the safe side
      try {
        const { docs } = await this.#list(before);
        for (const doc of KEEP_NOW) out.set(doc, Object.hasOwn(docs, doc) ? (await this.#doc(before, doc, docs[doc])).sealed : null);
        today = (await this.#doc(before, 'users.json', docs['users.json'])).json;
        for (const doc of Object.keys(docs)) if (FILE_LIST.test(doc)) lists.set(doc, (await this.#doc(before, doc, docs[doc])).sealed);
      } catch (e) { if (!e.damaged) throw Object.assign(e, { rewound: true }); } // the bucket did not answer: the school waits, rather than open for people who were sent away
    }
    const people = await this.#now('users.json');
    if (people) out.set('users.json', await this.#seal('users.json', signedOut(before ? peopleOf(people, today) : people)));
    try { for (const [doc, sealed] of await this.#lists(lists)) out.set(doc, sealed); } catch (e) { throw Object.assign(e, { rewound: true }); }
    return out;
  }
}
