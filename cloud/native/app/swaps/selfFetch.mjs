/** Instead of src/server/selfFetch.js: what the app tells the outside world, asked without leaving this copy. */
export async function selfFetch(req, method, path, { json = false } = {}) {
  try {
    const r = await __host.selfRequest(path, {
      method, body: json ? '{}' : undefined,
      headers: { host: req.get('host'), 'x-forwarded-proto': req.protocol, ...(json ? { 'content-type': 'application/json' } : {}) },
    });
    const text = await r.text();
    let body = null;
    try { body = JSON.parse(text); } catch { /* not JSON */ }
    return { status: r.status, headers: Object.fromEntries(r.headers), body };
  } catch { return { status: 0, headers: {}, body: null }; }
}
