/**
 * Instead of src/server/safeFetch.js: the same rules and the same words, on every redirect hop, with Cloudflare's own fetch.
 * One difference: this fetch can not be pinned to the address that was checked. A name that changes its answer between the check
 * and the connection therefore reaches at most what any Worker can reach: the public internet (compatibility flag
 * global_fetch_strictly_public). There is no private network behind it.
 */
import dns from 'node:dns/promises';
import net from 'node:net';
import { isPrivateAddress } from '../../../../src/shared/embedCheck.js';
import { clientError } from '../../../../src/server/safeError.js';
import { timeFor } from '../outsideTime.mjs';

const PRIVATE_MSG = 'That address is on a private network.';
/** Names a normal computer finds on itself or its own network; here a public name server would be asked, so refuse them by name. */
const LOCAL_NAME = /^[^.]+\.?$|(^|\.)(localhost|local|internal|intranet|lan|home|corp|arpa)\.?$/i;

async function defaultResolve(host) {
  const [v4, v6] = await Promise.allSettled([dns.resolve4(host), dns.resolve6(host)]);
  const addrs = [...(v4.value || []).map((address) => ({ address, family: 4 })), ...(v6.value || []).map((address) => ({ address, family: 6 }))];
  if (!addrs.length) throw Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' });
  return addrs;
}

export async function resolvePublic(hostname, { resolve = defaultResolve, isPrivate = isPrivateAddress } = {}) {
  const host = String(hostname).replace(/^\[|\]$/g, '');
  if (isPrivate(host)) throw clientError(PRIVATE_MSG);
  if (net.isIP(host)) return [{ address: host, family: net.isIP(host) }];
  if (LOCAL_NAME.test(host)) throw clientError(PRIVATE_MSG);
  const addrs = await resolve(host);
  if (!addrs || !addrs.length || addrs.some((a) => isPrivate(a.address))) throw clientError(PRIVATE_MSG);
  return addrs.map((a) => ({ address: a.address, family: a.family || net.isIP(a.address) }));
}

async function readBody(r, maxBytes) {
  const chunks = []; let size = 0;
  for await (const c of r.body || []) {
    size += c.length;
    if (size > maxBytes) throw clientError('The response is too large.');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

export async function safeFetch(startUrl, opts = {}) {
  const o = { method: 'GET', headers: {}, timeoutMs: 15000, maxBytes: 5 * 1024 * 1024, maxRedirects: 5, httpsOnly: false, headersOnly: false, ...opts };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeFor(o.timeoutMs));
  const late = new Promise((_, no) => { ctrl.signal.addEventListener('abort', () => no(new Error('too late')), { once: true }); }); // a name server that never answers counts too
  late.catch(() => {});
  try {
    let url = new URL(startUrl);
    for (let hop = 0; hop <= o.maxRedirects; hop++) {
      if (url.protocol !== 'https:' && !(url.protocol === 'http:' && !o.httpsOnly)) throw clientError(o.httpsOnly ? 'Only https:// addresses are allowed.' : 'Only http:// and https:// addresses are allowed.');
      if (url.username || url.password) throw clientError('Addresses with a login in them are not allowed.');
      if (o.allowHost && !o.allowHost(url.hostname.toLowerCase())) throw clientError('That address is not allowed.');
      if (o.onHop) await o.onHop(url);
      await Promise.race([resolvePublic(url.hostname, o), late]);
      const r = await fetch(url, { method: o.method, headers: o.headers, body: o.body ?? undefined, redirect: 'manual', signal: ctrl.signal });
      const headers = Object.fromEntries(r.headers);
      const next = r.status >= 300 && r.status < 400 && headers.location;
      if (next || o.headersOnly) await r.body?.cancel();
      if (next) { url = new URL(next, url); continue; }
      const body = o.headersOnly ? Buffer.alloc(0) : await readBody(r, o.maxBytes);
      return { status: r.status, ok: r.status >= 200 && r.status < 300, url: url.toString(), headers, body, text: () => body.toString('utf8') };
    }
    throw clientError('Too many redirects.');
  } catch (err) {
    if (ctrl.signal.aborted) throw clientError('The site took too long to answer.');
    throw err;
  } finally {
    ctrl.abort(); // also drops a connection that was refused half way
    clearTimeout(timer);
  }
}

export default safeFetch;
