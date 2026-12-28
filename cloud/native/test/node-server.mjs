/** The ordinary Node version (what runs on the Pi) on a throwaway folder, for same.test.mjs. No internet: every name look-up fails. */
import dns from 'node:dns';
import fs from 'node:fs';
import http from 'node:http';
import { syncBuiltinESMExports } from 'node:module';

const lookup = dns.lookup;
const refuse = (host, opts, cb) => { if (host === '127.0.0.1') return lookup(host, opts, cb); const done = typeof opts === 'function' ? opts : cb; process.nextTick(() => done(Object.assign(new Error('no internet in this test'), { code: 'ENOTFOUND' }))); };
dns.lookup = refuse; dns.promises.lookup = async () => { throw Object.assign(new Error('no internet in this test'), { code: 'ENOTFOUND' }); };
const { existsSync } = fs;
fs.existsSync = (p) => !/chrom/i.test(String(p)) && existsSync(p); // and no browser program either
syncBuiltinESMExports();
const real = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...a) => (ms === 2000 ? { unref() {}, ref() {} } : real(fn, ms, ...a)); // the start-up job fetches; only its local part runs below
const { createApp } = await import('../../../src/server/app.js');
const app = createApp();
globalThis.setTimeout = real;
const jobs = await import('../app/jobs.mjs');
await jobs.runLocalSetup();
await jobs.everyWake();
const server = http.createServer(app).listen(0, '127.0.0.1', () => process.send(server.address().port));
