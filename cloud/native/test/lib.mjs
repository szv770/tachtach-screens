/** Runs the built Workers in the real engine (workerd, through miniflare) on this machine. Everything in here is made up. */
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { randomBytes, createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { createUserStore } from '../../../src/server/users.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '../out');
const config = (f) => JSON.parse(fs.readFileSync(path.join(HERE, '..', f), 'utf8').replace(/^\s*\/\/.*$/gm, ''));

export const PASSWORD = 'Made-Up-Password-12';
const HASH = bcrypt.hashSync(PASSWORD, 4);
export const tick = (ms) => new Promise((r) => setTimeout(r, ms));

/** `out`: another build than the one in out/. `outside(request)` answers every fetch a school makes to the internet; without it such a fetch fails and is counted. `alarms`: let the schools' alarms really ring. `files: false`: no bucket. */
export async function startCloud({ dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-native-')), masterKey = randomBytes(32).toString('base64'), extraEnv = {}, outside, inspectorPort, port, https = false, alarms = false, files = true, limits = {}, out = OUT } = {}) {
  const school = config('wrangler.jsonc'); const vault = config('wrangler.vault.jsonc');
  const outsideCalls = [];
  const mf = new Miniflare(convertV4MiniflareOptions({
    resourcePersistencePath: dir, telemetry: { enabled: false }, cf: false, https, ...(port ? { port } : {}), ...(inspectorPort ? { inspectorPort } : {}),
    workers: [
      {
        name: school.name, modules: [{ type: 'ESModule', path: path.join(out, 'test/harness.js') }], modulesRoot: out,
        compatibilityDate: school.compatibility_date, compatibilityFlags: school.compatibility_flags,
        durableObjects: { SCHOOL: { className: 'School', useSQLite: true }, LOBBY: { className: 'Lobby', useSQLite: true } }, kvNamespaces: { REGISTRY: 'registry' }, r2Buckets: files ? Object.fromEntries(school.r2_buckets.map((b) => [b.binding, b.bucket_name])) : {}, serviceBindings: { VAULT: { name: vault.name } },
        assets: { directory: path.join(out, 'assets'), binding: 'ASSETS', routerConfig: { has_user_worker: true, invoke_user_worker_ahead_of_assets: true }, assetConfig: { html_handling: 'none', not_found_handling: 'none' } },
        ratelimits: Object.fromEntries(school.ratelimits.map((l) => [l.name, { namespace_id: l.namespace_id, simple: { ...l.simple, ...(limits[l.name] ? { limit: limits[l.name] } : {}) } }])),
        bindings: { ...(alarms ? { ALARMS: 'on' } : {}), ...extraEnv },
        outboundService: async (request) => { outsideCalls.push(request.url); return outside ? outside(request) : new Response('no internet in this test', { status: 503 }); },
      },
      { name: vault.name, modules: [{ type: 'ESModule', path: path.join(out, 'vault.js') }], modulesRoot: out, compatibilityDate: vault.compatibility_date, compatibilityFlags: vault.compatibility_flags, bindings: { MASTER_KEY: masterKey } },
    ],
  }));
  await mf.ready;

  const post = async (body) => (await mf.dispatchFetch('https://probe.test/', { method: 'POST', body: JSON.stringify(body) })).json();
  const probe = async (id, what, arg) => { const r = await post({ school: id, what, arg }); if (r?.threw) throw new Error(r.threw); return r; };
  /** Drop the school from memory the way the engine does; its database stays. */
  const nap = (id) => mf.unsafeEvictDurableObject(school.name, 'School', { name: id, webSockets: 'hibernate' });
  const registry = () => mf.getKVNamespace('REGISTRY', school.name);

  async function addSchool({ host, docs = {}, timezone = 'America/New_York', id = `s-${randomBytes(8).toString('hex')}` }) {
    const all = { ...(await madeUpSchool({ timezone })), ...docs };
    const r = await post({ school: id, provision: all });
    if (r.threw) throw new Error(r.threw);
    await (await registry()).put(`host:${host}`, JSON.stringify({ id }));
    return { id, host, browser: (o) => browser(mf, host, o), line: (b, o) => openLine(mf, b, host, o), probe: (what, arg) => probe(id, what, arg), app: (arg) => probe(id, 'app', arg), nap: () => nap(id) };
  }
  return { mf, dir, masterKey, probe, post, nap, addSchool, registry, outsideCalls, stop: () => mf.dispose(), remove: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

/** Everything that is not text, bytes, a stream or a form goes as JSON. */
const plain = (b) => typeof b !== 'string' && !ArrayBuffer.isView(b) && !(b instanceof ArrayBuffer) && !(b instanceof ReadableStream) && !(b instanceof Response) && b?.constructor?.name !== 'FormData';

let people = 0;
/** settings + one admin + one editor, both with PASSWORD. */
export async function madeUpSchool({ timezone = 'America/New_York', adminToken } = {}) {
  let doc = null;
  const store = createUserStore({ read: async () => doc, write: async (d) => { doc = structuredClone(d); }, readLegacy: async () => null });
  await store.bootstrapAdmin({ passwordHash: HASH, name: 'Made-Up Admin' });
  await store.createUser({ name: `Made-Up Editor ${++people}`, username: 'editor', role: 'editor' });
  doc.users.find((u) => u.username === 'editor').passwordHash = HASH;
  if (adminToken) { // an admin who is already signed in, without the 2-step dance
    const now = Date.now(); const iso = (ms) => new Date(ms).toISOString();
    doc.users[0].sessions = [{ hash: createHash('sha256').update(adminToken).digest('hex'), createdAt: iso(now), expiresAt: iso(now + 864e5), lastSeen: iso(now) }];
  }
  return { 'users.json': doc, 'settings.json': { location: { zip: '00000', locationId: '00000', timezone } }, 'slides.json': [] };
}

/** A browser at one address: keeps cookies like a real one (only what it was given, only over https) and sends Origin with every change. */
export function browser(mf, host, { ip = `203.0.113.${1 + Math.floor(Math.random() * 250)}`, jar = new Map() } = {}) {
  async function go(method, url, { body, headers = {}, raw = false } = {}) {
    const h = { 'cf-connecting-ip': ip, ...headers };
    if (jar.size) h.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    if (!['GET', 'HEAD'].includes(method)) {
      h.origin ??= `https://${host}`;
      if (jar.has('__Host-_csrf')) h['x-csrf-token'] ??= decodeURIComponent(jar.get('__Host-_csrf'));
      if (body !== undefined && (typeof body === 'string' || plain(body))) h['content-type'] ??= 'application/json';
    }
    for (const k of Object.keys(h)) if (h[k] === null) delete h[k];
    const r = await mf.dispatchFetch(`https://${host}${url}`, { method, headers: h, redirect: 'manual', body: body === undefined ? undefined : plain(body) ? JSON.stringify(body) : body });
    const setCookies = r.headers.getSetCookie();
    for (const c of setCookies) {
      const [pair] = c.split(';'); const i = pair.indexOf('='); const name = pair.slice(0, i);
      if (/expires=Thu, 01 Jan 1970|max-age=0/i.test(c)) jar.delete(name); else jar.set(name, pair.slice(i + 1));
    }
    if (raw) return r;
    const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: r.status, headers: r.headers, setCookies, text, body: json };
  }
  const self = {
    jar, ip, go, get: (u, o) => go('GET', u, o), post: (u, body, o) => go('POST', u, { body, ...o }), put: (u, body, o) => go('PUT', u, { body, ...o }), patch: (u, body, o) => go('PATCH', u, { body, ...o }), del: (u, o) => go('DELETE', u, o),
    async login(username = 'editor') {
      const r = await self.post('/login', { username, password: PASSWORD });
      if (r.body?.status === 'authenticated') await self.get('/api/state'); // the admin page does this first: it brings the _csrf cookie
      return r;
    },
  };
  return self;
}

/** The live line, as a page opens it. `tv`: the made-up pairing of the test build (app-entry.mjs). `got` = the messages, `closed` = the close code. */
export async function openLine(mf, b, host, { origin = `https://${host}`, headers = {}, tv, path = tv ? '/live-line?tv=1' : '/live-line' } = {}) {
  const jar = [...b.jar]; if (tv && !jar.length) jar.push(['__Host-tt_live', 'made-up']);
  const h = { upgrade: 'websocket', 'cf-connecting-ip': b.ip, origin, ...(jar.length ? { cookie: jar.map(([k, v]) => `${k}=${v}`).join('; ') } : {}), ...(tv ? { 'x-made-up-tv': tv } : {}), ...headers };
  for (const k of Object.keys(h)) if (h[k] === null) delete h[k];
  const r = await mf.dispatchFetch(`https://${host}${path}`, { headers: h });
  const l = { status: r.status, got: [], at: [], closed: null, ws: r.webSocket };
  if (!r.webSocket) return l;
  l.ws.accept();
  l.ws.addEventListener('message', (e) => { if (e.data === 'pong') { l.pongs = (l.pongs || 0) + 1; return; } const m = JSON.parse(e.data); if (m.type === 'bye') { l.closed = m.data.code; l.ws.close(); return; } l.got.push(m); l.at.push(Date.now()); });
  l.ws.addEventListener('close', (e) => { l.closed ??= e.code; l.gone = true; });
  l.types = () => l.got.map((m) => m.type);
  l.clear = () => { l.got.length = 0; l.at.length = 0; };
  /** Waits for a message of this type (or for the line to close, with 'close'). */
  l.wait = async (type, ms = 3000) => { for (const end = Date.now() + ms; Date.now() < end; await tick(5)) { if (type === 'close' ? l.closed !== null : l.got.some((m) => m.type === type)) return type === 'close' ? l.closed : l.at[l.got.findIndex((m) => m.type === type)]; } throw new Error(`no ${type} within ${ms} ms; got ${JSON.stringify(l.got).slice(0, 300)}, closed ${l.closed}`); };
  await l.wait('connected');
  l.clear();
  return l;
}

/** Every byte the engine wrote to disk for this cloud. */
export function storedBytes(dir) {
  const out = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else out.push({ file: p, bytes: fs.readFileSync(p) }); } };
  walk(dir);
  return out;
}
