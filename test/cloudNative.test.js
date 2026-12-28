// The seams the Cloudflare Worker version uses (src/server/cloudNative.js) do nothing on the Pi. The cloud side itself: npm run test:cloud.
import test from 'node:test';
import { memoryCodes, storedCodes } from '../src/server/oauth/codes.js';
import assert from 'node:assert/strict';
import { cloudNative, newInternalTicket, takeInternalTicket, notInCloudYet } from '../src/server/cloudNative.js';
import { storeIsTheOnlyCopy, largeDocuments, storeDocument, forgetDocument } from '../src/server/cloudStore.js';
import { isLocalRequest, csrfProtection } from '../src/server/middleware.js';
import { trustProxyFor } from '../src/server/clientIp.js';
import { csrfFromCookies } from '../src/shared/csrfCookie.js';

const kiosk = { socket: { remoteAddress: '127.0.0.1' }, headers: { host: 'localhost:3000' } };

test('off unless the flag is exactly 1', () => {
  assert.equal(cloudNative({}), false);
  for (const v of ['0', 'true', '', undefined]) assert.equal(cloudNative({ TACHTACH_CLOUD_NATIVE: v }), false);
  assert.equal(cloudNative({ TACHTACH_CLOUD_NATIVE: '1' }), true);
  assert.equal(cloudNative(), false, 'and off here');
});

test('on the Pi: the kiosk is local, no proxy is trusted, the store hooks do nothing', async () => {
  assert.equal(isLocalRequest(kiosk), true);
  assert.equal(trustProxyFor({}), null);
  assert.equal(trustProxyFor({ TRUST_PROXY: '1' }), 'loopback');
  assert.equal(storeIsTheOnlyCopy(), false);
  assert.deepEqual(largeDocuments(), []);
  assert.equal(await forgetDocument('x.json'), undefined);
  assert.equal(await storeDocument('x.json', '{}'), undefined);
});

test('with the flag nobody is local, and exactly one front door is trusted', () => {
  process.env.TACHTACH_CLOUD_NATIVE = '1';
  try { assert.equal(isLocalRequest(kiosk), false); } finally { delete process.env.TACHTACH_CLOUD_NATIVE; }
  assert.equal(trustProxyFor({ TACHTACH_CLOUD_NATIVE: '1', TRUST_PROXY: '1' }), 1);
});

test('a ticket for the app calling itself works once', () => {
  const t = newInternalTicket();
  assert.equal(takeInternalTicket(t), true);
  assert.equal(takeInternalTicket(t), false);
  for (const bad of [undefined, '', 'x', [t], {}]) assert.equal(takeInternalTicket(bad), false);
});

test('the anti-forgery cookie: the locked name wins, the Pi name still works', () => {
  assert.equal(csrfFromCookies('a=1; _csrf=n.abc%3D; b=2'), 'n.abc=');
  assert.equal(csrfFromCookies('_csrf=planted; __Host-_csrf=real'), 'real');
  assert.equal(csrfFromCookies('x_csrf=no'), '');
  assert.equal(csrfFromCookies(undefined), '');
  assert.match(notInCloudYet('This'), /not available in the cloud version yet/);
});

test('going back to the Pi at the same address: the cloud cookie is removed, and only then', () => {
  const run = (cookies) => { const cleared = []; const res = { cookie() {}, clearCookie: (n, o) => cleared.push([n, o.path, o.secure]) }; csrfProtection({ method: 'GET', cookies: { tachtach_session: 's', ...cookies }, headers: {} }, res, () => {}); return cleared; };
  assert.deepEqual(run({ '__Host-_csrf': 'old' }), [['__Host-_csrf', '/', true]]);
  assert.deepEqual(run({}), []);
});

test('sign-in codes of AI apps: in memory on the Pi, a document in the cloud; same rules in both: once, a minute, gone after', async () => {
  let doc = null; let writes = 0; let t = 1000; const now = () => t;
  let chain = Promise.resolve();
  const update = (fn) => { chain = chain.then(async () => { const next = await fn(structuredClone(doc) ?? {}); if (typeof next !== 'symbol') { doc = next; writes++; } }); return chain; };
  const stored = storedCodes({ now, read: async () => doc, update });
  for (const codes of [memoryCodes({ now }), stored]) {
    t = 1000;
    await codes.put('a', { expiresAt: 2000, n: 1 }); await codes.put('b', { expiresAt: 2000, n: 2 });
    const both = await Promise.all([codes.take('a'), codes.take('a')]);
    assert.deepEqual(both.filter(Boolean), [{ expiresAt: 2000, n: 1 }]);
    assert.equal(await codes.take('__proto__'), null); assert.equal(await codes.take('guess'), null);
    t = 2000; assert.equal(await codes.take('b'), null, 'too late');
  }
  const before = writes; await stored.take('guess'); await stored.sweep(); assert.equal(writes, before, 'a guess or an empty sweep never writes');
  await stored.put('c', { expiresAt: 2500 }); t = 3000; await stored.sweep(); assert.deepEqual(doc, { codes: {} });
  for (let i = 0; i < 510; i++) await stored.put(`k${i}`, { expiresAt: 9000 });
  assert.equal(Object.keys(doc.codes).length, 500);
});
