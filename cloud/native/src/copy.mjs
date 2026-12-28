/**
 * One running copy of the app: a fresh one per school and per wake. Everything it could use to see another school, the machine
 * or our secrets is handed to it here (own Date, process, timers, folder); the bundle (../build.mjs) has no other way out.
 */
import { handleAsNodeRequest } from 'cloudflare:node';
import { createRequire } from 'node:module';
import nodeProcess from 'node:process';
import fs from 'node:fs';
import { makeSchoolDate, makeSchoolIntl } from './schoolTime.mjs';
import { makeApp } from '../out/app.mjs';
import { NODE_MODULES, SHELLS } from '../out/meta.mjs';

const LONG = 60_000; // nothing may be planned further ahead than this: a sleeping school has no timers (step 2: one alarm)
const DURING_START = 500;

function makeTimers() {
  const state = { held: 0, open: new Set(), starting: true, closed: false };
  const handle = (id) => { const h = { id, ref: () => h, unref: () => h, hasRef: () => false, refresh: () => h, close() { clear(h); return h; } }; return h; };
  const clear = (h) => { if (h?.id !== undefined) { clearTimeout(h.id); state.open.delete(h); } };
  const held = () => { state.held++; return handle(undefined); };
  return {
    state,
    api: {
      setInterval: held,
      clearInterval: clear,
      setTimeout: (fn, ms = 0, ...args) => {
        if (state.closed || ms > LONG || (state.starting && ms >= DURING_START)) return held();
        const h = handle(undefined);
        h.id = setTimeout(() => { state.open.delete(h); fn(...args); }, ms);
        state.open.add(h);
        return h;
      },
      clearTimeout: clear,
    },
    close() { state.closed = true; for (const h of [...state.open]) clear(h); },
  };
}

/** The app sees exactly this environment, whatever the Worker itself was given. */
const envFor = (dir, tz) => ({ NODE_ENV: 'production', TACHTACH_CLOUD_NATIVE: '1', TACHTACH_DATA_DIR: dir, TACHTACH_PDF: 'off', TZ: tz });

function makeProcess(env, dir) {
  const self = {
    env, pid: 1, ppid: 0, platform: 'linux', arch: 'x64', version: nodeProcess.version, versions: { ...nodeProcess.versions },
    argv: ['node'], execArgv: [], execPath: '/node', title: 'tachtach', exitCode: undefined, release: { name: 'node' }, features: {},
    cwd: () => dir, uptime: () => performance.now() / 1000, hrtime: nodeProcess.hrtime, nextTick: nodeProcess.nextTick,
    memoryUsage: Object.assign(() => ({ rss: 0, heapTotal: 0, heapUsed: 0, external: 0, arrayBuffers: 0 }), { rss: () => 0 }),
    umask: () => 0o022, emitWarning() {}, exit() { throw new Error('The cloud version does not exit.'); }, kill: () => false,
    stdout: { isTTY: false, write: () => true }, stderr: { isTTY: false, write: () => true }, listenerCount: () => 0, emit: () => false,
  };
  for (const m of ['on', 'once', 'off', 'addListener', 'removeListener', 'removeAllListeners']) self[m] = () => self;
  return self;
}

const engineRequire = createRequire('/');
function makeRequire(process) {
  return (name) => {
    const bare = name.replace(/^node:/, '');
    if (bare === 'process') return process;
    if (!NODE_MODULES.includes(bare)) throw new Error(`Not available to the app: ${name}`);
    return engineRequire(`node:${bare}`);
  };
}

/** What the app takes for the global object: its own things first, writes stay in this copy (some packages replace global.Request). */
const makeGlobal = (own) => new Proxy(own, {
  get: (t, k) => { if (Object.hasOwn(t, k)) return t[k]; const v = globalThis[k]; return v === globalThis ? undefined : v; },
  has: (t, k) => Object.hasOwn(t, k) || k in globalThis,
});

/**
 * @param {{ dir: string, port: number, timezone: string, docs: Iterable<[string, string]>, previewKey: string,
 *   store: { put(name: string, json: string): Promise<void>, remove(name: string): Promise<void>, large(): object[] }, log: Function }} o
 */
export async function startCopy({ dir, port, timezone, docs, previewKey, store, log }) {
  const root = `${dir}/app`; // where the app believes it is installed: only the two page shells are really there
  const data = `${dir}/data`;
  for (const [file, html] of Object.entries(SHELLS)) { fs.mkdirSync(`${root}/dist/${file.slice(0, file.lastIndexOf('/'))}`, { recursive: true }); fs.writeFileSync(`${root}/dist/${file}`, html); }
  fs.mkdirSync(data, { recursive: true });
  for (const [name, json] of docs) {
    if (name.includes('/')) fs.mkdirSync(`${data}/${name.slice(0, name.lastIndexOf('/'))}`, { recursive: true });
    fs.writeFileSync(`${data}/${name}`, json);
  }

  const timers = makeTimers();
  const process = makeProcess(envFor(data, timezone), data);
  let closed = false;
  const open = () => { if (closed) throw new Error('This copy of the app is closed.'); };
  const say = (level) => (...args) => log(level, args);
  const host = {
    previewKey,
    store: { put: async (n, j) => { open(); return store.put(n, j); }, remove: async (n) => { open(); return store.remove(n); }, large: store.large },
    mkdirSync: (p, o) => fs.mkdirSync(p, o),
    selfRequest: (path, init) => { open(); return handleAsNodeRequest(port, new Request(`http://127.0.0.1:${port}${path}`, init)); },
  };
  const own = {
    ...timers.api, process, Date: makeSchoolDate(timezone), Intl: makeSchoolIntl(timezone),
    console: { log: say('log'), info: say('log'), debug: say('log'), warn: say('warn'), error: say('error'), trace: say('error') },
  };
  const app = makeApp({
    ...own, globalThis: makeGlobal({ ...own }), require: makeRequire(process), __host: host, __fileUrl: (file) => `file://${root}/${file}`,
  });
  let running = null;
  const copy = {
    timezone, dir, port, app, timers: timers.state,
    get jobs() { return running.jobs; },
    handle: (request) => handleAsNodeRequest(port, request),
    close() {
      if (closed) return;
      closed = true;
      timers.close();
      try { running?.stop(); } catch { /* it was not listening */ }
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
  try { running = await app.start(port); } catch (e) { copy.close(); throw e; }
  copy.started = () => { timers.state.starting = false; };
  return copy;
}
