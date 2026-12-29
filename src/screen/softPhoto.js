/**
 * The blurred backdrop of a Google photo, cloud version only: Google sends a tiny copy of the photo ("...-tiny.jpg"), and this page makes
 * it soft, once per photo: drawn very small and big again (not every browser can blur a canvas). On the Pi the server blurs it, and
 * those files ("...-blur.jpg") pass through here untouched.
 */
const SOFT = new Map(); // address -> the soft picture, about 1 kB each
const step = (from, w, h) => {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { alpha: false }); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(from, 0, 0, w, h);
  return c;
};
/** After a picture is loaded. The shape is that of the photo, the slide cuts it as it does the tiny one. */
export function soften(url, img) {
  if (!/-tiny\.\w+$/.test(url) || SOFT.has(url)) return;
  try { SOFT.set(url, step(step(img, 8, 6), 64, 48).toDataURL('image/jpeg', 0.7)); } catch { /* the tiny one will do */ }
}
/** What to show for this address. */
export const softOf = (url) => SOFT.get(url) ?? url;
