/** An album whose photos do not load on the TV: what the TV says, how long it counts, and the line in Health. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeAlive } from '../src/shared/kioskAlive.js';
import { noteAlbums, albumTrouble } from '../src/server/albumTrouble.js';
import { buildHealth } from '../src/shared/health.js';

test('the note of the TV names albums, cleaned', () => {
  assert.deepEqual(sanitizeAlive({ frameAgeMs: 5, noPhotos: ['a-1', '<x>', 7, 'b'] }).noPhotos, ['a-1', 'b']);
  assert.ok(!('noPhotos' in sanitizeAlive({ frameAgeMs: 5 })));
});
test('the trouble is over when no TV repeats it', () => {
  noteAlbums(['a'], 1000); noteAlbums(['a'], 500_000);
  assert.equal(albumTrouble('a', 600_000), 1000); assert.equal(albumTrouble('a', 500_000 + 16 * 60_000), null); assert.equal(albumTrouble('b'), null);
});
test('Health says it', () => {
  const now = Date.now(); const line = (a) => buildHealth({ albums: [{ id: 'a', name: 'Trip', status: 'ready', photoCount: 9, lastSync: new Date(now).toISOString(), ...a }] }, now).checks.find((c) => c.id === 'album-a');
  assert.equal(line({}).status, 'ok'); assert.equal(line({ troubleSince: now }).status, 'bad'); assert.match(line({ troubleSince: now }).summary, /left out/); assert.equal(line({ photoCount: 0 }).status, 'warn');
});
