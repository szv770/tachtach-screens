/**
 * The move to the cloud from the Pi's terminal (deploy/move-to-cloud.sh). The copying itself is src/server/move.js, the same as behind the
 * buttons on the Health page. Differences: whoever may use this terminal owns the computer already, so there is no login; and for the last
 * part the server is stopped, so nobody can change anything meanwhile. It is always started again, whatever happens.
 * The Pi's TV: kiosk-launch.sh opens the address in ~/.config/tachtach/screen-url when that file is there.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import { Writable } from 'node:stream';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const n = (x) => Number(x).toLocaleString('en-US');

/** `io`: say(text), ask(question), secret(question), mover, server(start|stop), tv(address or null), allowed(). Resolves to true when it did what was asked. */
export async function run([what = 'move', which, at], io) {
  const { say, ask, mover } = io;
  const yes = async (q) => (await ask(`${q} Type yes to go on: `)).trim().toLowerCase() === 'yes';
  const moved = await mover.movedTo(); const open = await mover.finishing();

  if (what === 'screen') {
    if (which === 'pi') { await io.allowed(); await io.tv(null); say("This Pi's TV shows the Pi's own screen."); return true; }
    if (which !== 'cloud') { say('Say "screen cloud" or "screen pi".'); return false; }
    if (!moved) { say('This school has not moved to the cloud yet.'); return false; }
    // The pass of a TV belongs to one address. `at`: the school's own address, when it got one after the move.
    if (at !== undefined && !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(at)) { say('Write only the address, for example: screen cloud screens.myschool.org'); return false; }
    const host = at ?? io.tvNow?.() ?? moved.host;
    await io.allowed(); await io.tv(host); toCloud(host); return true;
  }
  if (what === 'back') {
    if (!moved && !open) { say('This school has not moved, so there is nothing to undo.'); return false; }
    say(`This Pi becomes the school again. What was changed at ${(moved ?? open).host} since the move does NOT come back with it.`);
    if (!(await yes('Go back to the Pi?'))) { say('Nothing was changed.'); return false; }
    await io.allowed();
    await io.server('stop');
    try { await mover.undo(); } finally { await io.server('start'); }
    await io.tv(null);
    say('Done. The Pi is the school again. Change things on the old address from now on, not in the cloud.'); return true;
  }
  if (what !== 'move') { say('Say nothing, "back", "screen cloud" or "screen pi".'); return false; }

  function toCloud(host) {
    say(`\nThe TV on this Pi now opens https://${host}/tv and shows the screen, or a QR code when it was not connected at this address yet.\nThen scan it with your phone and connect it, like the stick. When the stick is in, just unplug the Pi.\nSomething wrong? The way back:  bash deploy/move-to-cloud.sh back`);
  }
  if (moved) { say(`This school has moved to ${moved.host} already. Only the TV is switched now.`); const host = io.tvNow?.() ?? moved.host; await io.allowed(); await io.tv(host); toCloud(host); return true; }

  const link = (await io.secret('Paste the move link (you will not see it) and press Enter: ')).trim();
  if (!link) { say('No link. Nothing was changed.'); return false; }
  await io.allowed();
  /** One copy or finish, with a line whenever the step changes. */
  const work = async (doing) => {
    let was = ''; let at = 0;
    const tell = async () => {
      const { job } = await mover.status(); if (!job) return;
      if (job.step !== was) { was = job.step; at = Date.now(); say(`  ${job.step}...`); } else if (job.total && Date.now() - at > 10_000) { at = Date.now(); say(`    ${n(job.done)} of ${n(job.total)}`); } // hundreds of photos take minutes: show that it goes on
    };
    const timer = setInterval(() => { tell().catch(() => {}); }, 300);
    try { await mover[doing](doing === 'copy' ? link : undefined, 'the terminal of this computer'); } finally { clearInterval(timer); }
    return mover.status();
  };

  say('\n1. Copying. The TV and the admin go on as always.');
  let s; try { s = await work('copy'); } catch (e) { say(e.forPeople ? e.message : 'That did not work.'); return false; }
  if (open && s.state !== 'moved') { await io.server('stop'); await io.server('start'); } // an unclear finish of before is settled now; the running server still remembers it
  if (s.state !== 'moved') {
    if (s.error || !s.result) { say(`\nStopped: ${s.error ?? 'no answer.'}\nNothing was switched.`); return false; }
    say('\n2. Compare. Left: this Pi. Right: the cloud.');
    const study = s.result.docs.filter((d) => d.label === 'Daily study texts' && d.same); // one line instead of one for every month
    if (study.length) say(`  same   Daily study texts: ${study.length} files`);
    for (const r of s.result.docs.filter((d) => (d.here || !d.same) && !study.includes(d))) say(`  ${r.same ? 'same ' : 'WRONG'}  ${r.label}: ${n(r.here)} / ${n(r.there)}`);
    for (const a of s.result.areas.filter((x) => x.here || !x.same)) say(`  ${a.same ? 'same ' : 'WRONG'}  ${a.label}: ${n(a.here)} / ${n(a.there)}`);
    for (const l of s.result.left) say(`  left out: ${l.what}. ${l.why}`);
    if (!s.result.ok) { say('\nThe two sides are not the same. Nothing was switched. Run this again.'); return false; }
    if (!s.result.complete) say('\nSome files or something unknown did not go (see "WRONG" and "left out"). You can stop here and ask first.');
    say(`\n3. Switching over. From then on ${s.host} is the school and nothing can be changed on this Pi. Everybody signs in again there.`);
    if (!(await yes('Switch now?'))) { say('Nothing was switched. The Pi is still the school. Run this again when you are ready.'); return false; }
    await io.server('stop');
    try { s = await work('finish'); } finally { await io.server('start'); }
    if (s.state !== 'moved') { say(`\nStopped: ${s.error ?? 'no answer.'}\nRun this again with the same link.`); return false; }
  } else { // the cloud says this link was used up before, so nothing was copied now
    say(`\n${s.host} is the school already, from an earlier move with this link. What was changed on this Pi since then is NOT there.`);
    if (!open && !(await yes('Use the cloud as it is?'))) { await mover.undo(); say('Nothing was switched. The Pi is still the school. For a fresh copy, ask the developer for a new link.'); return false; }
    await io.server('stop'); await io.server('start'); // the running server has to read that it moved
  }
  say(`\nDone: the school is live at https://${s.host}/admin`);
  await io.tv(s.host); toCloud(s.host);
  return true;
}

/** The cloud address the TV opens now, or null. */
export function readScreenHost(file = path.join(os.homedir(), '.config', 'tachtach', 'screen-url')) {
  try { return /^https:\/\/([a-z0-9.-]+)\/tv$/.exec(fs.readFileSync(file, 'utf8').trim())?.[1] ?? null; } catch { return null; }
}
/** What kiosk-launch.sh reads. */
export function writeScreenUrl(host, file = path.join(os.homedir(), '.config', 'tachtach', 'screen-url')) {
  if (!host) { fs.rmSync(file, { force: true }); return; }
  fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, `https://${host}/tv\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { mover } = await import('../src/server/move.js');
  mover.albumsFromLink = !process.argv.includes('--album-photos'); // copying them can take an hour; the cloud pulls the albums itself
  let off = false; // the server is stopped
  const line = async (q, hide) => {
    let quiet = false; const out = new Writable({ write(c, _e, done) { if (!quiet) process.stdout.write(c); done(); } });
    const rl = readline.createInterface({ input: process.stdin, output: out, terminal: true, historySize: 0 });
    rl.on('SIGINT', () => { process.stdout.write('\nStopped. Nothing was switched.\n'); process.exit(130); });
    try { const p = rl.question(q); quiet = hide; return await p; } finally { rl.close(); if (hide) process.stdout.write('\n'); }
  };
  const sudo = (...a) => { const r = spawnSync('sudo', a, { stdio: 'inherit' }); if (r.status !== 0) throw new Error(`"sudo ${a.join(' ')}" did not work.`); };
  const io = {
    mover, say: (t) => console.log(t), ask: (q) => line(q, false), secret: (q) => line(q, true),
    allowed: () => sudo('-v'), // before anything is stopped
    server: (doing) => {
      if (doing === 'stop') off = true;
      // If this terminal or its connection dies in between, the Pi starts its server again by itself after 15 minutes.
      if (doing === 'stop') sudo('systemd-run', '--quiet', '--collect', '--on-active=15min', '/usr/bin/systemctl', 'start', 'tachtach-server');
      sudo('systemctl', doing, 'tachtach-server');
      if (doing === 'start') off = false;
    },
    tvNow: () => readScreenHost(),
    tv: (host) => { writeScreenUrl(host); sudo('systemctl', 'restart', 'tachtach-kiosk'); },
  };
  // Ctrl+C stops it, except in the seconds of the switch: that would leave the server stopped.
  process.on('SIGINT', () => { if (off) { console.log('\nPlease wait a moment: it is switching over.'); return; } console.log('\nStopped. Nothing was switched, and this computer is still the school. Run it again to go on.'); process.exit(130); });
  process.on('SIGHUP', () => {}); process.stdout.on('error', () => {}); process.stderr.on('error', () => {}); // the connection is gone: finish the work all the same
  run(process.argv.slice(2).filter((a) => !a.startsWith('--')), io).then((ok) => process.exit(ok ? 0 : 1), (e) => { console.error(e.message); process.exit(1); });
}
