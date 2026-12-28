/** Instead of the node-fetch package (it needs raw sockets): Cloudflare's own fetch, with node-fetch's `timeout` option. Without one it is 20 s: a site that never answers would keep the school awake. */
import { timeFor } from '../outsideTime.mjs';

const MOST = 20_000;
export default async function fetchLikeNode(url, options = {}) {
  const { agent, timeout = MOST, compress, size, ...rest } = options;
  const most = timeFor(timeout);
  const stop = new AbortController();
  const theirs = rest.signal; const pass = () => stop.abort(theirs.reason); // the caller's own way to stop still works
  if (theirs?.aborted) pass(); else theirs?.addEventListener('abort', pass, { once: true });
  const timer = setTimeout(() => stop.abort(), most); // cleared below: a forgotten timer would keep the school awake
  try {
    const r = await fetch(url, { ...rest, signal: stop.signal });
    const body = r.body ? await r.arrayBuffer() : null;
    const whole = new Response([101, 204, 205, 304].includes(r.status) ? null : body, { status: r.status, statusText: r.statusText, headers: r.headers });
    Object.defineProperty(whole, 'url', { value: r.url });
    return whole;
  } finally { clearTimeout(timer); theirs?.removeEventListener('abort', pass); }
}
export const { Headers, Request, Response, FormData, Blob } = globalThis;
