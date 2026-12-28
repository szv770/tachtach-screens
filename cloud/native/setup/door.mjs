/**
 * The setup door: a TEMPORARY Worker that gives one new school its first documents (`provision`), because the real front door has no way
 * to do that. Put online only while a school is made, then deleted. It needs SETUP_KEY (a Worker secret, 32 random bytes);
 * without the right key it answers 404. `provision` itself refuses a school that already exists.
 */
import { SCHOOL_ID } from '../src/ids.mjs';

const digest = async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
export default {
  async fetch(request, env) {
    const given = request.headers.get('authorization') ?? '';
    const good = typeof env.SETUP_KEY === 'string' && env.SETUP_KEY.length >= 43
      && crypto.subtle.timingSafeEqual(await digest(given), await digest(`Bearer ${env.SETUP_KEY}`));
    if (!good || request.method !== 'POST' || new URL(request.url).protocol !== 'https:') return new Response('Not found', { status: 404 });
    try {
      const { id, docs } = await request.json();
      if (typeof id !== 'string' || !SCHOOL_ID.test(id)) throw new Error('Not a school id.');
      await env.SCHOOL.getByName(id).provision(docs);
      return Response.json({ ok: true });
    } catch (e) { return Response.json({ error: String(e?.message ?? e).slice(0, 200) }, { status: 400 }); }
  },
};
