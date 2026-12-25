/**
 * The Video layout's private stream address (data/video-link.json): the ONLY module that reads or writes it.
 * Scope org, class SECRET (whoever has the link may watch on the school's account): 0600 (dataPerms.js), never in
 * /api/state, settings, history, undo, events, logs or the live view, and never readable by an AI key.
 * Only the TV itself reads the address back (GET /api/screen/video-link, localhostOnly); the admin sees the site name.
 */
import { readJSON, writeJSON } from './storage.js';
import { broadcast } from './sse.js';
import { parseVideoLink } from '../shared/videoLayout.js';

export const FILE = 'video-link.json';

export function createVideoLinkStore({ read = () => readJSON(FILE), write = (d) => writeJSON(FILE, d), emit = (t, d) => broadcast(t, d) } = {}) {
  const link = async () => { const d = await read(); const l = d?.url ? parseVideoLink(d.url) : null; return l?.ok ? l : null; };
  return {
    link,
    /** What the admin and /api/state may know: is one saved, what kind, which site. Never the address. */
    async status() { const l = await link(); return l ? { set: true, kind: l.kind, host: l.host } : { set: false, kind: null, host: null }; },
    /** @returns {{ok:true}|{ok:false,error:string}} */
    async save(raw) {
      const l = parseVideoLink(raw);
      if (!l.ok) return l;
      await write({ version: 1, url: l.url });
      emit('video-link-update', {});
      return { ok: true };
    },
    /** Written twice: the first save moves the old address into the .bak copy, the second one clears that too. */
    async clear() { await write({ version: 1, url: null }); await write({ version: 1, url: null }); emit('video-link-update', {}); },
    /** Load the player again on the TV (a stuck stream). */
    /** Open / close the sign-in window on the TV: the site full size, usable with a keyboard on that computer. */
    setup(on) { emit('video-link-update', { setup: on === true }); },
    reload() { emit('video-link-update', { reload: true }); },
  };
}

export const videoLinkStore = createVideoLinkStore();
