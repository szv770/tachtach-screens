/**
 * One running copy of the app: a fresh one per school and per wake. Everything it could use to see another school, the machine
 * or our secrets is handed to it here (own Date, process, timers, folder). Three walls, outermost first: the engine does not let any
 * code import the Worker's bindings (wrangler.jsonc: disallow_importable_env; only school.mjs is given them), the bundle can not name
 * the real global object (../build.mjs), and the built-in objects all schools share are locked (lock.mjs).
 */
import { handleAsNodeRequest } from 'cloudflare:node';
import { nodeModule } from './lock.mjs';
import nodeProcess from 'node:process';
import fs from 'node:fs';
import { makeSchoolDate, makeSchoolIntl } from './schoolTime.mjs';
import { makeApp } from '../out/app.mjs';
import { HIDDEN, NODE_MODULES, SHELLS } from '../out/meta.mjs';
import { AsyncLocalStorage } from 'node:async_hooks';

const LONG = 60_000; // nothing may be planned further ahead than this: a sleeping school has no timers (step 2: one alarm)
const DURING_START = 500;
const CHAIN = 5; // a timer that keeps setting the next one is a repeating timer: the fifth in a row is not started
const depth = new AsyncLocalStorage();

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
        const link = depth.getStore() ?? 0;
        if (state.closed || ms > LONG || (state.starting && ms >= DURING_START) || link >= CHAIN) return held();
        const h = handle(undefined);
        h.id = setTimeout(() => { state.open.delete(h); depth.run(link + 1, fn, ...args); }, ms);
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

function makeRequire(process) {
  return (name) => {
    const bare = name.replace(/^node:/, '');
    if (bare === 'process') return process;
    if (!NODE_MODULES.includes(bare)) throw new Error(`Not available to the app: ${name}`);
    return nodeModule(bare);
  };
}

/** What the app takes for the global object: its own things first, writes stay in this copy (some packages replace global.Request). */
const makeGlobal = (own) => new Proxy(own, {
  get: (t, k) => { if (Object.hasOwn(t, k)) return t[k]; if (HIDDEN.includes(k)) return undefined; const v = globalThis[k]; return v === globalThis ? undefined : v; },
  has: (t, k) => Object.hasOwn(t, k) || (!HIDDEN.includes(k) && k in globalThis),
});

/**
 * `line` = the app's side of src/lines.mjs. What it says while it starts goes nowhere: a wake is not news.
 * @param {{ dir: string, port: number, timezone: string, docs: Iterable<[string, string]>, previewKey: string,
 *   store: { put(name: string, json: string): Promise<void>, remove(name: string): Promise<void>, large(): object[], used(): object, timedWork(): Promise<object[]> }, line: { tell: Function, count: Function, tvSince: Function, tvSeen: Function, tvKeys: Function, tvSeenAll: Function }, files: object, videos: object, lobby: { look: Function, claim: Function }, school: { moving(): boolean, lastBackup(): object, backsUp(): boolean, backup(date: string): Promise<boolean>, keepsFiles(): boolean }, log: Function }} o
 */
export async function startCopy({ dir, port, timezone, docs, previewKey, store, line, files, videos, lobby, school, log }) {
  const root = `${dir}/app`; // where the app believes it is installed: only the two page shells are really there
  const data = `${dir}/data`;
  for (const [file, html] of Object.entries(SHELLS)) { fs.mkdirSync(`${root}/dist/${file.slice(0, file.lastIndexOf('/'))}`, { recursive: true }); fs.writeFileSync(`${root}/dist/${file}`, html.replace('data-zone=""', `data-zone="${timezone}"`)); } // the page knows the school's zone before it paints anything (page/clock.js)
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
  const whileOpen = (o) => Object.fromEntries(Object.entries(o).map(([k, f]) => [k, async (...a) => { open(); return f(...a); }]));
  const host = {
    previewKey,
    store: { put: async (n, j) => { open(); return store.put(n, j); }, remove: async (n) => { open(); return store.remove(n); }, large: store.large, used: store.used, timedWork: async () => { open(); return store.timedWork(); } },
    line: { ...line, tell: (...a) => { if (!closed && !timers.state.starting) line.tell(...a); } },
    lobby: { look: async (code) => { open(); return lobby.look(code); }, claim: async (code, o) => { open(); return lobby.claim(code, o); } },
    files: whileOpen(files), videos: { ...whileOpen(videos), ready: videos.ready },
    school: { ...school, backup: async (date) => { open(); return school.backup(date); } },
    mkdirSync: (p, o) => fs.mkdirSync(p, o),
    selfRequest: (path, init) => { open(); return handleAsNodeRequest(port, new Request(`http://127.0.0.1:${port}${path}`, init)); },
  };
  const own = {
    ...timers.api, process, Date: makeSchoolDate(timezone), Intl: makeSchoolIntl(timezone),
    console: { log: say('log'), info: say('log'), debug: say('log'), warn: say('warn'), error: say('error'), trace: say('error') },
  };
  const global = makeGlobal({ ...own });
  const app = makeApp({
    ...own, globalThis: global, self: global, window: undefined, require: makeRequire(process), __host: host, __fileUrl: (file) => `file://${root}/${file}`,
  });
  let running = null;
  const copy = {
    timezone, dir, port, app, timers: timers.state,
    get jobs() { return running.jobs; },
    get line() { return running.line; },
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
