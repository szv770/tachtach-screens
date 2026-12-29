/**
 * The developer's tool for one school. It talks to the setup door (door.mjs), which has to be online for it and is deleted afterwards.
 *   SETUP_DOOR=https://tachtach-setup.<...>.workers.dev  SETUP_KEY=<the secret>  node cloud/native/setup/school-tool.mjs <what> <school id> ...
 *
 *   new-move  <id> <web address> [hours]   the school waits for a move from its own computer; writes the link for the admin to a file.
 *                                          Again = a new code, the old one is dead. 24 hours unless said otherwise, 168 at most.
 *   backups   <id>                         the copies there are
 *   backup    <id>                         a copy now
 *   restore   <id> <copy> [document ...]   everything (or only these documents) back as in that copy; today's state is kept as a copy first
 *   rewind    <id> <time, like 2027-01-31T14:00:00Z>   the whole database as it was then (30 days at most)
 * The web address of a new school goes in the registry by hand, as for any school: key host:<address>, value { "id": "<id>" }.
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { createHash, randomBytes } from 'node:crypto';
import { SCHOOL_ID } from '../src/ids.mjs';
import { moveLink, parseMoveLink } from '../../../src/shared/moveSchool.js';

const HOUR = 36e5;
/** `ask(action, body)` calls the door. `write(link)` keeps the link somewhere private. `sure(question)` = what the person typed. */
export async function run([what, id, ...rest], { ask, write, sure, now = Date.now() }) {
  if (!SCHOOL_ID.test(id ?? '')) throw new Error('Give the id of the school (s-...).');
  if (what === 'new-move') {
    const [host, hours = '24'] = rest; const code = `mv_${randomBytes(32).toString('base64url')}`;
    const link = moveLink(host, code); const bad = parseMoveLink(link).error; if (bad) throw new Error('Give the web address of the school, without https://.');
    if (!(Number(hours) > 0 && Number(hours) <= 168)) throw new Error('1 to 168 hours.');
    const until = now + Number(hours) * HOUR;
    await ask('openMove', { hash: createHash('sha256').update(code).digest('hex'), until });
    return `The school waits for its move until ${new Date(until).toISOString()}. The link for the admin is in ${await write(link)}`;
  }
  if (what === 'backups') { const { last, all } = await ask('backups'); return [`Last nightly copy: ${last.at ? new Date(last.at).toISOString() : 'none yet'}`, ...all.map((b) => `${b.name}   made ${new Date(b.at).toISOString()}`)].join('\n'); }
  if (what === 'backup') { const b = await ask('backupNow'); return `Made ${b.date}: ${b.docs} documents.`; }
  if (what === 'restore' || what === 'rewind') {
    if (!rest[0]) throw new Error(what === 'restore' ? 'Which copy?' : 'Which moment?');
    const to = Date.parse(rest[0]); if (what === 'rewind' && !Number.isFinite(to)) throw new Error('That is not a time.');
    if (await sure(`This changes the live school. Everything changed since ${rest[0]}${rest.length > 1 ? ` in ${rest.slice(1).join(', ')}` : ''} is replaced, also people who were added or removed, and their passwords. TVs, the live link and AI connections stay as they are today. ${rest.length > 1 ? '' : 'Everybody has to sign in again. '}Type the id of the school to go on: `) !== id) throw new Error('Not confirmed. Nothing was changed.');
    if (what === 'rewind') { const r = await ask('rewind', { to, sure: id }); return `Done. To undo it, restore ${r.before ?? '(no copy: there is no bucket)'}.`; }
    const r = await ask('restore', { name: rest[0], only: rest.length > 1 ? rest.slice(1) : null, sure: id });
    return `Restored ${r.restored.length} documents. What was there before: ${r.before ?? 'nothing'}`;
  }
  throw new Error('new-move, backups, backup, restore or rewind.');
}

if (process.argv[1]?.endsWith('school-tool.mjs')) {
  const { SETUP_DOOR, SETUP_KEY } = process.env;
  const ask = async (action, body = {}) => {
    if (!/^https:\/\//.test(SETUP_DOOR ?? '') || !SETUP_KEY) throw new Error('Set SETUP_DOOR and SETUP_KEY first.');
    const r = await fetch(SETUP_DOOR, { method: 'POST', headers: { authorization: `Bearer ${SETUP_KEY}`, 'content-type': 'application/json' }, body: JSON.stringify({ id: process.argv[3], action, ...body }) });
    const json = await r.json().catch(() => ({ error: `The door answered ${r.status}.` }));
    if (!json.ok) throw new Error(json.error); return json.result ?? {};
  };
  const write = async (link) => { const file = path.resolve(`move-link-${process.argv[3]}.txt`); fs.writeFileSync(file, `${link}\n`, { mode: 0o600 }); return file; }; // not on the screen: a terminal keeps what it shows
  const sure = async (q) => { const rl = readline.createInterface({ input: process.stdin, output: process.stdout }); try { return (await rl.question(q)).trim(); } finally { rl.close(); } };
  run(process.argv.slice(2), { ask, write, sure }).then(console.log, (e) => { console.error(e.message); process.exit(1); });
}
