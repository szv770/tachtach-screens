/**
 * The screens (TVs) of a school in the cloud version (data/screens.json): the ONLY module that reads or writes it.
 * Scope org, class SECRET (hashes of the TVs' passes): never in /api/state, history details, events or an AI's answers.
 *
 * A TV proves itself with a pass in an HttpOnly cookie, `<id>.<43 characters>`; only its hash is kept. It is not a login: it opens the
 * screen and what the screen reads, nothing under /api that needs a person. How a TV gets one: a person who may connect screens names the
 * code on the TV (routes/screens.js) -> an entry with a ticket, good once and for a few minutes -> the TV hands the ticket in and gets the pass.
 */
import crypto from 'node:crypto';
import { readJSON, updateJSON, SKIP } from './storage.js';

export const FILE = 'screens.json';
export const MAX_SCREENS = 20;
export const TICKET_MS = 5 * 60_000;
const FORM = /^([0-9a-f]{16})\.([A-Za-z0-9_-]{43})$/;

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const secret = () => crypto.randomBytes(32).toString('base64url');
const same = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
export const cleanName = (raw) => String(raw ?? '').replace(/[\0-\x1f\x7f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
const refuse = (message, status = 400) => Object.assign(new Error(message), { status, clientSafe: true });
/** What a live line remembers of a pass: changes when the TV of this entry is replaced. */
const keyOf = (s) => `${s.id}:${s.hash.slice(0, 16)}`;
export const idOfKey = (key) => String(key).split(':')[0];

export function createScreensStore({ read = () => readJSON(FILE), update = (fn) => updateJSON(FILE, fn, () => ({ version: 1, screens: [] })), now = Date.now } = {}) {
  const listOf = (doc) => (Array.isArray(doc?.screens) ? doc.screens : []);
  const open = (s) => !!s.ticket && s.ticket.until > now();
  /** An entry that never got a TV and whose ticket ran out is nothing. */
  const real = (s) => !!s.hash || open(s);
  const PROOF = /^[A-Za-z0-9_-]{20,64}$/;
  const change = (fn) => update((doc) => { const screens = listOf(doc).filter(real); const out = fn(screens); return out === SKIP ? SKIP : { version: 1, screens: out }; });

  return {
    async list() { return listOf(await read()).filter(real).map((s) => ({ id: s.id, name: s.name, connected: !!s.hash, joinedAt: s.joinedAt ?? null, by: s.by ?? null })); },

    /** Which TV carries this pass? Its key, or null. Throws when the list can not be read: then nobody may conclude that the pass is bad. */
    async find(pass) {
      const m = FORM.exec(String(pass ?? '')); if (!m) return null;
      const s = listOf(await read()).find((x) => x.id === m[1]);
      return s?.hash && same(s.hash, sha(m[2])) ? keyOf(s) : null;
    },
    async valid(key) { return listOf(await read()).some((s) => s.hash && keyOf(s) === key); },

    /** A place for a TV that is about to come. `id`: put another TV in the place of this one; the old one keeps showing until the new one is there. */
    async prepare({ name, id = null, by = null }) {
      const clean = cleanName(name); const plain = secret(); let made = null;
      const ticket = { hash: sha(plain), until: now() + TICKET_MS };
      await change((screens) => {
        if (id !== null) {
          if (!screens.some((s) => s.id === id)) throw refuse('That screen is not in the list any more.', 404);
          made = id;
          return screens.map((s) => (s.id === id ? { ...s, ticket, by, used: null } : s));
        }
        if (!clean) throw refuse('Give the screen a name, for example Hallway.');
        const lower = clean.toLowerCase();
        screens = screens.filter((s) => s.hash || s.name.toLowerCase() !== lower); // a try that never got its TV does not keep the name
        if (screens.length >= MAX_SCREENS) throw refuse(`A school can have ${MAX_SCREENS} screens. Disconnect one first.`);
        if (screens.some((s) => s.name.toLowerCase() === lower)) throw refuse('Another screen already has this name.');
        made = crypto.randomBytes(8).toString('hex');
        return [...screens, { id: made, name: clean, hash: null, joinedAt: null, by, ticket }];
      });
      return { id: made, ticket: `${made}.${plain}` };
    },
    /** The TV was not there after all. */
    async giveUp(id) { await change((screens) => screens.filter((s) => s.hash || s.id !== id).map((s) => (s.id === id ? { ...s, ticket: null } : s))); },
    /**
     * The TV hands in its ticket. Its pass, or null. Two at the same moment: the store's lock lets one of them win. `proof`: a random value the
     * TV made up; when the answer got lost on the way, the same ticket with the same proof gives a new pass while the ticket would still be good.
     */
    async join(ticket, proof) {
      const m = FORM.exec(String(ticket ?? '')); if (!m) return null;
      const plain = secret(); let done = false; const given = sha(m[2]);
      await change((screens) => {
        const mine = PROOF.test(String(proof ?? '')) ? sha(`${m[2]}.${proof}`) : null;
        const s0 = screens.find((s) => s.id === m[1]); if (!s0) return SKIP;
        const first = open(s0) && same(s0.ticket.hash, given); const again = !first && !!mine && s0.used?.until > now() && same(s0.used.hash, mine);
        if (!first && !again) return SKIP;
        done = true; const used = first ? (mine ? { hash: mine, until: s0.ticket.until } : null) : s0.used;
        return screens.map((s) => (s.id === m[1] ? { ...s, hash: sha(plain), ticket: null, used, joinedAt: new Date(now()).toISOString() } : s));
      });
      return done ? `${m[1]}.${plain}` : null;
    },
    async rename(id, name) {
      const clean = cleanName(name); if (!clean) throw refuse('Give the screen a name, for example Hallway.');
      await change((screens) => {
        if (!screens.some((s) => s.id === id)) throw refuse('That screen is not in the list any more.', 404);
        if (screens.some((s) => s.id !== id && s.name.toLowerCase() === clean.toLowerCase())) throw refuse('Another screen already has this name.');
        return screens.map((s) => (s.id === id ? { ...s, name: clean } : s));
      });
    },
    async remove(id) {
      let name = null;
      await change((screens) => { name = screens.find((s) => s.id === id)?.name ?? null; return name === null ? SKIP : screens.filter((s) => s.id !== id); });
      if (name === null) throw refuse('That screen is not in the list any more.', 404);
      return name;
    },
  };
}

export const screensStore = createScreensStore();
