/** What a TV of the cloud version keeps for days without internet, and what it never keeps (cloud/native/tv-sw/rules.js, src/screen/lib/tvCopy.js). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { DATA, mayKeep, overLimit, LIMIT, BIGGEST } from '../cloud/native/tv-sw/rules.js';
import { whatToKeep, keepCopy, wipeCopy } from '../src/screen/lib/tvCopy.js';

test('only what is on the list is kept: never the video link, a video, or anything of the admin', () => {
  for (const p of ['/api/kiddush-levana/shown', '/api/google-album/a1/photos', '/api/rss/cache/f1']) assert.ok(DATA.test(p), p);
  for (const p of ['/api/screen/video-link', '/api/video-link', '/api/screen/videos/x', '/api/screens', '/api/me', '/api/roster', '/api/google-albums', '/api/google-album/a/b/photos', '/api/stat', '/admin/', '/live/word']) assert.ok(!DATA.test(p) && !mayKeep(p), p);
  for (const p of ['/uploads/a-b.jpg', '/fonts/My%20Font.woff2', '/google-photos/a/b.webp']) assert.ok(mayKeep(p), p);
  for (const p of ['/uploads/a.mp4', '/uploads/a.webm', '/uploads/../data/users.json', '/uploads/../x.png', '/uploads/a.pdf', '/data/a.png', 'https://other.test/uploads/a.png']) assert.ok(!mayKeep(p), p);
});
test('the limit: far under what a small stick can spare; unused for two weeks goes, then the longest unused', () => {
  assert.ok(LIMIT <= 400 * 1024 * 1024 && BIGGEST < LIMIT);
  const index = { old: [1, 80], a: [40, 98], b: [50, 99], c: [30, 99], now: [60, 100] };
  assert.deepEqual(overLimit(index, 1000, 100), ['old']); assert.deepEqual(overLimit(index, 100, 100), ['old', 'a', 'b']); assert.deepEqual(overLimit(index, 0, 100).length, 5); assert.deepEqual(overLimit({}, 0, 1), []);
});
test('what is brought ahead: pictures of slides that are on, posts, pages of a PDF, the logo, fonts, speakers; lists of albums and feeds', () => {
  const k = whatToKeep({
    slides: [{ type: 'IMAGE_SLIDE', enabled: true, imageUrl: '/uploads/1.jpg', blurUrl: '/uploads/1-blur.jpg' }, { type: 'IMAGE_SLIDE', enabled: false, imageUrl: '/uploads/off.jpg' }, { type: 'PDF_SLIDE', enabled: true, pdfPages: ['/uploads/p.jpg', '/uploads/p-p02.jpg'] },
      { type: 'VIDEO_SLIDE', enabled: true, videoUrl: '/uploads/v.mp4' }, { type: 'GOOGLE_PHOTOS_SLIDE', enabled: true, googleAlbumId: 'g1' }, { type: 'RSS_SLIDE', enabled: true, rssFeedId: 'f1' }],
    announcements: [{ content: { imageUrl: '/uploads/post.png' } }, { archivedAt: 'x', content: { imageUrl: '/uploads/gone.png' } }], settings: { credit: { enabled: false, logo: { url: '/uploads/logo.png' } } },
    fonts: [{ name: 'x', filename: 'My Font.ttf' }], shiurim: { people: [{ photo: { id: 'abc' } }] }, videoLink: { set: true },
  });
  assert.deepEqual(k.files.sort(), ['/fonts/My%20Font.ttf', '/uploads/1-blur.jpg', '/uploads/1.jpg', '/uploads/logo.png', '/uploads/p-p02.jpg', '/uploads/p.jpg', '/uploads/post.png', '/uploads/spk-abc.jpg']);
  assert.deepEqual(k.answers.sort(), ['/api/google-album/g1/photos', '/api/kiddush-levana/shown', '/api/rss/cache/f1']); assert.ok(k.files.every(mayKeep) && k.answers.every((a) => DATA.test(a)));
  assert.deepEqual(whatToKeep(null).files, []);
});
test('on the Pi and in the admin nothing is registered: only an answer that says "you are a TV" starts it', async () => {
  let asked = 0; const nav = { serviceWorker: { register: async () => { asked++; throw new Error('no'); }, getRegistrations: async () => [] } };
  Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true }); globalThis.window = { caches: {} }; globalThis.caches = { keys: async () => [] };
  try {
    await keepCopy({ headers: new Headers() }, {}); assert.equal(asked, 0);
    await keepCopy({ headers: new Headers({ 'x-tt-tv': '1' }) }, {}); assert.equal(asked, 1); await wipeCopy();
    await keepCopy({ headers: new Headers({ 'x-tt-tv': '1' }) }, {}); assert.equal(asked, 1, 'not after a disconnect');
  } finally { delete globalThis.window; delete globalThis.caches; }
});
