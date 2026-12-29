/** What leaves the school (refresh, checked fetches) and the AI connector calling the app from inside. The "internet" is made up here. */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { startCloud } from './lib.mjs';

const RSS = '<?xml version="1.0"?><rss version="2.0"><channel><title>Made-up news</title><item><title>First made-up item</title><link>https://feeds.test/1</link><description>Hello</description></item></channel></rss>';
const DNS = { 'feeds.test': '93.184.216.34', 'inside.test': '10.0.0.5', 'meta.test': '169.254.169.254' };
const asked = [];
/** Answers DNS-over-HTTPS (how node:dns works in a Worker) and a few made-up sites. */
async function outside(request) {
  const url = new URL(request.url); asked.push(request.url);
  if (url.searchParams.has('name') && /dns/.test(url.hostname + url.pathname)) {
    const name = url.searchParams.get('name').replace(/\.$/, ''); const type = url.searchParams.get('type');
    const Answer = DNS[name] && /^(A|1)$/.test(type) ? [{ name, type: 1, TTL: 60, data: DNS[name] }] : [];
    return Response.json({ Status: Answer.length ? 0 : 3, TC: false, RD: true, RA: true, AD: false, CD: false, Question: [{ name, type: 1 }], Answer }, { headers: { 'content-type': 'application/dns-json' } });
  }
  if (url.href === 'https://feeds.test/x.xml') return new Response(RSS, { headers: { 'content-type': 'application/rss+xml' } });
  if (url.href === 'https://feeds.test/moved') return new Response(null, { status: 302, headers: { location: '/x.xml' } });
  if (url.href === 'https://feeds.test/to-inside') return new Response(null, { status: 302, headers: { location: 'http://inside.test/admin' } });
  if (url.href === 'https://feeds.test/to-number') return new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/' } });
  if (url.href === 'https://feeds.test/loop') return new Response(null, { status: 302, headers: { location: '/loop' } });
  if (url.href === 'https://feeds.test/big') return new Response('x'.repeat(3000));
  if (url.href === 'https://feeds.test/slow') { await new Promise((r) => setTimeout(r, 1500)); return new Response('late'); }
  return new Response('nothing here', { status: 404 });
}

let cloud; let school;
before(async () => {
  cloud = await startCloud({ outside });
  school = await cloud.addSchool({ host: 'one.test', docs: { 'rss-feeds.json': [{ id: 'feed1', name: 'Made-up feed', url: 'https://feeds.test/x.xml', enabled: true }] } });
});
after(async () => { await cloud.stop(); cloud.remove(); });
const fetched = (url, options) => school.app({ what: 'safeFetch', url, options });

test('checked fetches: the same rules and words as on the Pi, on every hop', async () => {
  assert.equal((await fetched('https://feeds.test/x.xml')).text, RSS);
  const moved = await fetched('https://feeds.test/moved'); assert.equal(moved.status, 200); assert.equal(moved.url, 'https://feeds.test/x.xml');
  const no = async (url, message, options) => assert.deepEqual(await fetched(url, options), { error: message, clientSafe: true }, url);
  const PRIVATE = 'That address is on a private network.';
  for (const u of ['http://127.0.0.1/', 'http://[::1]/', 'http://localhost/', 'http://10.1.2.3/', 'http://169.254.169.254/latest/meta-data', 'http://2130706433/', 'http://0x7f.1/', 'https://inside.test/', 'https://meta.test/', 'https://feeds.test/to-inside', 'https://feeds.test/to-number']) await no(u, PRIVATE);
  await no('ftp://feeds.test/x', 'Only http:// and https:// addresses are allowed.');
  await no('http://feeds.test/x.xml', 'Only https:// addresses are allowed.', { httpsOnly: true });
  await no('https://user:pass@feeds.test/x.xml', 'Addresses with a login in them are not allowed.');
  await no('https://feeds.test/loop', 'Too many redirects.');
  await no('https://feeds.test/big', 'The response is too large.', { maxBytes: 1000 });
  await no('https://feeds.test/slow', 'The site took too long to answer.', { timeoutMs: 300 });
  assert.ok(!asked.some((u) => /^http:\/\/(inside|127|10\.)/.test(u)), 'no private address was ever contacted');
  assert.equal((await school.probe('timers')).open, 0, 'and no timer stays behind');
});

test('waking up asks no site anything; the refresh is a separate call, and what it brings is stored', async () => {
  asked.length = 0;
  await school.nap();
  const b = school.browser(); await b.login();
  assert.deepEqual(asked, []);
  const done = await school.probe('refresh');
  assert.equal(done['feed:feed1'], true); assert.equal(done.newDay, true);
  assert.equal(done.dayData, false, 'every zmanim site is down here, and it says so');
  await school.nap();
  assert.match(await school.app({ what: 'file', name: 'rss-cache/feed1.json' }), /First made-up item/, 'still there after a nap');
  assert.equal((await b.get('/api/rss/feeds')).body[0].itemCount, 1);
  assert.equal((await b.del('/api/rss/feeds/feed1')).status, 200);
  await school.nap(); await b.get('/api/me');
  assert.ok(!(await school.probe('rows')).some((r) => r.name === 'rss-cache/feed1.json'), 'a deleted feed does not come back');
});

test('an AI app: sign in with a key, preview, sleep, then yes', async () => {
  await school.app({ what: 'read', name: 'settings.json' }).then((s) => school.app({ what: 'write', name: 'settings.json', value: { ...s, aiAccess: { enabled: true } } }));
  const b = school.browser(); await b.login();
  const made = await b.post('/api/ai/connections', { label: 'Made-up helper', mode: 'change' });
  assert.equal(made.status, 201, made.text);
  const stranger = school.browser();
  const call = async (name, args = {}) => {
    const r = await stranger.post('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, { headers: { authorization: `Bearer ${made.body.key}`, accept: 'application/json, text/event-stream', origin: null } });
    assert.equal(r.status, 200, r.text);
    const msg = r.body ?? JSON.parse(/^data: (.*)$/m.exec(r.text)[1]);
    const { text } = msg.result.content[0]; let said; try { said = JSON.parse(text); } catch { said = { text }; } // a refusal is a plain sentence
    return { isError: !!msg.result.isError, ...said };
  };
  assert.equal((await call('get_capabilities')).isError, false);
  const args = { post: { display: 'slide', content: { headlineEn: 'Said by a made-up helper' } } };
  let p = await call('preview_change', { tool: 'post_message', args });
  if (!p.previewId) assert.fail(JSON.stringify(p).slice(0, 600));
  await school.nap();
  assert.equal((await call('post_message', { ...args, post: { ...args.post, content: { headlineEn: 'Something else' } }, previewId: p.previewId })).isError, true, 'other words need another preview');
  const done = await call('post_message', { ...args, previewId: p.previewId });
  assert.equal(done.isError, false, JSON.stringify(done).slice(0, 400));
  assert.match((await b.get('/api/announcements')).text, /Said by a made-up helper/);
  const status = await b.get('/api/ai/status');
  assert.ok(status.body.checks.filter((c) => /discovery|mcp/.test(c.id)).every((c) => c.status === 'ok'), JSON.stringify(status.body.checks));
  const direct = await stranger.get('/api/settings', { headers: { authorization: `Bearer ${made.body.key}` } });
  assert.equal(direct.status, 401, 'the key alone opens nothing but /mcp');
});

test('claude.ai signs in: the code still works after a nap, once, and is not on the disk any more', async () => {
  const s = await cloud.addSchool({ host: 'signin.test', docs: { 'settings.json': { location: { timezone: 'America/New_York' }, aiAccess: { enabled: true } } } });
  const b = s.browser(); await b.login(); const app = s.browser(); const CB = 'https://claude.ai/api/mcp/auth_callback';
  const reg = await app.post('/oauth/register', { client_name: 'Claude', redirect_uris: [CB], token_endpoint_auth_method: 'none' }, { headers: { origin: null } });
  assert.equal(reg.status, 201, reg.text);
  const verifier = randomBytes(48).toString('base64url');
  const fields = { client_id: reg.body.client_id, redirect_uri: CB, state: 's', code_challenge: createHash('sha256').update(verifier).digest('base64url') };
  const allow = async () => {
    const page = await b.get(`/oauth/authorize?${new URLSearchParams({ ...fields, response_type: 'code', code_challenge_method: 'S256' })}`);
    const csrf = /FIELDS\.csrf = "([0-9a-f]+)"/.exec(page.text)[1];
    const r = await b.post('/oauth/authorize', { ...fields, resource: '', csrf, decision: 'read' });
    return new URL(r.body.redirect).searchParams.get('code');
  };
  const exchange = (code) => app.post('/oauth/token', new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: CB, client_id: fields.client_id, code_verifier: verifier }).toString(), { headers: { 'content-type': 'application/x-www-form-urlencoded', origin: null } });
  const code = await allow(); await s.nap();
  assert.ok(!(await s.app({ what: 'file', name: 'oauth-codes.json' })).includes(code), 'only its hash is kept');
  const [one, two] = await Promise.all([exchange(code), exchange(code)]);
  assert.deepEqual([one.status, two.status].sort(), [200, 400], one.text + two.text);
  await s.nap(); assert.equal((await exchange(code)).status, 400, 'used is used, also after a nap');
  assert.deepEqual((await s.app({ what: 'read', name: 'oauth-codes.json' })).codes, {});
});

test('preview proofs are per school', async () => {
  const other = await cloud.addSchool({ host: 'two.test' });
  const call = { connectionId: 'c1', tool: 'post_message', args: { a: 1 } };
  const id = await school.app({ what: 'preview', call });
  await school.nap();
  assert.deepEqual(await school.app({ what: 'previewCheck', id, call }), { ok: true });
  assert.equal((await other.app({ what: 'previewCheck', id, call })).ok, false);
});

test('an album brought over from a Pi: changing it asks nobody anything by itself (the alarm does), removing it stays removed', async () => {
  const s = await cloud.addSchool({ host: 'album.test', docs: { 'google-albums.json': [{ id: 'g1', url: 'https://photos.google.com/share/madeup1', title: 'Made up', enabled: true }] } });
  const b = s.browser(); await b.login(); asked.length = 0;
  const r = await b.put('/api/google-album/g1', { maxPhotos: 5 });
  assert.equal(r.status, 200, r.text); assert.equal((await b.get('/api/google-album/g1/status')).body.status, 'syncing');
  assert.deepEqual(asked, []); assert.equal((await s.probe('timers')).open, 0);
  assert.equal((await b.del('/api/google-album/g1')).status, 200);
});

test('a site that never answers is given up on, also when the caller set no limit', async () => {
  const { default: get } = await import('../app/swaps/nodeFetch.mjs');
  const real = { fetch: globalThis.fetch, setTimeout: globalThis.setTimeout }; const limits = [];
  globalThis.fetch = (_u, o) => new Promise((_r, no) => o.signal.addEventListener('abort', () => no(new Error('gave up'))));
  globalThis.setTimeout = (fn, ms) => { limits.push(ms); return real.setTimeout(fn, 1); };
  try { await assert.rejects(get('https://feeds.test/never'), /gave up/); } finally { Object.assign(globalThis, real); }
  assert.deepEqual(limits, [20_000]);
});
