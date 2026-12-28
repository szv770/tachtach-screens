/**
 * The few places where the app behaves differently inside a Cloudflare Worker (cloud/native/, docs/saas/NO-SERVER-PLAN.md).
 * On the Pi and on Windows TACHTACH_CLOUD_NATIVE is never set: cloudNative() is false and nothing here runs.
 *
 *  - Local trust is OFF: on Cloudflare every request looks as if it came from this machine (middleware.js isLocalRequest).
 *  - The app calling itself (AI tools) proves it with a one-time ticket made in memory, never with an address.
 *  - Cookies are `__Host-` cookies: Secure, this exact address only. A cookie without the prefix is ignored.
 *  - Things that need a program Cloudflare does not have say so instead of half working.
 */
import crypto from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';

export const cloudNative = (env = process.env) => env.TACHTACH_CLOUD_NATIVE === '1';

// ── Self calls ──────────────────────────────────────────────────────────────
const tickets = new Set();
/** A proof for exactly one request the app makes to itself. */
export function newInternalTicket() {
  const t = crypto.randomBytes(32).toString('hex');
  tickets.add(t);
  if (tickets.size > 200) tickets.delete(tickets.values().next().value);
  return t;
}
/** True once per ticket. */
export const takeInternalTicket = (t) => typeof t === 'string' && tickets.delete(t);

// ── Cookies ─────────────────────────────────────────────────────────────────
const PREFIX = '__Host-';
/** After cookie-parser: the rest of the app keeps using the short names. */
export function hostCookies(req, res, next) {
  const own = {};
  for (const [k, v] of Object.entries(req.cookies || {})) if (k.startsWith(PREFIX)) own[k.slice(PREFIX.length)] = v;
  req.cookies = own;
  const { cookie } = res;
  res.cookie = function hostCookie(name, value, opts = {}) {
    const { domain, ...rest } = opts;
    return cookie.call(this, PREFIX + name, value, { ...rest, secure: true, path: '/' });
  };
  next();
}

// ── A save the database refused (document too large) ─────────────────────────
const refusals = new AsyncLocalStorage();
/** Called by the cloud store; the routes' own catch would only say "Failed to save". */
export function noteRefusal(message) { const r = refusals.getStore(); if (r) r.message = message; }
/** First middleware: the person who saved reads the real reason. */
export function explainRefusals(_req, res, next) {
  const seen = { message: null };
  const { json } = res;
  res.json = function jsonWithReason(body) {
    if (seen.message && this.statusCode >= 400) { this.status(413); return json.call(this, { error: seen.message, code: 'document_too_large' }); }
    return json.call(this, body);
  };
  refusals.run(seen, next);
}

// ── Live updates ────────────────────────────────────────────────────────────
/** An open SSE line would keep the school awake (and paid for). 204 tells the browser to stop trying; the live line comes in step 3. */
export const noStreamYet = (_req, res) => res.status(204).end();

// ── Not there yet ───────────────────────────────────────────────────────────
const LATER = [
  [/^\/api\/(upload|logo|fonts|shiurim\/photo)\/?$/, 'Adding pictures, videos, PDFs and fonts'],
  [/^\/api\/google-album(\/[^/]+(\/sync)?)?\/?$/, 'Google Photos albums'], // changing one would download its photos again
  [/^\/api\/system\/update\/?$/, 'Updating from this page (the cloud version is updated for you)'],
  [/^\/api\/system\/data-pack\/(upload|build)\/?$/, 'Installing a data pack'],
  [/^\/api\/screen\/restart\/?$/, 'Restarting the TV'],
];
export const notInCloudYet = (what) => `${what} is not available in the cloud version yet.`;
/** Mounted after sign-in and the role check, so it tells a stranger nothing. */
export function cloudLater(req, res, next) {
  if (req.method !== 'POST' && req.method !== 'PUT') return next();
  const path = req.originalUrl.split('?')[0].toLowerCase();
  const hit = LATER.find(([re]) => re.test(path));
  return hit ? res.status(501).json({ error: notInCloudYet(hit[1]), code: 'not_in_cloud' }) : next();
}
