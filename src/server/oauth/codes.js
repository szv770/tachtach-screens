/**
 * The one-time sign-in codes of AI apps (a minute each): sha256(code) -> { clientId, redirectUri, challenge, userId, ... }. The code itself is never kept.
 * On the Pi and on Windows: in memory, a restart forgets them. In the cloud version the school may sleep between "Allow" and the
 * app coming back with its code, so there they are a document (oauth-codes.json, secret class, org scope).
 */
import { readJSON, updateJSON, SKIP } from '../storage.js';

const MOST = 500;
const FILE = 'oauth-codes.json';

export function memoryCodes({ now = () => Date.now() } = {}) {
  const codes = new Map();
  const sweep = () => { const t = now(); for (const [k, v] of codes) if (v.expiresAt <= t) codes.delete(k); };
  return {
    async put(hash, entry) { sweep(); codes.set(hash, entry); if (codes.size > MOST) codes.delete(codes.keys().next().value); },
    /** The entry, once: it is gone whatever happens next. */
    async take(hash) { sweep(); const entry = codes.get(hash) ?? null; codes.delete(hash); return entry; },
  };
}

export function storedCodes({ now = () => Date.now(), read = () => readJSON(FILE), update = (fn) => updateJSON(FILE, fn, () => ({})) } = {}) {
  const alive = (doc) => Object.entries(doc?.codes ?? {}).filter(([, v]) => v?.expiresAt > now());
  return {
    async put(hash, entry) { await update((doc) => ({ codes: Object.fromEntries([...alive(doc), [hash, entry]].slice(-MOST)) })); },
    /** Two askers at once: the file lock lets only the first one have it, and it is off the disk before the answer goes out. */
    async take(hash) {
      let entry = null;
      if (!Object.hasOwn((await read())?.codes ?? {}, hash)) return null; // guesses never write
      await update((doc) => {
        const all = alive(doc); const hit = all.find(([k]) => k === hash);
        if (hit) [, entry] = hit;
        return { codes: Object.fromEntries(all.filter(([k]) => k !== hash)) };
      });
      return entry;
    },
    /** Old ones off the disk, for the nightly clean-up. */
    async sweep() { await update((doc) => (doc?.codes && alive(doc).length < Object.keys(doc.codes).length ? { codes: Object.fromEntries(alive(doc)) } : SKIP)); },
  };
}
