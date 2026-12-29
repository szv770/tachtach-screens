/**
 * The front door. Decides which school a request is for from the web address ONLY, hands out the public program files itself
 * (no school wakes up for them) and passes everything else to that school, with headers it set itself.
 */
import { FILES, TV_PAGE } from '../out/meta.mjs';
import { SCHOOL_ID } from './ids.mjs';
import { cleanHeaders } from './headers.mjs';
import { PART_IN } from './videos.mjs';
import { FILE_IN, withFile } from './files.mjs';
import { MOVE_PATH, moveDoor } from './move.mjs';
import { LOBBIES } from '../../../src/shared/screenCode.js';

const files = new Set(FILES);
const notFound = () => new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
const WAIT_PAGE = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>One moment</title><body style="font:20px sans-serif;text-align:center;padding:20vh 24px"><h1>One moment, please</h1><p>Many people opened this at the same time. Try again in a minute.</p></body></html>';
const SAFE = ['GET', 'HEAD', 'OPTIONS'];
/** Called by programs, not by our pages, so they bring no Origin. Each checks a key or a one-time code instead of a cookie. */
const NO_ORIGIN = /^\/(mcp|oauth\/(register|token|revoke))\/?$/i;

/** The one address of the live line, and the cookies that can open it. Without one the answer is the same 404, and no school wakes. */
const LINE = '/live-line';
const MAY_ASK = /(?:^|;\s*)__Host-(tachtach_session|tt_live|tt_screen)=[^;]/;
/** The line of a TV that waits for its code (src/lobby.mjs). No school is asked. */
const TV_LINE = '/tv-line';
const HAS_PASS = /(?:^|;\s*)__Host-tt_screen=[^;]/;

/** Tries to get in: a password, a 2-step code, a sign-in or invite link, a live word, an AI app's sign-in. */
const GET_IN = /^\/(login|invite|signin|oauth|live|tv)(\/|$)/i;

/** Tries that make the school check or store a password. */
const PASSWORD = /^\/(login\/?$|invite\/)/i;

/** One home has thousands of small IPv6 addresses, so those count per /48. */
export function addressGroup(ip) {
  if (!ip) return 'none';
  if (!ip.includes(':')) return ip;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return mapped[1];
  const [head, tail] = ip.toLowerCase().split('::');
  const a = head ? head.split(':') : []; const b = tail ? tail.split(':') : [];
  const all = tail === undefined ? a : [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b];
  return all.slice(0, 3).map((x) => x.replace(/^0+(?=.)/, '')).join(':');
}

/** Pictures, fonts and album photos of the school. */
const SCHOOL_FILE = /^\/(uploads|fonts|google-photos)\//i;

/**
 * Who asks: a stranger, a live viewer, a TV or a signed-in person. A whole building is one address, so each cookie that the school itself
 * called good (`x-tt-good`, middleware.js and lineGate.js) has counters of its own: nobody else on the same Wi-Fi can use them up. A cookie
 * can be made up, so until the school said yes all of one kind at one address share one counter. Kept in this Worker's memory only, by a short hash.
 */
const COOKIES = Object.entries({ staff: 'tachtach_session', viewer: 'tt_live', screen: 'tt_screen' }).map(([kind, name]) => [kind, new RegExp(`(?:^|;\\s*)__Host-${name}=([^;]+)`)]);
const good = new Map(); // school|kind|hash -> when the school last said so
const GOOD_MS = 10 * 60_000;
async function visitor(request, id) {
  const cookie = request.headers.get('cookie') ?? ''; const marks = {}; let kind = null; let known = null;
  for (const [k, re] of COOKIES) {
    const value = re.exec(cookie)?.[1]; if (!value) continue;
    kind ??= k; if (k === 'viewer') continue; // a whole room has the same live word
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))).subarray(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
    marks[k] = `${id}|${k}|${hash}`;
    if (!known && Date.now() - good.get(marks[k]) < GOOD_MS) { known = `${k}|${hash}`; kind = k; }
  }
  return { kind: kind ?? 'stranger', known, marks };
}
function remember(said, { marks }) {
  const mark = marks[said.headers.get('x-tt-good')]; if (!mark) return said;
  if (good.size >= 5000) good.clear();
  good.set(mark, Date.now()); return said;
}

/**
 * Limits before a school wakes (wrangler.jsonc has the numbers). Cloudflare counts per place and roughly, so this stops floods, not
 * the sixth wrong password: the app's own lockouts do that. A missing limiter is a broken deploy and must be loud; one that fails
 * for a moment lets people through, because the app still has its own limits.
 */
async function tooMany(request, url, id, env, isLine, from) {
  const who = `${id}|${addressGroup(request.headers.get('cf-connecting-ip'))}`;
  const cookie = request.headers.get('cookie') ?? '';
  // Files count by themselves: an album that a TV copies does not use up what its pages need.
  const isFile = from.kind !== 'stranger' && SCHOOL_FILE.test(url.pathname);
  const mine = `${who}|${from.known ?? from.kind}`;
  const checks = [[isFile ? env.LIMIT_FILES : env.LIMIT_ALL, mine], [env.LIMIT_SCHOOL, `${id}|${from.kind}${from.known ? '|known' : ''}${isFile ? '|files' : ''}`]];
  if (isLine) checks.push([env.LIMIT_LINE, mine]);
  // A whole room opens the live link at once; wrong words are counted by the app itself.
  if (/^\/live\/./i.test(url.pathname)) checks.push([env.LIMIT_LIVE, who]);
  else if (request.method === 'POST' && GET_IN.test(url.pathname)) checks.push([env.LIMIT_GET_IN, who]);
  // Each password can cost the school almost half a second of work: few per address, and one counter for the whole school. The school's
  // counter comes last, so what an address is refused does not use it up.
  if (request.method === 'POST' && PASSWORD.test(url.pathname)) checks.push([env.LIMIT_PASSWORD_ONE, who], [env.LIMIT_PASSWORD, `${id}|${/(?:^|;\s*)__Host-tachtach_trusted_device=[^;]/.test(cookie) ? 'known' : 'new'}`]);
  for (const [limiter, key] of checks) {
    if (typeof limiter?.limit !== 'function') throw new Error('A front door limiter is missing');
    try { if (!(await limiter.limit({ key })).success) return true; } catch { /* let through */ }
  }
  return false;
}

/** Web address -> school, kept for a minute: each look in the registry is paid for. A school that is switched off is off everywhere within two minutes. */
const hosts = new Map();
export const HOST_MS = 60_000;

async function schoolFor(url, env) {
  const name = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!/^[a-z0-9.-]{1,253}$/.test(name)) return null;
  const now = Date.now();
  const known = hosts.get(name);
  if (known && now - known.at < HOST_MS && now >= known.at) return known.id;
  const entry = await env.REGISTRY.get(`host:${name}`, { type: 'json', cacheTtl: 60 });
  const id = entry && !entry.off && typeof entry.id === 'string' && SCHOOL_ID.test(entry.id) ? entry.id : null;
  if (hosts.size >= 1000) hosts.clear();
  hosts.set(name, { id, at: now });
  return id;
}

async function programFile(request, url, env) {
  const r = await env.ASSETS.fetch(new Request(new URL(url.pathname, url), { method: request.method, headers: request.headers }));
  const out = new Response(r.body, r);
  out.headers.set('x-content-type-options', 'nosniff');
  out.headers.set('strict-transport-security', 'max-age=15552000');
  out.headers.set('cache-control', ['/sw.js', '/tv-sw.js'].includes(url.pathname) ? 'no-cache' : url.pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=604800');
  return out;
}

/** One address for every new TV: the welcome page with its code, or the screen when it already has a pass (the school looks whether that is still good). */
function tvPage(request, url) {
  const headers = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'strict-transport-security': 'max-age=15552000' };
  if (HAS_PASS.test(request.headers.get('cookie') ?? '')) return new Response(null, { status: 302, headers: { ...headers, location: '/screen' } });
  return new Response(request.method === 'HEAD' ? null : TV_PAGE, { headers: {
    ...headers, 'content-type': 'text/html; charset=utf-8', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer',
    'content-security-policy': `default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self' wss://${url.host}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  } });
}
async function tvLine(request, env) {
  const address = addressGroup(request.headers.get('cf-connecting-ip'));
  let n = 7; for (const c of address) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  const lobby = `lobby-${n % LOBBIES}`;
  for (const [limiter, key] of [[env.LIMIT_TV, address], [env.LIMIT_TV_ALL, lobby]]) {
    if (typeof limiter?.limit !== 'function') throw new Error('A front door limiter is missing');
    try { if (!(await limiter.limit({ key })).success) return new Response(null, { status: 429 }); } catch { /* let through: the lobby counts too */ }
  }
  return env.LOBBY.getByName(lobby).fetch(new Request('https://lobby/', { headers: { upgrade: 'websocket', 'x-tt-address': address } }));
}

/** Nobody stands by a TV: whatever goes wrong with one of its two pages, it asks again by itself. */
export async function handle(request, env) {
  const r = await answer(request, env).catch((e) => { if (!/^\/(tv|screen)\/?$/i.test(new URL(request.url).pathname)) throw e; console.error('[front]', e); return new Response('One moment, please.', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } }); });
  if (r.status < 400 || request.method !== 'GET' || !/^\/(tv|screen)\/?$/i.test(new URL(request.url).pathname)) return r;
  const out = new Response(r.body, r); out.headers.set('refresh', '30'); return out;
}
async function answer(request, env) {
  const url = new URL(request.url);
  const id = await schoolFor(url, env);
  if (!id) return notFound();
  if (url.protocol !== 'https:') { url.protocol = 'https:'; return Response.redirect(url.href, 308); }
  if (['GET', 'HEAD'].includes(request.method) && files.has(url.pathname)) return programFile(request, url, env);
  if (['GET', 'HEAD'].includes(request.method)) {
    if (url.pathname === '/tv') return tvPage(request, url);
    if (url.pathname === '/connect') return new Response(null, { status: 302, headers: { location: '/admin/screens', 'cache-control': 'no-store' } }); // short, to type on a phone; the code after # goes along
  }
  if (MOVE_PATH.test(url.pathname)) { // a program with a one-time code of its own, never a page
    if (await tooMany(request, url, id, env, false, { kind: 'stranger' })) return Response.json({ error: 'Too many requests. Please wait a minute.' }, { status: 429, headers: { 'cache-control': 'no-store', 'retry-after': '20' } });
    return moveDoor(request, url, id, env);
  }
  const isLine = request.headers.get('upgrade') !== null;
  if ((isLine || !SAFE.includes(request.method)) && !NO_ORIGIN.test(url.pathname) && request.headers.get('origin') !== `https://${url.host}`) {
    return Response.json({ error: 'That request did not come from this page. Open the page again and retry.' }, { status: 403, headers: { 'cache-control': 'no-store' } });
  }
  if (url.pathname === TV_LINE) return isLine && request.method === 'GET' ? tvLine(request, env) : notFound();
  if ((isLine || url.pathname === LINE) && !(isLine && url.pathname === LINE && request.method === 'GET' && MAY_ASK.test(request.headers.get('cookie') ?? ''))) return notFound();
  const from = await visitor(request, id);
  if (await tooMany(request, url, id, env, isLine, from)) {
    const headers = { 'cache-control': 'no-store', 'retry-after': '60' };
    if (request.method === 'GET' && (request.headers.get('accept') ?? '').includes('text/html')) return new Response(WAIT_PAGE, { status: 429, headers: { ...headers, 'content-type': 'text/html; charset=utf-8', 'x-content-type-options': 'nosniff' } });
    return Response.json({ error: 'Too many requests. Please wait a minute.' }, { status: 429, headers });
  }
  const headers = cleanHeaders(request, url); const school = env.SCHOOL.getByName(id);
  // A GIF or a short video, or a piece of a long one: up to 50 MB. The school only says whether it may come (src/files.mjs).
  if (request.method === 'PUT' && (FILE_IN.test(url.pathname) || PART_IN.test(url.pathname))) {
    for (const h of ['content-length', 'content-type', 'transfer-encoding']) headers.delete(h);
    return withFile(request, remember(await school.fetch(new Request(url, { method: 'PUT', headers, redirect: 'manual' })), from), env.FILES, id, (file) => school.fileCame(file));
  }
  return withFile(request, remember(await school.fetch(new Request(request, { headers, redirect: 'manual' })), from), env.FILES, id);
}
