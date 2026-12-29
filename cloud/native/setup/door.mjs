/**
 * The setup door: a TEMPORARY Worker for what only the developer may do with a school (setup/school-tool.mjs calls it): its first
 * documents, waiting for a move, the list of backups, a copy now, a restore, going back in time. The real front door has no way to do
 * any of that. Put online only while it is needed, then deleted. It needs SETUP_KEY (a Worker secret, 32 random bytes);
 * without the right key it answers 404. The school itself checks everything again (src/school.mjs).
 */
import { SCHOOL_ID } from '../src/ids.mjs';

const digest = async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const ACTIONS = {
  provision: (school, { docs }) => school.provision(docs),
  openMove: (school, { hash, until }) => school.openMove({ hash, until }),
  backups: (school) => school.backups(),
  backupNow: (school) => school.backupNow(),
  restore: (school, { name, only = null }) => school.restore({ name, only }),
  rewind: (school, { to }) => school.rewind({ to }),
};
export default {
  async fetch(request, env) {
    const given = request.headers.get('authorization') ?? '';
    const good = typeof env.SETUP_KEY === 'string' && env.SETUP_KEY.length >= 43
      && crypto.subtle.timingSafeEqual(await digest(given), await digest(`Bearer ${env.SETUP_KEY}`));
    if (!good || request.method !== 'POST' || new URL(request.url).protocol !== 'https:') return new Response('Not found', { status: 404 });
    try {
      const { id, action = 'provision', ...rest } = await request.json();
      if (typeof id !== 'string' || !SCHOOL_ID.test(id)) throw new Error('Not a school id.');
      if (!Object.hasOwn(ACTIONS, action)) throw new Error('Not an action.');
      // These change a school that is live: the tool made the person type the id of the school, and it has to be here too.
      if (['restore', 'rewind'].includes(action) && rest.sure !== id) throw new Error('Not confirmed.');
      const result = await ACTIONS[action](env.SCHOOL.getByName(id), rest);
      return Response.json({ ok: true, ...(result ? { result } : {}) });
    } catch (e) { return Response.json({ error: String(e?.message ?? e).slice(0, 200) }, { status: 400 }); }
  },
};
