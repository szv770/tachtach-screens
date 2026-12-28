/**
 * The front door. Decides which school a request is for from the web address ONLY, hands out the public program files itself
 * (no school wakes up for them) and passes everything else to that school, with headers it set itself.
 */
import { FILES } from '../out/meta.mjs';
import { SCHOOL_ID } from './ids.mjs';
import { cleanHeaders } from './headers.mjs';

const files = new Set(FILES);
const notFound = () => new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
const SAFE = ['GET', 'HEAD', 'OPTIONS'];
/** Called by programs, not by our pages, so they bring no Origin. Each checks a key or a one-time code instead of a cookie. */
const NO_ORIGIN = /^\/(mcp|oauth\/(register|token|revoke))\/?$/i;

/** The one address of the live line, and the cookies that can open it (step 5 adds the TV's pass). Without one the answer is the same 404, and no school wakes. */
const LINE = '/live-line';
const MAY_ASK = /(?:^|;\s*)__Host-(tachtach_session|tt_live)=[^;]/;

/** Tries to get in: a password, a 2-step code, a sign-in or invite link, a live word, an AI app's sign-in. */
const GET_IN = /^\/(login|invite|signin|oauth|live)(\/|$)/i;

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

/**
 * Limits before a school wakes (wrangler.jsonc has the numbers). Cloudflare counts per place and roughly, so this stops floods, not
 * the sixth wrong password: the app's own lockouts do that. A missing limiter is a broken deploy and must be loud; one that fails
 * for a moment lets people through, because the app still has its own limits.
 */
async function tooMany(request, url, id, env, isLine) {
  const who = `${id}|${addressGroup(request.headers.get('cf-connecting-ip'))}`;
  const checks = [[env.LIMIT_ALL, who], [env.LIMIT_SCHOOL, id]];
  if (isLine) checks.push([env.LIMIT_LINE, who]);
  if (GET_IN.test(url.pathname) && (request.method === 'POST' || /^\/live\/./i.test(url.pathname))) checks.push([env.LIMIT_GET_IN, who]);
  for (const [limiter, key] of checks) {
    if (typeof limiter?.limit !== 'function') throw new Error('A front door limiter is missing');
    try { if (!(await limiter.limit({ key })).success) return true; } catch { /* let through */ }
  }
  return false;
}

async function schoolFor(url, env) {
  const name = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!/^[a-z0-9.-]{1,253}$/.test(name)) return null;
  const entry = await env.REGISTRY.get(`host:${name}`, { type: 'json', cacheTtl: 60 });
  return entry && !entry.off && typeof entry.id === 'string' && SCHOOL_ID.test(entry.id) ? entry.id : null;
}

async function programFile(request, url, env) {
  const r = await env.ASSETS.fetch(new Request(new URL(url.pathname, url), { method: request.method, headers: request.headers }));
  const out = new Response(r.body, r);
  out.headers.set('x-content-type-options', 'nosniff');
  out.headers.set('strict-transport-security', 'max-age=15552000');
  out.headers.set('cache-control', url.pathname === '/sw.js' ? 'no-cache' : url.pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=604800');
  return out;
}

export async function handle(request, env) {
  const url = new URL(request.url);
  const id = await schoolFor(url, env);
  if (!id) return notFound();
  if (url.protocol !== 'https:') { url.protocol = 'https:'; return Response.redirect(url.href, 308); }
  if (['GET', 'HEAD'].includes(request.method) && files.has(url.pathname)) return programFile(request, url, env);
  const isLine = request.headers.get('upgrade') !== null;
  if ((isLine || !SAFE.includes(request.method)) && !NO_ORIGIN.test(url.pathname) && request.headers.get('origin') !== `https://${url.host}`) {
    return Response.json({ error: 'That request did not come from this page. Open the page again and retry.' }, { status: 403, headers: { 'cache-control': 'no-store' } });
  }
  if ((isLine || url.pathname === LINE) && !(isLine && url.pathname === LINE && request.method === 'GET' && MAY_ASK.test(request.headers.get('cookie') ?? ''))) return notFound();
  if (await tooMany(request, url, id, env, isLine)) {
    return Response.json({ error: 'Too many requests. Please wait a minute.' }, { status: 429, headers: { 'cache-control': 'no-store', 'retry-after': '60' } });
  }
  return env.SCHOOL.getByName(id).fetch(new Request(request, { headers: cleanHeaders(request, url), redirect: 'manual' }));
}
