/**
 * Moving this school from its own computer (Raspberry Pi, Windows PC) to the cloud: the sending side.
 *
 * It asks the cloud what it already has, sends what is new or changed (documents, then pictures one by one, in parts of a few MB), and
 * lets the cloud count again. The Pi stays the school until "Finish": then it sends the last changes with editing held, the cloud
 * becomes the school, and this computer refuses edits (its screen goes on). The receiver: cloud/native/src/move.mjs and moving.mjs.
 * What goes and what stays: src/shared/moveSchool.js. The code is only ever in memory, never in a file or a log.
 * data/move.json (box scope) keeps one thing: this school has moved to <address>, or "finishing": the cloud was asked to take over and
 * its answer did not come. Then nobody knows which of the two is the school, so nothing can be changed here until the cloud says it
 * (Finish or Copy pressed again), or an admin takes this computer back (Undo).
 */
import crypto from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import { readJSON, writeJSON } from './storage.js';
import { dataPath } from './dataDir.js';
import { safeFetch } from './safeFetch.js';
import { cloudNative } from './cloudNative.js';
import { moveGoingOn } from './cloudSchool.js';
import { extractAlbumId } from '../fetchers/google-photos.js';
import { MOVE_AREAS, MOVE_DOCS, MAX_DOC, MAX_FILE, PART, STAYS, countEntries, docLabel, docProblem, fileNameOk, isAlbumList, isPackDoc, parseMoveLink, placeOf, signedOut } from '../shared/moveSchool.js';

const FILE = 'move.json';
const TRIES = [2000, 5000, 15_000, 30_000]; // waits after a lost connection
const BUSY_TRIES = 8; // each "too many requests" says how long to wait
const SETTLE_MS = 1500; // an edit that began before editing was held is on disk by then

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
/** Words for the person who pressed the button; everything else is only logged. */
const say = (message, more) => Object.assign(new Error(message), { forPeople: true, ...more });
const lostWhile = (doing) => (doing === 'finish'
  ? 'The connection to the cloud was lost. Nothing was switched: press Finish again, and only what is missing is sent.'
  : 'The connection to the cloud was lost. Nothing is broken: press Copy again, and only what is missing is sent.');
const unsure = (host) => `${host} did not answer, so it is not known yet if it is the school now. Until that is clear, nothing can be changed here. Press Finish again.`;

/** https only, a public address, and never on to another address: the code would go along. */
const overHttps = async (url, { headers, body }) => {
  const r = await safeFetch(url, { method: 'POST', headers: { ...headers, 'user-agent': 'Mozilla/5.0 (compatible; TachTach-Mover/1)' /* Cloudflare can refuse a caller without one */, 'content-length': String(body.length) }, body, httpsOnly: true, maxRedirects: 0, timeoutMs: 5 * 60_000, maxBytes: 5_000_000 });
  return { status: r.status, retryAfter: Number(r.headers['retry-after']) || 0, body: r.body };
};

export function createMover({ send = overHttps, wait = (ms) => new Promise((r) => { setTimeout(r, ms); }), readState = () => readJSON(FILE), writeState = (d) => writeJSON(FILE, d) } = {}) {
  const self = { send, wait, albumsFromLink: false }; // the tests put their own way of sending here. albumsFromLink: thousands of album photos are not copied, the cloud syncs the albums anew
  let kept; // what move.json says: { state: 'moved' | 'finishing', host, at }, or null; undefined = not looked yet
  let held = false; // editing is held for the last copy
  let target = null; // { host, code }, in memory only
  let job = null; // { doing: 'copy' | 'finish', step, done, total } while it works
  let last = null; // the result of the last copy, or its error
  const known = new Map(); // file -> "size:mtime:sha", so pressing again does not read every picture again

  async function stateNow() { if (kept === undefined) { const d = await readState().catch(() => null); kept = ['moved', 'finishing'].includes(d?.state) && typeof d.host === 'string' ? { state: d.state, host: d.host, at: d.at ?? null } : null; } return kept; }
  const movedTo = async () => { const k = await stateNow(); return k?.state === 'moved' ? { host: k.host, at: k.at } : null; };
  const finishing = async () => { const k = await stateNow(); return k?.state === 'finishing' ? k : null; };
  const keep = async (state, by = '') => { const next = state && { state, host: target.host, at: new Date().toISOString() }; await writeState({ version: 1, ...(next ?? { state: null }), ...(by ? { by } : {}) }); kept = next; };

  /** One request to the cloud: its answer, or an error in plain words. */
  async function ask(step, body = '{}', headers = {}) {
    let lost = 0; let busy = 0;
    for (;;) {
      let r;
      try {
        r = await self.send(`https://${target.host}/move/${step}`, { headers: { authorization: `Bearer ${target.code}`, 'content-type': 'application/octet-stream', ...headers }, body: Buffer.isBuffer(body) ? body : Buffer.from(body) });
      } catch (e) {
        if (e.clientSafe && /private|not allowed|https/i.test(e.message)) throw say('That address can not be used. The move link has to be the https address of the cloud school.');
        if (lost >= TRIES.length) throw say(await finishing() ? unsure(target.host) : lostWhile(job?.doing));
        await self.wait(TRIES[lost++]); continue;
      }
      let json = null; try { json = JSON.parse(r.body.toString('utf8')); } catch { /* not from our cloud */ }
      if (r.status === 200 && json) return json;
      if (r.status === 410 && json?.finished) throw say(`This move was already finished: the school is live at ${target.host}.`, { finished: true });
      if (r.status === 404) throw say(await finishing() ? `The cloud does not take this code any more. Ask the developer if the school is live at ${target.host}. If it is not, press Undo.` : 'The cloud does not take this code. It was made for another school, or it is too old. Ask the developer for a new link.');
      if ((r.status === 429 || r.status === 503) && busy < BUSY_TRIES) { busy++; await self.wait(Math.min(60, Math.max(2, r.retryAfter || 5)) * 1000); continue; }
      if (r.status >= 500 && lost < TRIES.length) { await self.wait(TRIES[lost++]); continue; }
      const stillMoving = typeof json?.error === 'string' && [400, 409, 413].includes(r.status); // it took the code and said no
      if (!stillMoving && await finishing()) throw say(unsure(target.host));
      throw say(typeof json?.error === 'string' ? json.error.slice(0, 300) : `The cloud did not answer as expected (${r.status}).`, { refused: r.status === 400 || r.status === 413, stillMoving });
    }
  }

  /** Every name in data/, sorted into what goes and what stays. */
  async function look() {
    const left = []; const areas = [];
    for (const e of await readdir(dataPath(), { withFileTypes: true })) {
      const place = placeOf(e.name, e.isDirectory());
      if (place === 'area') areas.push(e.name);
      else if (place === 'unknown') left.push({ what: e.name, why: 'Not known to the move tool, so it was not sent. Tell the developer.', unknown: true });
      else if (place === 'stay') { const why = STAYS[e.isDirectory() ? `${e.name}/` : e.name]; if (why) left.push({ what: e.name, why }); }
    }
    const albums = (await readJSON('google-albums.json').catch(() => null)) ?? [];
    const used = new Set((Array.isArray(albums) ? albums : []).filter((a) => typeof a?.url === 'string').map((a) => extractAlbumId(a.url)));
    const files = []; let old = 0;
    for (const area of areas) {
      for (const e of await readdir(dataPath(area), { withFileTypes: true })) {
        if (area === 'google-photos') {
          if (!e.isDirectory() || self.albumsFromLink) continue; // the lists of photos go as documents
          const photos = (await readdir(dataPath(area, e.name))).map((f) => `${e.name}/${f}`);
          if (used.has(e.name)) files.push(...photos.map((name) => ({ area, name }))); else old += photos.length;
        } else if (e.isFile()) files.push({ area, name: e.name });
      }
    }
    if (self.albumsFromLink && used.size) left.push({ what: 'Photos of Google albums', why: 'The cloud takes them from the album links by itself after the move' });
    if (old) left.push({ what: `${old} photos`, why: 'Of albums that are not in the list any more' });
    const junk = files.filter((f) => /(^|\/)\.|\.tmp$/.test(f.name));
    const pack = (await readdir(dataPath('pack')).catch(() => [])).map((n) => `pack/${n}`).filter(isPackDoc).sort();
    if (!pack.includes('pack/perpetual.json')) left.push({ what: 'Hayom Yom', why: 'The cloud can not fetch it itself. Press "Build" under Offline data on this page, wait until it is done, then press Copy again.' });
    return { docs: [...Object.keys(MOVE_DOCS), ...pack, ...(self.albumsFromLink ? [] : [...used].map((id) => `google-photos/${id}.json`))], files: files.filter((f) => !junk.includes(f)), left };
  }

  /** { doc, text }: the text only when it must arrive exactly as it is. */
  async function readDoc(name) {
    if (!isAlbumList(name) && !isPackDoc(name)) return { doc: await readJSON(name) };
    try { const text = await readFile(dataPath(...name.split('/')), 'utf8'); return { doc: JSON.parse(text), ...(isPackDoc(name) ? { text } : {}) }; } catch (e) { if (e.code === 'ENOENT') return { doc: null }; throw e; }
  }

  async function copyAll(doing) {
    job = { doing, step: 'Asking the cloud what it already has', done: 0, total: 0 };
    const there = await ask('hello');
    if (await finishing()) await keep(null); // it still waits for the move: the Finish of before did not get through
    const { docs, files, left } = await look();
    Object.assign(job, { step: 'Copying lists and settings', total: docs.length + files.length });
    const sent = { docs: {}, files: {} }; const here = {};

    for (const name of docs) {
      let doc; let text; try { ({ doc, text } = await readDoc(name)); } catch { throw say(`"${docLabel(name)}" can not be read on this computer. Tell the developer.`); }
      job.done++;
      if (doc === null) continue;
      if (name === 'users.json') doc = signedOut(doc); // nobody stays signed in at another address
      const wrong = docProblem(name, doc); const body = Buffer.from(text ?? JSON.stringify(doc)); const hash = sha(body);
      if (wrong || body.length > MAX_DOC) throw say(`"${docLabel(name)}" can not go: ${wrong ?? `it is too big (${(body.length / 1e6).toFixed(1)} MB, the most is ${MAX_DOC / 1e6} MB). Delete old entries first.`}`);
      if (there.docs?.[name] !== hash) await ask('doc', body, { 'x-move-name': encodeURIComponent(name), 'x-move-sha': hash });
      sent.docs[name] = hash; here[name] = countEntries(name, doc);
    }

    job.step = 'Copying pictures';
    const none = Object.fromEntries(Object.keys(MOVE_AREAS).map((a) => [a, { files: 0, bytes: 0 }]));
    const total = structuredClone(none);
    const no = (f, why) => left.push({ what: `${f.area}/${f.name}`, why, file: true });
    for (const f of files) {
      job.done++;
      const at = `${f.area}/${f.name}`; const file = dataPath(f.area, ...f.name.split('/'));
      let bytes; let hash; let st;
      try {
        st = await stat(file); const tag = `${st.size}:${st.mtimeMs}`;
        const k = known.get(at);
        if (k?.startsWith(`${tag}:`)) hash = k.slice(tag.length + 1);
        else if (st.size <= MAX_FILE) { bytes = await readFile(file); hash = sha(bytes); known.set(at, `${tag}:${hash}`); }
      } catch (e) { if (e.code === 'ENOENT') continue; no(f, 'It can not be read on this computer'); continue; } // an album was updated meanwhile
      total[f.area].files++; total[f.area].bytes += st.size;
      if (!there.files) continue;
      if (st.size > MAX_FILE) { no(f, 'Too big'); continue; }
      if (!fileNameOk(f.area, f.name)) { no(f, 'Not a picture, video or font'); continue; }
      if (there.files[at] !== hash) {
        try { await sendFile(f, bytes ?? await readFile(file), hash); } catch (e) { if (e.code === 'ENOENT') continue; if (!e.refused) throw e; no(f, e.message); continue; }
      }
      sent.files[at] = hash;
    }
    const count = Object.values(total).reduce((n, a) => n + a.files, 0);
    if (!there.files && count) left.push({ what: `${count} pictures and fonts`, why: 'The cloud has no place for files yet. Copy again when the developer says it has.', file: true });

    job.step = 'Counting on both sides';
    const said = await ask('apply', JSON.stringify(sent));
    if (said.again) throw say(lostWhile(doing)); // something was lost on the way: the next press sends it
    const rows = Object.keys(sent.docs).map((name) => ({ name, label: docLabel(name), here: here[name], there: Number(said.docs?.[name] ?? 0), same: said.docs?.[name] === here[name] }));
    const areas = Object.keys(MOVE_AREAS).map((area) => { const yours = said.areas?.[area] ?? { files: 0, bytes: 0 }; const mine = total[area]; return { area, label: MOVE_AREAS[area], here: mine.files, there: Number(yours.files) || 0, hereBytes: mine.bytes, thereBytes: Number(yours.bytes) || 0, same: mine.files === yours.files && mine.bytes === yours.bytes }; });
    const result = { at: new Date().toISOString(), docs: rows, areas, left, ok: rows.every((r) => r.same), complete: rows.every((r) => r.same) && areas.every((a) => a.same) && !left.some((l) => l.file || l.unknown) };
    return { result, sent };
  }

  async function sendFile({ area, name }, bytes, hash) {
    const of = Math.max(1, Math.ceil(bytes.length / PART));
    for (let n = 1; n <= of; n++) {
      const part = bytes.subarray((n - 1) * PART, n * PART);
      await ask('file', part, { 'x-move-name': encodeURIComponent(`${area}/${name}`), 'x-move-sha': hash, 'x-move-size': String(bytes.length), 'x-move-part': `${n}/${of}`, 'x-move-part-sha': of === 1 ? hash : sha(part) });
    }
  }

  function aim(link) {
    if (job) throw say('A copy is going on already.');
    let to = target;
    if (link !== undefined && link !== '') { to = parseMoveLink(link); if (to.error) throw say(to.error); }
    if (!to) throw say('Paste the move link first.');
    // move.json was read by now: the route asks movedTo() first
    if (kept?.state === 'finishing' && to.host !== kept.host) throw say(`The move to ${kept.host} is not finished yet. Paste the link of ${kept.host}, or press Undo first.`); // another cloud school can not say how that one ended
    target = to;
  }
  /** The cloud is the school now. */
  const done = async (by) => { await keep('moved', String(by ?? '').slice(0, 60)); target = null; };
  /** Runs on after the answer; the page asks status(). */
  function start(doing, by, work) {
    job = { doing, step: 'Starting', done: 0, total: 0 }; last = last?.result ? { result: last.result } : null;
    const run = work().catch((e) => { if (!e.finished) throw e; return done(by); }).catch((e) => { if (!e.forPeople) console.error('[move]', e.message); last = { ...(last ?? {}), error: e.forPeople ? e.message : 'Something went wrong on this computer. Try again; if it stays, tell the developer.' }; }).finally(() => { job = null; held = false; });
    return run;
  }

  return Object.assign(self, {
    movedTo,
    async status() {
      const to = await stateNow();
      return { available: !cloudNative(), state: to?.state === 'moved' ? 'moved' : job ? 'working' : to ? 'finishing' : last?.result ? 'copied' : 'new', host: to?.host ?? target?.host ?? null, movedAt: to?.at ?? null, needsLink: !target, job, result: last?.result ?? null, error: last?.error ?? null };
    },
    /** @returns the work itself, for the tests; the route does not wait for it */
    copy(link, by) { aim(link); return start('copy', by, async () => { const { result } = await copyAll('copy'); last = { result }; }); },
    /** Everything once more, the last bit with editing held, and then the cloud is the school. */
    finish(link, by = '') {
      aim(link);
      return start('finish', by, async () => {
        await copyAll('finish');
        held = true; await self.wait(SETTLE_MS);
        const { result, sent } = await copyAll('finish');
        last = { result };
        if (!result.ok) throw say('The two sides do not have the same number of entries. Nothing was switched. Press Copy again.');
        job.step = 'Switching over';
        await keep('finishing'); // before it is asked: from now on the cloud can be the school without us knowing
        let r;
        try { r = await ask('finish', JSON.stringify(sent)); } catch (e) { if (e.stillMoving) await keep(null); throw e; }
        if (r.live !== true) { await keep(null); throw say(lostWhile('finish')); }
        await done(by);
      });
    },
    finishing,
    async undo() { if (job) throw say('A copy is going on. Wait until it ends.'); await keep(null); last = null; },
    /** What every signed-in person may know. */
    async note() { if (moveGoingOn()) return { state: 'moving' }; const to = cloudNative() ? null : await stateNow(); return to ? { state: to.state, host: to.host } : { state: null }; },
    /** After the role check: a change on the copy that is not the school would be lost. */
    async gate(req, res, next) {
      if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
      const at = req.originalUrl.split('?')[0].toLowerCase();
      if (moveGoingOn()) { // the cloud copy during a move. Connecting a TV is fine: nothing that arrives touches the list of TVs
        return /^\/api\/screens(\/|$)/.test(at) ? next() : res.status(409).json({ error: 'Read only: a move is going on. Change it on the old address until the move is finished.', code: 'moving' });
      }
      if (cloudNative()) return next();
      if (/^\/api\/(system|screen)(\/|$)/.test(at)) return next(); // this computer and its own screen
      if (held) return res.status(409).json({ error: 'The move to the cloud is being finished. Please try again in a minute.', code: 'moving' });
      const to = await stateNow();
      if (to?.state === 'finishing') return res.status(409).json({ error: `The move to ${to.host} is not finished yet, so nothing can be changed here now. An admin can press Finish again on the Health page.`, code: 'moving' });
      return to ? res.status(409).json({ error: `This school has moved to ${to.host}. Change it there.`, code: 'moved' }) : next();
    },
  });
}

export const mover = createMover();
export default mover;
