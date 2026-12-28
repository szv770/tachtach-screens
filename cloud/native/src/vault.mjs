/**
 * The vault: the only place that knows the master key. A separate Worker with ONE action, reachable only through the school
 * Worker's service binding (no web address). It keeps nothing: a school's key is stored, wrapped, in that school's own database.
 */
import { WorkerEntrypoint } from 'cloudflare:workers';
import { importKey, seal, unseal } from '../../gateway.mjs';
import { SCHOOL_ID } from './ids.mjs';

const VERSION = 1;
const NAME = 'school-key';

export default class Vault extends WorkerEntrypoint {
  /** No wrapped key yet: make a new random one. Otherwise unwrap it; that only works for the school it was made for. */
  async schoolKey(schoolId, wrapped = null) {
    if (typeof schoolId !== 'string' || !SCHOOL_ID.test(schoolId)) throw new Error('bad school id');
    const master = await importKey(this.env.MASTER_KEY);
    if (wrapped) {
      const b = new Uint8Array(wrapped);
      if (b[0] !== VERSION) throw new Error('unknown key version');
      return { key: new Uint8Array(await unseal(master, schoolId, NAME, b.slice(1))), wrapped: null };
    }
    const key = crypto.getRandomValues(new Uint8Array(32));
    const sealed = await seal(master, schoolId, NAME, key);
    const out = new Uint8Array(1 + sealed.length);
    out[0] = VERSION; out.set(sealed, 1);
    return { key, wrapped: out };
  }
  fetch() { return new Response('Not found', { status: 404 }); }
}
