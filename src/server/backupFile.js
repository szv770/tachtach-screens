/**
 * The backup file an admin can download: all documents of their school, locked with a password they choose. scripts/open-backup.mjs opens it.
 *
 *   line 1   TTBACKUP1
 *   line 2   JSON: { "kdf": "scrypt", "N", "r", "p", "salt", "cipher": "aes-256-gcm", "iv", "zip": "gzip" }   (salt and iv in base64)
 *   rest     the encrypted bytes, and after them the 16 bytes of the GCM tag
 *
 * key = scrypt(password as NFC text, salt, 32 bytes). Lines 1 and 2, with their line ends, are the additional data: nobody can change them.
 * Inside: gzip of { "v": 1, "school", "made", "docs": { "slides.json": ..., ... } }. Pictures are not in it.
 */
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import zlib from 'node:zlib';

const FIRST = 'TTBACKUP1\n';
const COST = { N: 32768, r: 8, p: 1 }; // 32 MB of memory for a moment: a cloud school has 128
const MOST = { N: 1 << 20, r: 16, p: 4 }; // of a file from elsewhere
const scrypt = promisify(crypto.scrypt);
const keyFor = (password, salt, { N, r, p }) => scrypt(String(password).normalize('NFC'), salt, 32, { N, r, p, maxmem: 256 * N * r });

export async function sealBackup({ school = '', made = new Date().toISOString(), docs, password }) {
  const salt = crypto.randomBytes(16); const iv = crypto.randomBytes(12);
  const head = Buffer.from(`${FIRST}${JSON.stringify({ kdf: 'scrypt', ...COST, salt: salt.toString('base64'), cipher: 'aes-256-gcm', iv: iv.toString('base64'), zip: 'gzip' })}\n`);
  const zipped = zlib.gzipSync(JSON.stringify({ v: 1, school, made, docs }));
  const c = crypto.createCipheriv('aes-256-gcm', await keyFor(password, salt, COST), iv);
  c.setAAD(head);
  return Buffer.concat([head, c.update(zipped), c.final(), c.getAuthTag()]);
}

export async function openBackup(file, password) {
  const bad = new Error('This is not a TachTach backup file.');
  const end = file.indexOf(10, FIRST.length);
  if (file.subarray(0, FIRST.length).toString('latin1') !== FIRST || end < 0 || end > 1000 || file.length < end + 18) throw bad;
  let h; try { h = JSON.parse(file.subarray(FIRST.length, end).toString('utf8')); } catch { throw bad; }
  if (h.kdf !== 'scrypt' || h.cipher !== 'aes-256-gcm' || !['N', 'r', 'p'].every((k) => Number.isInteger(h[k]) && h[k] > 0 && h[k] <= MOST[k])) throw bad;
  const d = crypto.createDecipheriv('aes-256-gcm', await keyFor(password, Buffer.from(String(h.salt), 'base64'), h), Buffer.from(String(h.iv), 'base64'), { authTagLength: 16 });
  d.setAAD(file.subarray(0, end + 1)); d.setAuthTag(file.subarray(-16));
  let zipped; try { zipped = Buffer.concat([d.update(file.subarray(end + 1, -16)), d.final()]); } catch { throw new Error('The password is not right, or the file is damaged.'); }
  return JSON.parse(zlib.gunzipSync(zipped, { maxOutputLength: 500_000_000 }).toString('utf8'));
}
