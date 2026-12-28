/**
 * The documents of a MADE-UP school, for trying the cloud version online. No real names, no real data.
 *   node cloud/native/setup/made-up-school.mjs <new empty folder>
 * Writes school.json (what the setup door gets) and private.json (the owner's one-time invite link and the live word; never commit or log).
 * The admin has no password: the owner chooses one with the invite link, so nobody else ever knows it.
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { createUserStore } from '../../../src/server/users.js';
import { randomWord } from '../../../src/server/live.js';

const week = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu'];
const entry = (id, name, nameHe, time, endTime, category, days = week) => ({ id: `made-up-${id}`, name, nameHe, time, endTime, category, days, enabled: true, alertBefore: 5 });

export async function madeUpSchool() {
  let doc = null;
  const store = createUserStore({ read: async () => doc, write: async (d) => { doc = structuredClone(d); }, readLegacy: async () => null });
  const admin = await store.createUser({ name: 'Test Admin', username: 'admin', role: 'admin' });
  const { token, expiresAt } = await store.createLink(admin.id, 'invite');
  const word = randomWord();
  const slide = (id, type, label, duration, order) => ({ id, type, label, duration, enabled: true, order });
  return {
    id: `s-${randomBytes(8).toString('hex')}`, invite: token, expiresAt, word,
    docs: {
      'users.json': doc,
      'settings.json': { location: { zip: '10001', locationId: '10001', timezone: 'America/New_York' }, zipCode: '10001', chabadLocationId: '10001', credit: { enabled: true, text: 'Made-up school (cloud test)', size: 'medium', position: 'under-clock' } },
      'slides.json': [slide('zmanim', 'ZMANIM', 'Halachic Times', 15, 0), slide('limudim', 'LIMUDIM', 'Daily Study', 15, 1), slide('schedule', 'SCHEDULE', 'Schedule', 20, 2)],
      'schedule.json': { entries: [
        entry(1, 'Shacharis', 'שחרית', '08:30', '09:30', 'davening', [...week, 'Fri']), entry(2, 'Breakfast', 'ארוחת בוקר', '09:30', '10:00', 'meals', [...week, 'Fri']),
        entry(3, 'Morning seder', 'סדר בוקר', '10:00', '13:00', 'learning'), entry(4, 'Lunch', 'ארוחת צהריים', '13:00', '13:45', 'meals'),
        entry(5, 'Mincha', 'מנחה', '13:45', '14:05', 'davening'), entry(6, 'Afternoon seder', 'סדר צהריים', '14:15', '18:30', 'learning'), entry(7, 'Maariv', 'מעריב', '20:30', '20:50', 'davening')] },
      'live.json': { enabled: true, word, secret: randomBytes(32).toString('hex'), touchScreen: true, touchLive: true },
    },
  };
}

if (process.argv[1]?.endsWith('made-up-school.mjs')) {
  const dir = process.argv[2];
  if (!dir || (fs.existsSync(dir) && fs.readdirSync(dir).length)) { console.error('Give a new, empty folder.'); process.exit(1); }
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const { id, docs, ...secret } = await madeUpSchool();
  fs.writeFileSync(path.join(dir, 'school.json'), JSON.stringify({ id, docs }), { mode: 0o600 });
  fs.writeFileSync(path.join(dir, 'private.json'), JSON.stringify({ id, ...secret }), { mode: 0o600 });
  console.log(`Made ${id}`);
}
