/** One alarm per school, in the real engine with a made-up internet: it rings by itself, does the work once, survives naps and crashes, and lets the school sleep. */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { startCloud, madeUpSchool, tick } from './lib.mjs';

const MIN = 60_000;
const zmanim = (day) => `<rss><channel>${[['Dawn (Alot Hashachar)', '5:31 AM'], ['Sunset (Shkiah)', day === 'today' ? sunset : '4:45 PM'], ['Nightfall (Tzeit Hakochavim)', '5:14 PM']].map(([t, c]) => `<item><title>${t} - 1:00</title><category>${c}</category></item>`).join('')}</channel></rss>`;
const feed = (title) => `<?xml version="1.0"?><rss version="2.0"><channel><title>Made-up</title><item><title>${title}</title><link>https://feeds.test/1</link></item></channel></rss>`;
const study = (he) => `<rss><channel>${[['Daily Chumash with Rashi', he ? 'שיעור' : 'Parshat Made-up'], ['Daily Tanya', he ? 'פרק א' : 'Chapter 1']].map(([t, d]) => `<item><title>${t}</title><description>${d}</description></item>`).join('')}</channel></rss>`;
const HEBREW_DATE = 'כ״ה טבת תשפ״ז'; let sunset = '4:44 PM'; const page = new Set(); const slowly = new Map();
const asked = []; const down = new Set(); const never = new Set();
async function outside(request) {
  const url = new URL(request.url); asked.push(url.href);
  if (url.searchParams.has('name') && /dns/.test(url.hostname + url.pathname)) {
    const name = url.searchParams.get('name').replace(/\.$/, ''); const v4 = /^(A|1)$/.test(url.searchParams.get('type'));
    return Response.json({ Status: 0, TC: false, RD: true, RA: true, AD: false, CD: false, Question: [{ name, type: 1 }], Answer: v4 ? [{ name, type: 1, TTL: 60, data: '93.184.216.34' }] : [] }, { headers: { 'content-type': 'application/dns-json' } });
  }
  if (never.has(url.hostname)) { await tick(60_000); return new Response('too late'); }
  if (slowly.has(url.hostname)) await tick(slowly.get(url.hostname));
  if (page.has(url.hostname) || (page.has('tomorrow') && url.searchParams.has('tdate'))) return new Response('<html><body>Please try again later</body></html>');
  if (down.has(url.hostname)) return new Response('down', { status: 503 });
  if (url.pathname === '/tools/rss/zmanim.xml') return new Response(zmanim(url.searchParams.has('tdate') ? 'tomorrow' : 'today'));
  if (url.pathname === '/tools/rss/dailystudy_rss.xml') return new Response(study(url.hostname === 'he.chabad.org'));
  if (url.hostname === 'www.hebcal.com' && url.pathname === '/converter') return Response.json({ hebrew: HEBREW_DATE, hy: 5787, hm: 'Tevet', hd: 25, events: [] });
  if (url.hostname === 'api.zippopotam.us') return Response.json({ places: [{ latitude: '40.67', longitude: '-73.94', 'place name': 'Made-up Town' }] });
  if (url.hostname === 'api.open-meteo.com') return Response.json({ current: { time: '2027-01-01T12:00', temperature_2m: url.searchParams.get('temperature_unit') === 'celsius' ? 5 : 41, is_day: 1, weather_code: 1 }, daily: { time: [] }, hourly: { time: [] } });
  if (url.hostname.endsWith('feeds.test')) return new Response(feed(`From ${url.hostname}${url.pathname}`), { headers: { 'content-type': 'application/rss+xml' } });
  return new Response('nothing here', { status: 404 });
}
const settings = (more = {}) => ({ location: { zip: '10101', locationId: '77', timezone: 'America/New_York' }, ...more });
const feeds = (...hosts) => hosts.map((h, i) => ({ id: `f${i}`, name: 'Made up', url: `https://${h}/x.xml`, enabled: true, refreshInterval: 'hourly' }));

let cloud;
before(async () => { cloud = await startCloud({ outside, alarms: true }); });
after(async () => { await cloud.stop(); cloud.remove(); });
/** Waits until the alarm has rung `n` times in this life of the school and is finished. */
async function rung(s, n = 1, ms = 20_000) {
  for (const end = Date.now() + ms; Date.now() < end; await tick(100)) { const a = await s.probe('alarm'); if (a.rang.filter((r) => r.ended).length >= n) return a; }
  assert.fail(`the alarm did not ring: ${JSON.stringify(await s.probe('alarm')).slice(0, 400)}`);
}
const has = (list, part) => list.filter((u) => u.includes(part)).length;
const read = (s, name) => s.app({ what: 'read', name });

test('a new school fills itself: the alarm rings alone, brings everything, sets itself again, and leaves no timer', async () => {
  const s = await cloud.addSchool({ host: 'one.test', docs: { 'settings.json': settings(), 'rss-feeds.json': feeds('one.feeds.test'), 'daily-stories.json': { stories: [{ id: 'l1', kind: 'letter', title: 'Made-up letter', text: 'Made up.' }] } } });
  const a = await rung(s);
  assert.deepEqual(Object.keys(a.marks).sort(), ['backup', 'cleanup', 'dayData', 'feed:f0', 'newDay', 'weather', 'zmanim']);
  for (const [id, m] of Object.entries(a.marks)) assert.ok(m.ok && !m.fails, `${id} worked: ${JSON.stringify(m)}\n${(await s.probe('logs')).join('\n')}`);
  assert.ok(a.at > Date.now() + 30_000 && a.at <= Date.now() + 61 * MIN, 'the next one is set');
  const cache = await read(s, 'cache.json');
  assert.equal(cache.zmanim.today.sunset, '4:44 PM'); assert.equal(cache.zmanim.tomorrow.sunset, '4:45 PM'); assert.equal(cache.weather.current.temp, 41); assert.equal(cache.hebrewDate.hebrew, HEBREW_DATE); assert.equal(cache.limudim.tanya, 'Chapter 1'); assert.match(cache.limudim.tanyaHe, /פרק/);
  assert.equal(has(cloud.outsideCalls, 'api.open-meteo.com'), 1, 'weather came with the day, not twice');
  assert.equal((await s.probe('timers')).open, 0);
  assert.ok(!/feed:|dayData|10101/.test(a.sealed), 'the marks can not be read on the disk');
  await s.nap();
  assert.equal((await read(s, 'cache.json')).zmanim.today.sunset, '4:44 PM', 'kept after a nap');
  const later = await s.probe('alarm');
  assert.equal(later.at, a.at, 'the alarm is still set'); assert.deepEqual(later.marks, a.marks); assert.equal(later.rang.length, 0);
});

test('the place of the school comes along, also when the weather is off or of another town: a TV without internet needs it', async () => {
  const at = async (host, more) => { const s = await cloud.addSchool({ host, docs: { 'settings.json': settings(more) } }); await rung(s); return read(s, 'cache.json'); };
  const [same, other, none] = await Promise.all([at('place1.test', {}), at('place2.test', { weather: { zip: '20202' } }), at('place3.test', { weather: { enabled: false } })]);
  assert.equal(same.geo, undefined, 'the weather has it already'); assert.equal(same.weather.location.zip, '10101'); assert.equal(other.weather.location.zip, '20202');
  for (const c of [other, none]) assert.deepEqual(c.geo, { zip: '10101', lat: 40.67, lon: -73.94 });
});

test('it rings while the school sleeps, and then the school falls asleep again by itself', async () => {
  const s = await cloud.addSchool({ host: 'sleep.test', docs: { 'settings.json': settings() } });
  await rung(s);
  await s.probe('ringNow', 4000); await s.nap(); // asleep before it rings
  await tick(5500);
  const a = await s.probe('alarm'); assert.equal(a.rang.length, 1, 'woken by the alarm alone');
  assert.ok(a.rang[0].ended - a.rang[0].at < 3000, 'nothing was due, so it is short');
  await tick(14_000);
  const b = await s.probe('alarm'); assert.notEqual(b.born, a.born, 'asleep by itself'); assert.equal((await s.probe('born')).awake, false);
  assert.equal(b.at, a.at); assert.ok(b.at > Date.now());
});

test('a dead site: that job is tried again later, longer each time, the others are done', async () => {
  down.add('dead.feeds.test'); down.add('www.chabad.org');
  try {
    const s = await cloud.addSchool({ host: 'dead.test', docs: { 'settings.json': settings(), 'rss-feeds.json': feeds('dead.feeds.test', 'good.feeds.test') } });
    const a = await rung(s);
    assert.ok(a.marks['feed:f1'].ok && a.marks.weather.ok && a.marks.newDay.ok);
    assert.equal(a.marks['feed:f0'].fails, 1); assert.equal(a.marks.zmanim.fails, 1); assert.equal(a.marks.zmanim.ok, undefined);
    const wait = a.at - a.marks.zmanim.tried; assert.ok(wait >= 1 * MIN && wait <= 5 * MIN + 1000, `next try after ${wait / MIN} minutes`);
    const good = has(asked, 'https://good.feeds.test');
    await s.probe('clock', { skew: 5 * MIN + 5000 }); await s.probe('ringNow');
    const b = await rung(s, 2);
    assert.equal(b.marks['feed:f0'].fails, 2); assert.equal(b.marks.zmanim.fails, 2);
    down.clear();
    await s.probe('clock', { skew: 15 * MIN + 10_000 }); await s.probe('ringNow');
    const c = await rung(s, 3);
    assert.ok(c.marks['feed:f0'].ok && !c.marks['feed:f0'].fails && c.marks.dayData.ok && c.marks.zmanim.ok, JSON.stringify(c.marks));
    assert.equal((await read(s, 'cache.json')).zmanim.today.sunset, '4:44 PM');
    assert.ok(has(asked, 'https://good.feeds.test') - good <= 1, 'what worked was not done again (at most once, when a new hour began)');
  } finally { down.clear(); }
});

test('a site that never answers is cut off: one job has a limit, the alarm too, and what is left comes later', async () => {
  never.add('slow.feeds.test');
  try {
    const s = await cloud.addSchool({ host: 'slow.test', docs: { 'settings.json': settings(), 'rss-feeds.json': feeds('slow.feeds.test', 'slow.feeds.test', 'slow.feeds.test', 'fine.feeds.test') } });
    await s.probe('clock', { jobLimits: { job: 1500, alarm: 3500 } });
    const a = await rung(s);
    assert.ok(a.rang[0].ended - a.rang[0].at < 6000, `awake for ${a.rang[0].ended - a.rang[0].at} ms`);
    assert.equal(a.marks['feed:f0'].fails, 1);
    assert.equal(a.marks['feed:f3'], undefined, 'no time left for this one');
    assert.ok(a.at - a.rang[0].ended <= MIN + 1000, 'so it rings again in a minute');
    assert.equal((await s.probe('timers')).open, 0);
    await s.probe('clock', { skew: MIN + 1000 }); await s.probe('ringNow');
    for (let i = 2; i < 4; i++) { const b = await rung(s, i); if (b.marks['feed:f3']?.ok) return; await s.probe('clock', { skew: i * MIN + 1000 }); await s.probe('ringNow'); }
    assert.ok((await rung(s, 4)).marks['feed:f3']?.ok, 'the dead ones waited, the good one had its turn');
  } finally { never.clear(); }
});

test('asked twice at once, or rung twice, the work is done once', async () => {
  const s = await cloud.addSchool({ host: 'twice.test', docs: { 'settings.json': settings(), 'rss-feeds.json': feeds('twice.feeds.test') } });
  await s.probe('twice');
  await rung(s); await s.probe('callAlarm'); await s.probe('callAlarm');
  assert.equal(has(asked, 'https://twice.feeds.test'), 1);
});

test('the process dies in the middle of a job: the alarm set before the work rings, that job waits its turn, the rest is done', async () => {
  const s = await cloud.addSchool({ host: 'crash.test', docs: { 'settings.json': settings(), 'rss-feeds.json': feeds('crash.feeds.test', 'after.feeds.test') } });
  await s.probe('clock', { dieIn: 'feed:f0' }).catch(() => {});
  let a; for (let i = 0; i < 100 && !a?.marks?.['feed:f0']; i++) { await tick(100); a = await s.probe('alarm').catch(() => null); }
  assert.equal(a.marks['feed:f0'].fails, 1, 'counted before it was tried'); assert.equal(a.marks['feed:f1'], undefined);
  assert.ok(a.at > Date.now() && a.at < Date.now() + 10 * MIN, 'the next alarm was already set');
  const n = has(asked, 'after.feeds.test'); await s.probe('ringNow');
  const b = await rung(s);
  assert.ok(b.marks['feed:f1'].ok); assert.equal(has(asked, 'https://after.feeds.test') > n, true); assert.equal(b.marks['feed:f0'].fails, 1);
  assert.equal(has(asked, 'https://crash.feeds.test'), 0); assert.ok(b.at > Date.now());
});

test('saving moves the alarm: a new place, other units, a new feed; anything else does not', async () => {
  const token = randomBytes(32).toString('hex');
  const s = await cloud.addSchool({ host: 'save.test', docs: { ...(await madeUpSchool({ adminToken: token })), 'settings.json': settings() } });
  await rung(s); const b = s.browser({ jar: new Map([['__Host-tachtach_session', token]]) }); await b.get('/api/state');
  const { at } = await s.probe('alarm');
  assert.equal((await b.post('/api/announcements', { kind: 'notice', content: { headlineEn: 'x' } })).status < 300, true);
  assert.equal((await b.patch('/api/settings', { siteName: 'Made-up School' })).status, 200);
  assert.equal((await s.probe('alarm')).at, at, 'not by a message or a name');
  assert.equal((await b.patch('/api/settings', { weather: { units: 'C' } })).status, 200);
  let a = await rung(s, 2);
  assert.equal((await read(s, 'cache.json')).weather.units, 'C');
  asked.length = 0;
  assert.equal((await b.patch('/api/settings', { location: { zip: '20202', locationId: '88' } })).status, 200);
  a = await rung(s, 3);
  assert.equal(has(asked, 'locationid=88'), 2, 'today and tomorrow of the new place'); assert.equal(has(asked, 'locationid=77'), 0);
  assert.equal((await read(s, 'cache.json')).weather.location.zip, '20202');
  assert.ok(a.at > Date.now() + 30_000);
  assert.equal((await b.patch('/api/settings', { location: { timezone: 'Asia/Jerusalem' } })).status, 200);
  await rung(s, 4);
  assert.equal((await s.app({ what: 'time', at: 0 })).zone, 'Asia/Jerusalem', 'another time zone: planned with the new clock');
});

test('half an answer is not a success: old Hebrew date, no study or an error page for tomorrow is tried again, and good times stay', async () => {
  const old = new Date(Date.now() - 864e5).toISOString(); const yesterday = { hebrewDate: { hebrew: 'YESTERDAY', fetchedAt: old }, limudim: { chumash: 'YESTERDAY', tanya: 'YESTERDAY', fetchedAt: old }, zmanim: { today: { sunset: 'GOOD 4:43 PM' }, tomorrow: { sunset: 'GOOD 4:45 PM' }, fetchedAt: old } };
  // A quarter of an hour passes below, and a planned time in it (every three hours) would ask for the zmanim again, rightly. So this school lies where it is ten in the morning now.
  const east = (10 - new Date().getUTCHours() + 36) % 24 - 12; const timezone = `Etc/GMT${east > 0 ? '-' : '+'}${Math.abs(east)}`;
  const make = (host) => cloud.addSchool({ host, docs: { 'settings.json': settings({ location: { zip: '10101', locationId: '77', timezone } }), 'cache.json': yesterday } });
  try {
    page.add('tomorrow'); down.add('www.hebcal.com');
    const s = await make('half.test'); let a = await rung(s);
    assert.equal(a.marks.dayData.fails, 1, 'Hebcal is down'); assert.equal(a.marks.zmanim.fails, 1, 'tomorrow is not the feed');
    let c = await read(s, 'cache.json');
    assert.equal(c.zmanim.today.sunset, '4:44 PM', 'what did come is kept'); assert.equal(c.zmanim.tomorrow.sunset, 'GOOD 4:45 PM', 'an empty list does not replace good times');
    page.clear(); down.clear(); asked.length = 0;
    await s.probe('clock', { skew: 5 * MIN + 5000 }); await s.probe('ringNow'); a = await rung(s, 2);
    c = await read(s, 'cache.json'); assert.equal(c.hebrewDate.hebrew, HEBREW_DATE); assert.equal(c.zmanim.tomorrow.sunset, '4:45 PM'); assert.ok(a.marks.dayData.ok && a.marks.zmanim.ok);

    down.add('he.chabad.org'); page.add('www.chabad.org');
    const t = await make('page.test'); a = await rung(t);
    assert.equal(a.marks.dayData.fails, 1); assert.equal(a.marks.zmanim.fails, 1);
    assert.deepEqual((await read(t, 'cache.json')).zmanim, yesterday.zmanim, 'an error page in place of both');
    page.clear(); // English is back, Hebrew is not
    await t.probe('clock', { skew: 5 * MIN + 5000 }); await t.probe('ringNow'); a = await rung(t, 2);
    assert.equal(a.marks.dayData.fails, 2, 'the Hebrew study is still missing'); assert.ok(a.marks.zmanim.ok);
    down.clear(); asked.length = 0;
    await t.probe('clock', { skew: 15 * MIN + 10_000 }); await t.probe('ringNow'); a = await rung(t, 3);
    assert.ok(a.marks.dayData.ok); assert.equal(has(asked, 'locationid=77'), 0, 'a late study does not ask for the zmanim again');
  } finally { page.clear(); down.clear(); }
});

test('"calculated here" without a page of the pack for today: the study comes from the live feeds, and is asked again until it came; with a page nothing is asked', async () => {
  const local = settings({ dataSource: 'local' }); const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date()); const month = day.slice(0, 7); const manifest = { format: 1, files: {} };
  const words = (days) => ({ 'settings.json': local, 'pack/manifest.json': manifest, [`pack/days-${month}.json`]: { format: 1, month, days } });
  const mine = async (s) => { const c = await read(s, 'cache.json'); return c.limudim; };
  try {
    down.add('www.chabad.org'); down.add('he.chabad.org'); const ended = await cloud.addSchool({ host: 'ended.test', docs: words({ [`${month}-${day.endsWith('-01') ? '02' : '01'}`]: { chumash: { en: 'ANOTHER DAY', he: 'x' } } }) });
    let a = await rung(ended); assert.equal(a.marks.dayData.fails, 1, 'no study at all is not a success');
    const health = async () => { const b = ended.browser(); await b.login(); return Object.fromEntries((await b.get('/api/health')).body.checks.map((c) => [c.id, c])); };
    let h = await health(); assert.notEqual(h['daily-study'].status, 'ok'); assert.match(h['hayom-yom'].summary, /no text of Hayom Yom/i); assert.equal(h['hayom-yom'].fix ?? null, null, 'no button that brings nothing');
    down.clear(); await ended.probe('clock', { skew: 5 * MIN + 5000 }); await ended.probe('ringNow'); a = await rung(ended, 2); assert.ok(a.marks.dayData.ok);
    const study = await mine(ended); assert.equal(study.tanya, 'Chapter 1'); assert.ok((await read(ended, 'cache.json')).zmanim.today.sunrise, 'the times are still calculated');
    h = await health(); assert.equal(h['daily-study'].status, 'ok');

    asked.length = 0; const full = await cloud.addSchool({ host: 'packed.test', docs: words({ [day]: { chumash: { en: 'Parshat Made-up, 1st Portion', he: 'x' }, tanya: { en: 'From the pack', he: 'x' } } }) });
    a = await rung(full); assert.ok(a.marks.dayData.ok); assert.equal((await mine(full)).source, 'pack'); assert.equal(has(asked, 'dailystudy'), 0);
  } finally { down.clear(); }
});

test('a study site that never answers does not hold back the zmanim', async () => {
  never.add('he.chabad.org');
  try {
    const s = await cloud.addSchool({ host: 'endless.test', docs: { 'settings.json': settings() } });
    await s.probe('clock', { jobLimits: { job: 1500, alarm: 6000 } });
    const a = await rung(s); assert.ok(a.marks.zmanim.ok); assert.equal(a.marks.dayData.fails, 1);
  } finally { never.clear(); }
});

const signedIn = async (host, docs) => {
  const token = randomBytes(32).toString('hex');
  const s = await cloud.addSchool({ host, docs: { ...(await madeUpSchool({ adminToken: token })), 'settings.json': settings(), ...docs } });
  const b = s.browser({ jar: new Map([['__Host-tachtach_session', token]]) }); return { s, b };
};

test('another place saved while the alarm is at work: the new one is fetched a second later, not a minute', async () => {
  const { s, b } = await signedIn('during.test'); await rung(s); await b.get('/api/state');
  try {
    slowly.set('www.chabad.org', 1500); asked.length = 0;
    await s.probe('clock', { skew: 25 * 60 * MIN }); await s.probe('ringNow');
    while (!has(asked, 'locationid=77')) await tick(50);
    assert.equal((await b.patch('/api/settings', { location: { zip: '20202', locationId: '88' } })).status, 200);
    slowly.clear(); sunset = '7:07 PM';
    const a = await rung(s, 2); const wait = a.at + 25 * 60 * MIN - a.rang[1].ended; // rang[] is in the skewed clock, getAlarm in the real one
    const c = await rung(s, 3);
    assert.ok(c.rang[2].at - c.rang[1].ended < 5000, `the next alarm came after ${c.rang[2].at - c.rang[1].ended} ms (planned: ${wait})`);
    assert.ok(has(asked, 'locationid=88') >= 2); assert.equal((await read(s, 'cache.json')).zmanim.today.sunset, '7:07 PM');
    assert.ok(c.at > Date.now() + 30_000, 'and then it is quiet again');
  } finally { slowly.clear(); sunset = '4:44 PM'; }
});

test('a new feed is fetched once; deleted while it is being fetched, nothing of it stays', async () => {
  const { s, b } = await signedIn('newfeed.test'); await rung(s); await b.get('/api/state');
  const add = async (host) => { const r = await b.post('/api/rss/feeds', { name: 'Made up', url: `https://${host}/x.xml`, refreshInterval: 'hourly' }); assert.equal(r.status, 201); return r.body.id; };
  await add('once.feeds.test'); await rung(s, 2); await tick(500);
  assert.equal(has(asked, 'https://once.feeds.test'), 1);
  slowly.set('gone.feeds.test', 1500);
  try {
    const id = await add('gone.feeds.test');
    while (!has(asked, 'https://gone.feeds.test')) await tick(50);
    assert.equal((await b.del(`/api/rss/feeds/${id}`)).status, 200);
    await rung(s, 3); await tick(500);
    const rows = (await s.probe('rows')).map((r) => r.name).filter((n) => n.startsWith('rss-cache/'));
    assert.equal(rows.length, 1, `only the other feed: ${rows}`); assert.ok(!rows[0].includes(id));
  } finally { slowly.clear(); }
});

test('two schools: each its own alarm, marks and data', async () => {
  down.add('left.feeds.test');
  try {
    const left = await cloud.addSchool({ host: 'left.test', docs: { 'settings.json': settings(), 'rss-feeds.json': feeds('left.feeds.test') } });
    const right = await cloud.addSchool({ host: 'right.test', timezone: 'Australia/Sydney', docs: { 'settings.json': { ...settings(), location: { zip: '30303', locationId: '99', timezone: 'Australia/Sydney' } }, 'rss-feeds.json': feeds('right.feeds.test') } });
    const [l, r] = await Promise.all([rung(left), rung(right)]);
    assert.equal(l.marks['feed:f0'].fails, 1); assert.ok(r.marks['feed:f0'].ok); assert.ok(l.marks.dayData.ok);
    assert.equal((await read(left, 'cache.json')).weather.location.zip, '10101'); assert.equal((await read(right, 'cache.json')).weather.location.zip, '30303');
    assert.notEqual(l.at, r.at);
  } finally { down.clear(); }
});

test('no school there, or one that can not start: the alarm never throws, and a school always has a next one', async () => {
  const none = await cloud.probe('s-nothinghere', 'callAlarm'); assert.equal(none.at, null, 'not set up: nothing is planned');
  const s = await cloud.addSchool({ host: 'broken.test', docs: { 'settings.json': settings() } });
  await rung(s);
  await s.probe('putBytes', { users: Buffer.from('damaged').toString('base64'), wrapped: (await s.probe('wrapped')).b64 }); await s.nap();
  const waits = []; for (let i = 0; i < 3; i++) waits.push(Math.round(((await s.probe('callAlarm')).at - Date.now()) / MIN));
  assert.deepEqual(waits, [5, 10, 20]);
});

test('a school from before this step has no alarm: the first visit sets one', async () => {
  const s = await cloud.addSchool({ host: 'old.test', docs: { 'settings.json': settings() } });
  await rung(s); await s.probe('dropAlarm'); await s.nap();
  assert.equal((await s.probe('alarm')).at, null);
  await s.browser().get('/login');
  assert.ok((await s.probe('alarm')).at > Date.now());
});
