#!/usr/bin/env node
/**
 * Opens a backup file that an admin downloaded from Health > Backup (format: src/server/backupFile.js).
 *   node scripts/open-backup.mjs <file.ttbackup> <new empty folder>
 * Asks for the password of the file and writes one readable .json per list. They hold names and logins: delete the folder afterwards.
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { openBackup } from '../src/server/backupFile.js';
import { isMoveDoc } from '../src/shared/moveSchool.js';

/** Typed without showing it; from a pipe (tests) it is simply the first line. */
function askPassword() {
  return new Promise((done) => {
    process.stderr.write('Password of the file: ');
    const rl = readline.createInterface({ input: process.stdin, output: process.stdin.isTTY ? process.stderr : undefined, terminal: !!process.stdin.isTTY });
    if (process.stdin.isTTY) rl._writeToOutput = () => {};
    rl.once('line', (line) => { done(line); process.stderr.write('\n'); rl.close(); });
    rl.once('close', () => done(''));
  });
}
const [file, dir] = process.argv.slice(2);
try {
  if (!file || !dir) throw new Error('Usage: node scripts/open-backup.mjs <file.ttbackup> <new empty folder>');
  if (fs.existsSync(dir) && fs.readdirSync(dir).length) throw new Error('Give a new, empty folder.');
  const { school, made, docs } = await openBackup(fs.readFileSync(file), await askPassword());
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const names = Object.keys(docs).filter(isMoveDoc);
  for (const name of names) fs.writeFileSync(path.join(dir, name.replace('/', '-')), JSON.stringify(docs[name], null, 2), { mode: 0o600 });
  console.log(`${names.length} lists of "${school || 'a school'}", made ${made}, are now in ${dir}`);
} catch (e) { console.error(e.message); process.exit(1); }
