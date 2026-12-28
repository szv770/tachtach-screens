/** Headers a visitor may never bring along: our own, and every header that claims who or where the visitor is. */
const NEVER = /^(x-tt-|x-forwarded|x-real-ip$|x-client-ip$|x-cluster-client-ip$|x-original-|x-rewrite-|true-client-ip$|fastly-client-ip$|forwarded$|via$|proxy-|cf-)/i;

export function cleanHeaders(request, url) {
  const ip = request.headers.get('cf-connecting-ip');
  const out = new Headers();
  for (const [k, v] of request.headers) if (!NEVER.test(k)) out.append(k, v);
  out.set('host', url.host);
  out.set('x-forwarded-proto', 'https');
  if (ip) out.set('x-forwarded-for', ip);
  return out;
}
/** Second check, inside the school. */
export function withoutInternalHeaders(headers) {
  const out = new Headers(headers);
  for (const k of [...out.keys()]) if (/^x-tt-/i.test(k)) out.delete(k);
  return out;
}
