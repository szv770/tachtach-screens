// The seams the Cloudflare Worker version uses (src/server/cloudNative.js) do nothing on the Pi. The cloud side itself: npm run test:cloud.
import test from 'node:test';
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
