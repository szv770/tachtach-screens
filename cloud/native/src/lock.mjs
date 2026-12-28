/**
 * All schools of one process share the engine's own objects. Runs before any copy of the app exists, so that a mistake or a hostile
 * package in one school can not sit between the engine and the next school that wakes: not on its key, not on its documents on the way
 * in and out, not in a node: module. What is still open (functions, plain objects and errors take no additions, but what they have can be
 * changed): ../README.md, Rules.
 */
import { createRequire } from 'node:module';
import nodeProcess from 'node:process';
import { NODE_MODULES } from '../out/meta.mjs';

/** Packages put their own version over an inherited method of these (toString, on, message ...). Frozen, that would fail, so they only take no additions. */
const NO_ADDITIONS = [Object, Function, Error, Date, Request, Response, Headers, URL];
const FROZEN = [Array, String, Number, Boolean, Symbol, BigInt, RegExp, Promise, Map, Set, WeakMap, WeakSet, Object.getPrototypeOf(Uint8Array), Uint8Array, ArrayBuffer, DataView, Buffer, TextEncoder, TextDecoder, Crypto, SubtleCrypto, CryptoKey];

const engineRequire = createRequire('/');
export const nodeModule = (bare) => engineRequire(`node:${bare}`);

for (const C of NO_ADDITIONS) Object.preventExtensions(C.prototype);
for (const C of FROZEN) { Object.freeze(C.prototype); Object.freeze(C); }
for (const it of [[], new Map(), new Set(), '']) Object.freeze(Object.getPrototypeOf(it[Symbol.iterator]()));
for (const o of [JSON, Math, Reflect, crypto, crypto.subtle]) Object.freeze(o);

delete nodeProcess.getBuiltinModule;
// `process` is not in here: every copy gets its own (copy.mjs).
for (const name of NODE_MODULES.filter((n) => n !== 'process')) {
  const m = nodeModule(name);
  for (const v of Object.values(m)) if (v && typeof v === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(v))) { try { Object.freeze(v); } catch { /* the engine's own lists of numbers (fs.constants) are read-only already */ } } // fs.promises, path.posix ...
  Object.freeze(m);
}

// The names themselves: `crypto = mine` in a package would otherwise change it for everybody.
for (let o = globalThis; o && o !== Object.prototype; o = Object.getPrototypeOf(o)) {
  for (const [name, d] of Object.entries(Object.getOwnPropertyDescriptors(o))) if (d.configurable && d.writable) Object.defineProperty(o, name, { writable: false, configurable: false });
}
