/** Connecting a TV in the real engine: the welcome page, the lobby, the ticket, the TV's pass, and everything that must not work. */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { madeUpSchool, startCloud, tick } from './lib.mjs';

const PER_ADDRESS = 30; // MOST.address in src/lobby.mjs

let cloud; let hosts = 0;
before(async () => { cloud = await startCloud({ limits: { LIMIT_TV: 500, LIMIT_GET_IN: 500 } }); });
after(async () => { await cloud.stop(); cloud.remove(); });

async function school(docs = {}) {
  const token = randomBytes(32).toString('hex'); const host = `tv${++hosts}.test`;
  const s = await cloud.addSchool({ host, docs: { ...(await madeUpSchool({ adminToken: token })), ...docs } });
  const admin = s.browser({ jar: new Map([['__Host-tachtach_session', token]]) }); await admin.get('/api/state');
  return { ...s, admin };
}
/** A new TV: its socket to the lobby. */
async function waiting(host, { ip = `198.51.100.${1 + Math.floor(Math.random() * 250)}`, headers = {}, path = '/tv-line' } = {}) {
  const r = await cloud.mf.dispatchFetch(`https://${host}${path}`, { headers: { upgrade: 'websocket', 'cf-connecting-ip': ip, origin: `https://${host}`, ...headers } });
  const l = { status: r.status, got: [], ws: r.webSocket, closed: null }; if (!l.ws) return l;
  l.ws.accept(); l.ws.addEventListener('message', (e) => l.got.push(e.data === 'pong' ? e.data : JSON.parse(e.data))); l.ws.addEventListener('close', (e) => { l.closed = e.code; try { l.ws.close(); } catch { /* closed */ } });
  l.wait = async (type) => { for (let i = 0; i < 300; i++) { const m = l.got.find((x) => x.type === type); if (m) return m; await tick(10); } throw new Error(`no ${type}: ${JSON.stringify(l.got)}`); };
  Object.assign(l, await l.wait('code')); return l;
}
const connect = (who, tv, o) => who.post('/api/screens/connect', { code: tv.code, words: tv.words, name: 'Hallway', ...o });
/** All the way: a browser that is a TV of this school. */
async function connected(s, o) {
  const tv = await waiting(s.host); const r = await connect(s.admin, tv, o); assert.equal(r.status, 201, r.text);
  const b = s.browser(); const { ticket, host } = await tv.wait('go'); assert.equal(host, s.host);
  assert.equal((await b.post('/tv/join', { ticket })).status, 200); return { id: r.body.id, b, ticket };
}

test('one link for every TV: scan, tap the words, and it shows the screen, also after a nap', async () => {
  const s = await school();
  const page = await s.browser().get('/tv'); assert.equal(page.status, 200); assert.match(page.headers.get('content-security-policy'), /default-src 'none'; script-src 'self'/); assert.equal(page.setCookies.length, 0);
  for (const f of page.text.match(/\/assets\/[^"]+/g)) assert.equal((await s.browser().get(f)).status, 200, f);
  assert.equal((await s.browser().get('/connect')).headers.get('location'), '/admin/screens');
  const tv = await waiting(s.host); assert.match(tv.code, /^[2-9A-Z]{8}$/); assert.equal(tv.words.split(' ').length, 2);
  const look = await s.admin.post('/api/screens/look', { code: tv.code.toLowerCase() }); assert.equal(look.body.words.length, 3); assert.ok(look.body.words.includes(tv.words));
  assert.deepEqual((await s.admin.post('/api/screens/look', { code: tv.code })).body, look.body, 'asking twice gives the same three');
  const r = await connect(s.admin, tv); assert.equal(r.status, 201, r.text);
  const { ticket } = await tv.wait('go'); const b = s.browser();
  const joined = await b.post('/tv/join', { ticket }); assert.equal(joined.status, 200, joined.text); assert.match(joined.setCookies[0], /^__Host-tt_screen=.*Max-Age=34560000.*HttpOnly.*Secure.*SameSite=Lax/i); assert.ok(!joined.text.includes('.'), 'the pass is only in the cookie');
  assert.equal((await b.get('/tv')).headers.get('location'), '/screen');
  await s.nap();
  const screen = await b.get('/screen'); assert.equal(screen.status, 200); assert.match(screen.text, /data-build="[0-9a-f]{16}"/); assert.ok(screen.setCookies.some((c) => c.startsWith('__Host-tt_screen=')), 'renewed');
  assert.equal((await b.get('/api/state')).status, 200); assert.equal((await b.post('/api/screen/alive', { frameAgeMs: 10, clientNow: Date.now(), uptimeMs: 1000, visible: true })).status, 200);
  const line = await s.line(b, { path: '/live-line?tv=1' }); assert.equal(line.status, 101);
  const list = (await s.admin.get('/api/screens')).body; assert.equal(list.screens.length, 1); assert.equal(list.screens[0].online, true); assert.equal(list.screens[0].name, 'Hallway'); assert.ok(!/hash|ticket/.test(JSON.stringify(list)));
  await s.admin.del(`/api/screens/${r.body.id}`); await line.wait('close');
  assert.equal((await b.get('/api/state')).status, 404); const out = await b.get('/screen'); assert.equal(out.headers.get('location'), '/tv'); assert.equal(b.jar.has("__Host-tt_screen"), false);
});

test('a TV is not a person: nothing under /api but what the screen reads', async () => {
  const s = await school(); const { b } = await connected(s);
  for (const p of ['/api/screens', '/api/team', '/api/health', '/api/history', '/api/roster', '/api/screen/status', '/api/me', '/admin']) assert.ok([302, 401, 403, 404].includes((await b.get(p)).status), p);
  for (const [m, p] of [['POST', '/api/announcements'], ['PUT', '/api/settings'], ['POST', '/api/screens/connect'], ['POST', '/api/screens/look'], ['DELETE', '/api/screens/x']]) assert.ok((await b.go(m, p, { body: {} })).status >= 400, p);
});

test('school A and school B: a pass and a ticket open one school only', async () => {
  const a = await school(); const other = await school(); const { b } = await connected(a);
  const thief = other.browser({ jar: new Map(b.jar) }); assert.equal((await thief.get('/api/state')).status, 404); assert.equal((await thief.get('/screen')).headers.get('location'), '/tv');
  const tv = await waiting(a.host); await connect(a.admin, tv, { name: 'Second' }); const { ticket } = await tv.wait('go');
  assert.equal((await other.browser().post('/tv/join', { ticket })).status, 404);
  assert.equal((await a.browser().post('/tv/join', { ticket })).status, 200); assert.equal((await a.browser().post('/tv/join', { ticket })).status, 404, 'once');
  // a TV that waits at another school's address is told where to go
  const far = await waiting(other.host); await connect(a.admin, far, { name: 'Third' }); assert.equal((await far.wait('go')).host, a.host);
});

test('wrong words use the code up; guesses, strangers and editors get nowhere', async () => {
  const s = await school(); const tv = await waiting(s.host);
  for (const who of [s.browser(), await (async () => { const e = s.browser(); await e.login(); return e; })()]) for (const p of ['look', 'connect']) assert.ok([401, 403, 404].includes((await who.post(`/api/screens/${p}`, { code: tv.code, words: tv.words, name: 'x' })).status));
  const wrong = (await s.admin.post('/api/screens/look', { code: tv.code })).body.words.find((w) => w !== tv.words);
  assert.equal((await connect(s.admin, tv, { words: wrong })).status, 409); await tv.wait('again');
  assert.equal((await connect(s.admin, tv)).status, 404); assert.equal((await s.admin.get('/api/screens')).body.screens.length, 0, 'no empty place stays');
  for (const body of [{}, { code: 'AAAAAAAA' }, { code: ['x'] }, { code: tv.code, words: {}, name: 'x' }]) assert.ok([400, 404].includes((await s.admin.post('/api/screens/connect', body)).status));
  for (const body of [{}, { ticket: 1 }, { ticket: 'x' }, { ticket: `${'0'.repeat(16)}.${'A'.repeat(43)}` }]) assert.equal((await s.browser().post('/tv/join', body)).status, 404);
  assert.ok((await s.browser().post('/tv/join', { ticket: 'x' }, { headers: { origin: 'https://evil.test' } })).status >= 400);
});

test('two people take the same code at the same moment: one TV, one school', async () => {
  const a = await school(); const b = await school(); const tv = await waiting(a.host);
  const r = await Promise.all([connect(a.admin, tv), connect(b.admin, tv)]); assert.deepEqual(r.map((x) => x.status).sort(), [201, 404]);
  const lists = await Promise.all([a, b].map(async (s) => (await s.admin.get('/api/screens')).body.screens.length)); assert.deepEqual(lists.sort(), [0, 1]);
});

test('the lobby: gone TV, gone code; it answers a ping; one address can not fill it; only a page of ours may open it', async () => {
  const s = await school(); const tv = await waiting(s.host); tv.ws.send('ping'); await tick(50); assert.ok(tv.got.includes('pong'));
  tv.ws.close(1000); await tick(200); assert.equal((await s.admin.post('/api/screens/look', { code: tv.code })).status, 404);
  const loud = await waiting(s.host); loud.ws.send('hello'); await tick(200); assert.equal((await s.admin.post('/api/screens/look', { code: loud.code })).status, 404, 'a TV has nothing to say');
  const ip = '192.0.2.7'; const all = []; for (let i = 0; i < PER_ADDRESS; i++) all.push(await waiting(s.host, { ip }));
  assert.ok((await waiting(s.host, { ip })).code, 'the newest gets in'); await all[0].wait('again'); assert.equal((await s.admin.post('/api/screens/look', { code: all[0].code })).status, 404, 'the oldest made room'); assert.equal((await s.admin.post('/api/screens/look', { code: all[1].code })).status, 200); assert.ok((await waiting(s.host)).code, 'another address still can'); for (const l of all) l.ws.close(1000);
  assert.ok((await waiting(s.host, { headers: { origin: 'https://evil.test' } })).status >= 400); assert.equal((await waiting('nobody.test')).status, 404);
});

test('another TV in the same place: the old one goes, the place and its name stay; several TVs, one reports', async () => {
  const s = await school(); const one = await connected(s); const two = await connected(s, { name: undefined, id: one.id }); assert.equal(two.id, one.id);
  assert.equal((await one.b.get('/api/state')).status, 404); assert.equal((await two.b.get('/api/state')).status, 200);
  const list = (await s.admin.get('/api/screens')).body.screens; assert.equal(list.length, 1); assert.equal(list[0].name, 'Hallway');
  assert.equal((await s.admin.patch(`/api/screens/${one.id}`, { name: 'Lobby' })).status, 200); assert.equal((await s.admin.get('/api/screens')).body.screens[0].name, 'Lobby');
});

test('nobody stands by a TV: its two pages never end on an error, and "disconnected" counts also with an old live cookie', async () => {
  const live = 'made-up-lake-7731'; const s = await school({ 'live.json': { enabled: true, word: live, secret: randomBytes(32).toString('hex'), touchScreen: true, touchLive: true } });
  const lost = await s.browser().get('/screen'); assert.equal(lost.status, 302); assert.equal(lost.headers.get('location'), '/tv');
  const { b, id } = await connected(s); assert.equal((await b.get('/stream?tv=1')).status, 204);
  await s.admin.go('DELETE', `/api/screens/${id}`); const visitor = s.browser(); await visitor.get(`/live/${live}`); const seen = visitor.jar.get('__Host-tt_live'); assert.ok(seen);
  assert.equal((await visitor.get('/stream')).status, 204, 'a real one'); b.jar.set('__Host-tt_live', seen);
  assert.equal((await b.get('/stream?tv=1')).status, 404);
});

test('the answer to the ticket got lost: the same TV asks again and gets a pass, nobody else does', async () => {
  const s = await school(); const tv = await waiting(s.host); assert.equal((await connect(s.admin, tv)).status, 201); const { ticket } = await tv.wait('go'); const proof = randomBytes(24).toString('base64url');
  assert.equal((await s.browser().post('/tv/join', { ticket, proof })).status, 200); // this answer never came
  const b = s.browser(); assert.equal((await b.post('/tv/join', { ticket, proof })).status, 200); assert.equal((await b.get('/screen')).status, 200);
  for (const body of [{ ticket }, { ticket, proof: 'x' }, { ticket, proof: randomBytes(24).toString('base64url') }]) assert.equal((await s.browser().post('/tv/join', body)).status, 404);
});
