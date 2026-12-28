export default (u,o={})=>{ const {agent,timeout,compress,size,...r}=o; return fetch(u, timeout&&!r.signal?{...r,signal:AbortSignal.timeout(timeout)}:r); };
export const Headers=globalThis.Headers, Request=globalThis.Request, Response=globalThis.Response;
