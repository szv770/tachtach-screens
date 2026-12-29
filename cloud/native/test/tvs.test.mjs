/** The TVs of a school as the admin sees them: on, really painting (also after a nap), gone, and the page of one or of all loaded again. */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { madeUpSchool, startCloud, tick } from './lib.mjs';

const MIN = 60_000; const HALL = 'aaaaaaaaaaaaaaaa'; const ROOM = 'bbbbbbbbbbbbbbbb';
const chrome = ['/opt/pw-browsers/chromium', '/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/lib/chromium/chromium'].find((p) => fs.existsSync(p));
let cloud; let hosts = 0;
before(async () => { cloud = await startCloud({ https: true }); });
after(async () => { await cloud.stop(); cloud.remove(); });

/** Two TVs that were connected long ago. The test build believes the made-up pairing header (app-entry.mjs). */
async function school(docs = {}, joined = Date.now() - 864e5) {
  const token = randomBytes(32).toString('hex'); const host = `tvs${++hosts}.test`; const joinedAt = new Date(joined).toISOString();
  const hashes = { [HALL]: randomBytes(32).toString('hex'), [ROOM]: randomBytes(32).toString('hex') }; const row = (id, name) => ({ id, name, hash: hashes[id], joinedAt, by: 'Made-Up Admin' });
  const s = await cloud.addSchool({ host, docs: { ...(await madeUpSchool({ adminToken: token })), 'screens.json': { screens: [row(HALL, 'Hallway'), row(ROOM, 'Dining room')] }, ...docs } });
  const admin = s.browser({ jar: new Map([['__Host-tachtach_session', token]]) }); await admin.get('/api/state');
  const tv = (id) => `${id}:${hashes[id].slice(0, 16)}`;
  return { ...s, admin, token, tv, lineOf: (id) => s.line(s.browser(), { tv: tv(id) }), note: (id, frameAgeMs = 12) => s.browser().post('/api/screen/alive', { frameAgeMs, clientNow: Date.now(), visible: true }, { headers: { 'x-made-up-tv': tv(id) } }), status: async () => (await admin.get('/api/screen/status')).body };
}
const of = (st, id) => st.screens.find((x) => x.id === id);

test('is it painting: each TV says so for itself, a nap keeps it, and one that stands still is seen although the other is fine', async () => {
  const s = await school(); const hall = await s.lineOf(HALL); const room = await s.lineOf(ROOM);
  let st = await s.status(); assert.deepEqual(st.screens.map((x) => [x.name, x.online, x.picture]), [['Hallway', true, 'unknown'], ['Dining room', true, 'unknown']]); assert.equal(st.alive.status, 'unknown');
  const rows = await s.probe('rows');
  assert.equal((await s.note(HALL)).status, 200); assert.equal((await s.note(ROOM, 90_000)).status, 200);
  assert.deepEqual(await s.probe('rows'), rows, 'nothing is written to the database for it');
  await s.nap();
  st = await s.status(); assert.equal(of(st, HALL).picture, 'ok'); assert.equal(of(st, ROOM).picture, 'frozen'); assert.equal(st.alive.status, 'frozen'); assert.ok(Date.now() - of(st, HALL).pictureAt < 10_000);
  assert.deepEqual(st.gone, []); assert.ok(!/hash|Made-Up Admin/.test(JSON.stringify(st)));
  const h = (await s.admin.get('/api/health')).body; const row = (id) => h.checks.find((c) => c.id === id);
  assert.equal(row(`tv-${ROOM}`).fix.action, 'reload-tv'); assert.equal(row(`tv-${HALL}`).status, 'ok'); assert.match(row('storage').summary, /one list can have 8 MB/); assert.ok(row('timed-work'));
  assert.ok(!h.checks.some((c) => c.group === 'This computer'));
  hall.ws.close(); room.ws.close();
});

test('the page of one TV is loaded again, or of all; the other pages hear nothing of it', async () => {
  const s = await school(); const hall = await s.lineOf(HALL); const room = await s.lineOf(ROOM); const page = await s.line(s.admin); await tick(300); for (const l of [hall, room, page]) l.clear();
  const ask = (body, who = s.admin) => who.post('/api/screen/restart', body);
  assert.equal((await ask({ level: 'page', id: ROOM })).status, 200); await room.wait('kiosk-reload'); await tick(300);
  assert.ok(!hall.types().includes('kiosk-reload') && !page.types().includes('kiosk-reload'));
  assert.equal((await ask({ level: 'page', id: ROOM })).status, 429);
  room.clear(); assert.equal((await ask({ level: 'page' })).status, 200); await hall.wait('kiosk-reload'); await room.wait('kiosk-reload');
  for (const id of ['cccccccccccccccc', { a: 1 }, 5, null]) assert.equal((await ask({ level: 'page', id })).status, 404, JSON.stringify(id));
  const no = await ask({ level: 'screen' }); assert.equal(no.status, 409); assert.match(no.body.error, /unplug the stick/);
  assert.ok([401, 403, 404].includes((await ask({ level: 'page' }, s.browser())).status), 'not a stranger');
  assert.ok([401, 403, 404].includes((await s.browser().post('/api/screen/restart', { level: 'page' }, { headers: { 'x-made-up-tv': s.tv(HALL) } })).status), 'not a TV');
  for (const l of [hall, room, page]) l.ws.close();
});

test('a TV that is gone for a quarter of an hour is reported, but not while the screen is dark on purpose, and not a new one', async () => {
  const s = await school(); const hall = await s.lineOf(HALL);
  assert.deepEqual((await s.status()).gone, [ROOM]); await s.nap(); assert.deepEqual((await s.status()).gone, [ROOM]);
  assert.equal((await s.admin.get('/api/health')).body.checks.find((c) => c.id === `tv-${ROOM}`).status, 'bad');
  assert.ok((await s.admin.post('/api/freeze', { mode: 'blank', duration: 'minutes', minutes: 30 })).status < 300);
  assert.deepEqual((await s.status()).gone, [], 'blank on purpose'); hall.ws.close();
  const fresh = await school({}, Date.now() - 10 * MIN); assert.deepEqual((await fresh.status()).gone, []);
});

test('another school hears and knows nothing of these TVs, and a viewer of the live link neither', async () => {
  const a = await school(); const b = await school({ 'screens.json': { screens: [] } }); const hall = await a.lineOf(HALL); await a.note(HALL);
  assert.deepEqual((await b.status()).screens, []); assert.equal((await b.admin.post('/api/screen/restart', { level: 'page', id: HALL })).status, 404); await tick(300); assert.ok(!hall.types().includes('kiosk-reload'));
  assert.ok([401, 403, 404].includes((await a.browser().get('/api/screen/status')).status)); assert.ok(!/Hallway|Dining/.test((await a.admin.get('/api/state')).text));
  hall.ws.close();
});

test('the admin in a real Chrome: Home says which TV is off, one page is loaded again, and nowhere is there a word about a box', { skip: chrome ? false : 'no Chrome on this machine', timeout: 95_000 }, async () => {
  const s = await school(); const hall = await s.lineOf(HALL); await s.note(HALL); const at = `https://${s.host}:${(await cloud.mf.ready).port}`;
  const browser = await createRequire(import.meta.url)('puppeteer-core').launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', `--host-resolver-rules=MAP ${s.host} 127.0.0.1, MAP * ~NOTFOUND`, '--ignore-certificate-errors', '--no-proxy-server', '--disable-background-networking', '--disable-component-update', '--no-first-run'] });
  try {
    const page = await browser.newPage(); await page.setViewport({ width: 1100, height: 1000 }); const problems = []; page.on('pageerror', (e) => problems.push(e.message));
    await page.setCookie({ name: '__Host-tachtach_session', value: s.token, url: at, path: '/', secure: true, httpOnly: true });
    const go = async (section, ready) => { // everything that can be opened is opened
      await page.goto(`${at}/admin/${section}`, { waitUntil: 'load' }); await page.waitForFunction((r) => new RegExp(r).test(document.body.innerText), { timeout: 15_000 }, ready).catch(() => assert.fail(`${section} never said ${ready}`));
      return page.evaluate(() => { document.querySelectorAll('button[aria-expanded=false]').forEach((b) => b.click()); return new Promise((f) => { setTimeout(() => f(document.body.innerText), 700); }); });
    };
    const home = await go('home', 'Dining room'); assert.match(home, /The TV "Dining room" is off/); assert.match(home, /1 of 2 TVs is on/); assert.match(home, /On · picture checked/);
    hall.clear(); await page.$eval('[data-testid=reload-one]', (b) => b.click()); // something else that was opened lies over it await hall.wait('kiosk-reload');
    const words = /raspberry|\bthe pi\b|disk space|certificate|watchdog|roll back|\bbash\b|\bnpm\b|\blinux\b|restart|\bserver\b|screen box|clean-up|storage (is|left)/i;
    for (const [section, ready] of [['health', '\\d need attention'], ['this-screen', 'shows "My school"'], ['security', 'Trusted devices'], ['screens', 'Load the TV page again'], ['help', 'forgot the password']]) {
      const text = await go(section, ready); if (section === 'health') assert.match(text, /Automatic updates/); assert.deepEqual(text.split('\n').filter((l) => words.test(l)), [], section);
    }
    assert.deepEqual(problems, []);
  } finally { await browser.close(); hall.ws.close(); }
});
