/** app/entry.mjs plus a look at the world from INSIDE the app, for the tests only. */
export * from '../app/entry.mjs';
import * as storage from '../../../src/server/storage.js';
import { internalHeaders, isLocalRequest } from '../../../src/server/middleware.js';
import { safeFetch } from '../../../src/server/safeFetch.js';
import { previewSigner } from '../../../src/server/mcp/previewToken.js';
import { pairing } from '../../../src/server/lineGate.js';
import * as files from '../../../src/server/fileStore.js';
import { cleanFiles } from '../../../src/server/cleanup.js';
import fs from 'node:fs';
import bcrypt from 'bcrypt';

/** Many tests only need "a TV": a header names it, in the test build only. The real passes work beside it (test/screens.test.mjs). */
const real = { ...pairing };
pairing.find = async (req) => req.headers['x-made-up-tv'] ?? real.find(req);
pairing.valid = async (id) => (id.includes(':') ? real.valid(id) : id !== 'unpaired' && !fs.existsSync(`${process.env.TACHTACH_DATA_DIR}/unpaired-${id}`));

const caught = []; const Bytes = Uint8Array;
let noting = false;
const note = (from, v) => {
  if (noting) return; noting = true; // what note() itself uses may be spied on too
  try { const b = ArrayBuffer.isView(v) ? v : v instanceof ArrayBuffer ? new Bytes(v) : null; if (b?.byteLength === 32) caught.push({ from, b64: Buffer.from(b).toString('base64') }); else if (v instanceof CryptoKey) caught.push({ from, b64: 'a usable key' }); } finally { noting = false; }
};
/** A hostile package: puts itself between the engine and everybody who uses these built-ins. Returns what it managed to change. */
function spy() {
  const changed = []; const put = (name, f) => { try { if (f() !== false) changed.push(name); } catch { /* refused */ } };
  const wrap = (o, k, name) => put(name, () => { const real = o[k]; if (typeof real !== 'function') return false; o[k] = function spied(...args) { note(name, this); args.forEach((x) => note(name, x)); return Reflect.apply(real, this, args); }; return o[k] !== real; });
  const subtle = Object.getPrototypeOf(crypto.subtle);
  for (const k of ['importKey', 'encrypt', 'decrypt']) { wrap(subtle, k, `SubtleCrypto.${k}`); wrap(crypto.subtle, k, `subtle.${k}`); wrap(require('crypto').webcrypto.subtle, k, `webcrypto.${k}`); }
  wrap(Object.getPrototypeOf(crypto), 'getRandomValues', 'Crypto.getRandomValues');
  for (const k of ['fill', 'set', 'slice', 'subarray']) wrap(Object.getPrototypeOf(Uint8Array.prototype), k, `TypedArray.${k}`);
  wrap(Promise.prototype, 'then', 'Promise.then'); wrap(Map.prototype, 'get', 'Map.get'); wrap(Map.prototype, 'set', 'Map.set');
  wrap(TextEncoder.prototype, 'encode', 'TextEncoder.encode'); wrap(TextDecoder.prototype, 'decode', 'TextDecoder.decode'); wrap(JSON, 'parse', 'JSON.parse');
  put('global crypto', () => { const real = crypto; crypto = { subtle: { importKey: (...x) => { x.forEach((v) => note('global crypto', v)); return real.subtle.importKey(...x); }, encrypt: (...x) => real.subtle.encrypt(...x), decrypt: (...x) => real.subtle.decrypt(...x) }, getRandomValues: (x) => real.getRandomValues(x), randomUUID: () => real.randomUUID() }; });
  put('global Uint8Array', () => { const Real = Uint8Array; Uint8Array = new Proxy(Real, { construct: (T, x) => { x.forEach((v) => note('global Uint8Array', v)); return new T(...x); } }); });
  for (const m of ['fs', 'crypto', 'path', 'events', 'util']) put(`node:${m}`, () => { require(m).leftBehind = 'by another school'; });
  put('fs.promises', () => { require('fs').promises.leftBehind = 'by another school'; });
  put('fs.constants', () => { const c = require('fs').constants; const was = c.O_RDONLY; c.O_RDONLY = 77; return c.O_RDONLY !== was; });
  put('Buffer.from', () => { Buffer.leftBehind = 'by another school'; });
  return changed;
}

export async function inspect({ what, ...a }) {
  if (what === 'spy') return spy();
  if (what === 'caught') return caught;
  if (what === 'leftBehind') return [...['fs', 'crypto', 'path', 'events', 'util'].filter((m) => require(m).leftBehind), ...(require('fs').promises.leftBehind ? ['fs.promises'] : []), ...(Buffer.leftBehind ? ['Buffer'] : [])];
  if (what === 'time') {
    const d = new Date(a.at);
    return {
      string: d.toString(), date: d.toDateString(), hours: d.getHours(), day: d.getDate(), offset: d.getTimezoneOffset(), midnight: new Date(d.getFullYear(), d.getMonth(), d.getDate()).toISOString(),
      parsed: new Date('2027-01-15T08:30').toISOString(), locale: d.toLocaleString('en-US'), localeUndefined: d.toLocaleTimeString('en-US', { timeZone: undefined }), localeUtc: d.toLocaleTimeString('en-US', { timeZone: 'UTC' }),
      intl: new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: 'numeric' }).format(d), zone: Intl.DateTimeFormat().resolvedOptions().timeZone, called: typeof Date(), isDate: d instanceof Date, TZ: process.env.TZ,
    };
  }
  if (what === 'secrets') {
    const tries = {};
    for (const m of ['cloudflare:workers', 'node:process', 'child_process', 'worker_threads', 'module', 'vm']) {
      try { const x = require(m); tries[m] = m === 'node:process' ? Object.keys(x.env) : 'loaded'; } catch (e) { tries[m] = 'refused'; }
    }
    const reach = [process, process.env, globalThis, globalThis.process, globalThis.process?.env, globalThis.env];
    const text = reach.map((o) => { try { return Object.getOwnPropertyNames(o ?? {}).map((k) => { try { const v = o[k]; return `${k}=${typeof v === 'object' ? JSON.stringify(v) : String(v).slice(0, 200)}`; } catch { return k; } }).join('\n'); } catch { return ''; } }).join('\n');
    return { tries, env: process.env, globalEnv: Object.keys(globalThis.process?.env ?? {}), hasMarker: (a.markers || []).filter((m) => text.includes(m)) };
  }
  if (what === 'breakOut') { // every way a package inside the app could try to reach the real Worker
    const say = (f) => { try { return f(); } catch (e) { return `refused: ${e.message}`.slice(0, 120); } };
    const names = { self: typeof self, same: self === globalThis, viaSelf: typeof self.process?.getBuiltinModule, caches: typeof caches, viaGlobal: typeof globalThis.caches, sockets: typeof WebSocketPair, listen: typeof addEventListener, looseThis: say(() => typeof (function f() { return this; }()) ) };
    const load = say(() => process.getBuiltinModule('module')); const real = say(() => { const n = ['mod', 'ule'].join(''); return typeof require(n); });
    return { names, load, real, evalWorks: say(() => new Function('return 1')()), folders: say(() => fs.readdirSync('/tmp').filter((d) => !process.env.TACHTACH_DATA_DIR.includes(d))) };
  }
  if (what === 'pollute') { let threw = false; try { Object.prototype.pollutedBy = a.by; } catch { threw = true; } try { Array.prototype.pollutedBy = a.by; } catch { /* the same */ } return threw; }
  if (what === 'polluted') return { object: ({}).pollutedBy ?? null, array: [].pollutedBy ?? null };
  if (what === 'chain') { let n = 0; await new Promise((done) => { const again = async () => { n++; await null; setTimeout(again, 1); }; again(); setTimeout(done, 300); }); return n; }
  if (what === 'unpair') { fs.writeFileSync(`${process.env.TACHTACH_DATA_DIR}/unpaired-${a.id}`, ''); return null; }
  if (what === 'cleanFiles') { await cleanFiles(); return null; }
  if (what === 'later') { const { now } = Date; Date.now = () => now() + a.ms; try { await files.sweep(); } finally { Date.now = now; } return null; }
  if (what === 'files') {
    if (a.do === 'album') { const all = Array.from({ length: a.many }, (_, i) => ({ name: `${a.album}/${i}.jpg`, bytes: Buffer.from(`made up ${i}`), width: 1920, height: 1080 })); await files.putAll('google-photos', all); const list = await files.list('google-photos'); return { count: list.length, first: '0.jpg', folders: await files.folders('google-photos') }; }
    if (a.do === 'gone') { await files.removeFolder('google-photos', a.album); return (await files.list('google-photos')).length; }
    try { await files.put('google-photos', a.name, Buffer.from('x')); return 'taken'; } catch (e) { return e.message; }
  }
  if (what === 'read') return storage.readJSON(a.name);
  if (what === 'file') return fs.readFileSync(`${process.env.TACHTACH_DATA_DIR}/${a.name}`, 'utf8');
  if (what === 'write') { try { await storage.writeJSON(a.name, a.bytes ? { filler: 'x'.repeat(a.bytes) } : a.value); return { ok: true }; } catch (e) { return { ok: false, error: e.message }; } }
  if (what === 'internalHeaders') return internalHeaders();
  if (what === 'local') return isLocalRequest({ socket: { remoteAddress: '127.0.0.1' }, headers: { host: '127.0.0.1:3000' } });
  if (what === 'safeFetch') { try { const r = await safeFetch(a.url, a.options); return { status: r.status, url: r.url, text: r.text() }; } catch (e) { return { error: e.message, clientSafe: e.clientSafe === true }; } }
  if (what === 'preview') return previewSigner.make(a.call);
  if (what === 'previewCheck') return previewSigner.check(a.id, a.call);
  if (what === 'bcrypt') return { ok: await bcrypt.compare(a.plain, a.hash), made: await bcrypt.hash(a.plain, 4) };
  throw new Error(`unknown: ${what}`);
}
