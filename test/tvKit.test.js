// The TV stick test player (tv/): facts that must stay true in its files. The app itself: tv/build.sh test, and tv/README.md for
// what was tried in the Google TV simulator.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const read = (f) => fs.readFileSync(new URL(`../tv/${f}`, import.meta.url), 'utf8');
const manifest = read('AndroidManifest.xml').replace(/<!--[\s\S]*?-->/g, '');
const kit = read('kit/stick.ps1');

test('kit script: plain ASCII, Windows PowerShell 5.1 words only', () => {
  assert.doesNotMatch(kit, /[^\x09\x0a\x0d\x20-\x7e]/);
  const code = kit.replace(/'[^'\n]*'|"[^"\n]*"|#[^\n]*/g, '');
  for (const bad of ['&&', '||', '??', '?.']) assert.ok(!code.includes(bad), bad);
  assert.doesNotMatch(code, /Invoke-Expression|\biex\b/i);
  assert.deepEqual([...kit.matchAll(/https?:\/\/[^\s'"/]+/g)].map((m) => m[0]).filter((u) => !u.includes('...')), ['https://dl.google.com'], 'it downloads from Google only');
});

test('kit script and app agree on the names', () => {
  const pkg = kit.match(/\$Pkg = '([^']+)'/)[1];
  assert.equal(kit.match(/Stop-OurAdb; /g).length, 3, 'every way out stops our own adb');
  assert.match(read('build.sh'), new RegExp(`--rename-manifest-package ${pkg.replace(/\./g, '\\.')} `));
  for (const c of ['ScreenActivity', 'FromComputer', 'Owner']) {
    assert.ok(kit.includes(`org.tachtach.tv.${c}"`), c);
    assert.ok(manifest.includes(`android:name=".${c}"`), c);
  }
});

test('the app: orders only from a computer, https only, no backup of its data, test builds can always be unlocked', () => {
  const receivers = manifest.match(/<receiver[\s\S]*?>/g);
  assert.match(receivers.find((r) => r.includes('.FromComputer')), /android:permission="android\.permission\.DUMP"/);
  assert.match(receivers.find((r) => r.includes('.Owner')), /android:permission="android\.permission\.BIND_DEVICE_ADMIN"/);
  assert.match(manifest, /android:allowBackup="false"/);
  assert.match(manifest, /android:testOnly="true"/);
  assert.match(read('res/xml/network.xml'), /base-config cleartextTrafficPermitted="false"/);
  assert.doesNotMatch(read('res/xml/network.xml'), /cleartextTrafficPermitted="true"/);
  assert.deepEqual(manifest.match(/uses-permission android:name="[^"]+"/g).map((s) => s.split('.').pop().replace('"', '')).sort(), ['ACCESS_NETWORK_STATE', 'ACCESS_WIFI_STATE', 'CHANGE_WIFI_STATE', 'INTERNET', 'RECEIVE_BOOT_COMPLETED', 'REORDER_TASKS']);
  const app = read('src/org/tachtach/tv/ScreenActivity.java');
  assert.doesNotMatch(app, /addJavascriptInterface|\bh\.proceed\(|setAllowFileAccess\(true|setWebContentsDebuggingEnabled/);
});

test('no signing key and no built app in the repository', () => {
  const files = execFileSync('git', ['ls-files', 'tv'], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
  assert.doesNotMatch(files, /\.(jks|keystore|apk|idsig)$/m);
});

test('kit log and report: private things are taken out, lists with names are never written down', () => {
  const protect = kit.slice(kit.indexOf('function Protect-Text'), kit.indexOf('function Write-Log'));
  for (const t of ['<address>', '/live/<word>', '<mail>', '<network number>', '<you>', '<stick>', '<hidden>']) assert.ok(protect.includes(t), t);
  assert.match(kit, /AppendAllText\(\$LogFile, [^\n]*Protect-Text \$Text/);
  assert.match(kit, /\$text = Protect-Text \$b\.ToString\(\)/);
  assert.match(kit, /order setup <hidden>[\s\S]*input text <hidden>[\s\S]*pair <hidden>/);
  assert.match(kit, /dumpsys \(account\|user\|wifi\)\|pm list users\|order log/);
});

test('make-kit: both downloads are checked against a fixed fingerprint, from the makers only', () => {
  const make = read('make-kit.sh');
  assert.match(make, /sha1sum -c/); assert.match(make, /[0-9a-f]{64} .*sha256sum -c/);
  assert.deepEqual([...make.matchAll(/https:\/\/[^/\s]+\/[^/\s]+/g)].map((m) => m[0]), ['https://dl.google.com/android', 'https://github.com/Genymobile']);
});
