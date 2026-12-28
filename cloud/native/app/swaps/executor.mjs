/** Instead of src/server/mcp/executor.js: the AI tools' request goes straight to this school's own copy of the app, with a one-time ticket. */
import { newInternalTicket } from '../../../../src/server/cloudNative.js';
import { INTERNAL_HEADER } from '../../../../src/server/middleware.js';

export function createExecutor({ key, clientIp = '' }) {
  async function send(method, path, headers, body) {
    const r = await __host.selfRequest(path, {
      method, body,
      headers: { ...headers, authorization: `Bearer ${key}`, [INTERNAL_HEADER]: newInternalTicket(), ...(clientIp ? { 'x-forwarded-for': clientIp } : {}) },
    });
    const text = await r.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: r.status, body: json, text };
  }
  const callApi = (method, path, body) => (body === undefined
    ? send(method, path, {})
    : send(method, path, { 'content-type': 'application/json' }, JSON.stringify(body)));
  callApi.upload = (path, { field = 'media', filename, contentType, buffer }) => {
    const form = new FormData();
    form.append(field, new Blob([buffer], { type: contentType }), String(filename).replace(/[^\w.-]/g, '_'));
    return send('POST', path, {}, form);
  };
  return callApi;
}
