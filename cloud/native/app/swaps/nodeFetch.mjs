/** Instead of the node-fetch package (it needs raw sockets): Cloudflare's own fetch, with node-fetch's `timeout` option. Without one it is 20 s: a site that never answers would keep the school awake. */
const MOST = 20_000;
export default async function fetchLikeNode(url, options = {}) {
  const { agent, timeout = MOST, compress, size, ...rest } = options;
  if (rest.signal) return fetch(url, rest);
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), timeout); // cleared below: a forgotten timer would keep the school awake
  try {
    const r = await fetch(url, { ...rest, signal: stop.signal });
    const body = r.body ? await r.arrayBuffer() : null;
    const whole = new Response([101, 204, 205, 304].includes(r.status) ? null : body, { status: r.status, statusText: r.statusText, headers: r.headers });
    Object.defineProperty(whole, 'url', { value: r.url });
    return whole;
  } finally { clearTimeout(timer); }
}
export const { Headers, Request, Response, FormData, Blob } = globalThis;
