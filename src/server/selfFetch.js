/** Ask THIS server, over loopback, what it tells the outside world (used by routes/ai.js). The cloud build swaps this file (cloud/native/app/swaps). */
import http from 'node:http';

export function selfFetch(req, method, path, { json = false } = {}) {
  return new Promise((resolve) => {
    const proto = req.protocol === 'https' ? 'https' : 'http';
    const r = http.request({
      host: '127.0.0.1', port: req.socket.localPort, path, method,
      headers: { host: req.get('host'), 'x-forwarded-proto': proto, ...(json ? { 'content-type': 'application/json', 'content-length': 2 } : {}) },
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => { let body = null; try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { /* not JSON */ } resolve({ status: res.statusCode, headers: res.headers, body }); });
    });
    r.setTimeout(8000, () => { r.destroy(); resolve({ status: 0, headers: {}, body: null }); });
    r.on('error', () => resolve({ status: 0, headers: {}, body: null }));
    r.end(json ? '{}' : undefined);
  });
}
