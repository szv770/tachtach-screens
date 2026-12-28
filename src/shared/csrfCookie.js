/** The anti-forgery token from document.cookie. The cloud version calls the cookie `__Host-_csrf` (src/server/cloudNative.js); that one wins. */
export function csrfFromCookies(cookies) {
  const s = String(cookies || '');
  const m = /(?:^|;\s*)__Host-_csrf=([^;]*)/.exec(s) || /(?:^|;\s*)_csrf=([^;]*)/.exec(s);
  return m ? decodeURIComponent(m[1]) : '';
}
