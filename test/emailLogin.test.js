// Owner 2026-11-29: "usernames are some random thing; the emails must work too, and other usernames should keep working;
// send them the info when inviting". Email on each person, sign in with email OR username, invites that say how.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createUserStore, normalizeEmail, findByLogin } from '../src/server/users.js';

function mem() {
  const box = { doc: null, clock: Date.parse('2026-11-29T12:00:00Z') };
  const store = createUserStore({ read: async () => (box.doc ? JSON.parse(box.doc) : null), write: async (d) => { box.doc = JSON.stringify(d); }, readLegacy: async () => null, now: () => box.clock, bcryptRounds: 4 });
  return { store, box };
}
const PW = 'Correct-Horse-9battery';

test('email rules: trimmed, lower-case, real-looking, unique; empty clears it', async () => {
  assert.equal(normalizeEmail('  Rabbi@School.ORG '), 'rabbi@school.org');
  assert.equal(normalizeEmail(''), null);
  assert.equal(normalizeEmail(null), null);
  for (const bad of ['rabbi', 'rabbi@', '@school.org', 'a b@school.org', 'x@y', 'x@y.z', `${'a'.repeat(120)}@x.org`, '<x>@y.org']) assert.throws(() => normalizeEmail(bad), { code: 'bad_email' }, bad);
  const { store } = mem();
  await store.bootstrapAdmin({ passwordHash: await store.hashPassword(PW) });
  const a = await store.createUser({ name: 'Rabbi Principal', email: 'Principal@School.org' });
  assert.equal(a.email, 'principal@school.org');
  assert.equal(a.username, 'rabbi-principal', 'the username is still made from the name');
  await assert.rejects(store.createUser({ name: 'Other', email: 'principal@school.org' }), { code: 'email_taken' });
  const b = await store.createUser({ name: 'Office' });
  assert.equal(b.email, null);
  await assert.rejects(store.updateUser(b.id, { email: 'PRINCIPAL@school.org' }), { code: 'email_taken' });
  assert.equal((await store.updateUser(b.id, { email: 'office@school.org' })).email, 'office@school.org');
  assert.equal((await store.updateUser(b.id, { email: '' })).email, null, 'an empty email removes it');
});

test('sign in with the email OR the username (any case); a wrong password or an unknown email answers the same', async () => {
  const { store } = mem();
  await store.bootstrapAdmin({ passwordHash: await store.hashPassword(PW) });
  const p = await store.createUser({ name: 'Rabbi Principal', email: 'principal@school.org' });
  await store.setPassword(p.id, PW);
  for (const typed of ['principal@school.org', ' Principal@School.ORG ', 'rabbi-principal', 'RABBI-PRINCIPAL']) {
    const u = await store.verifyLogin(typed, PW);
    assert.equal(u?.id, p.id, typed);
  }
  assert.equal(await store.verifyLogin('principal@school.org', 'wrong-Password-1'), null);
  assert.equal(await store.verifyLogin('nobody@school.org', PW), null);
  assert.equal(await store.canonicalLogin('Principal@School.org'), 'rabbi-principal', 'lockouts count the person once, whichever they type');
  assert.equal(await store.canonicalLogin('rabbi-principal'), 'rabbi-principal');
  assert.equal(await store.canonicalLogin('nobody@school.org'), 'nobody@school.org');
  assert.equal(findByLogin([{ username: 'a@b', email: null }], 'a@b'), null, 'text with @ is only ever an email');
});

// ── the real routes ──────────────────────────────────────────────────────────
const { startApp } = await import('./helpers/realApp.js');
const app = await startApp();
test.after(() => app.close());
const admin = await app.login('admin');

test('Team: add a person with an email, change it, and the invite page tells them how they sign in', async () => {
  const r = await admin.post('/api/team', { name: 'Rabbi Principal', email: 'Principal@School.org', role: 'editor', preset: 'messagesSchedule' });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.user.email, 'principal@school.org');
  const token = new URL(r.body.invite.url).pathname.split('/').pop();
  const page = await app.request({ method: 'GET', url: `/invite/${token}` });
  assert.equal(page.status, 200);
  assert.match(page.text, /You sign in with <b>principal@school\.org<\/b>/);
  assert.equal((await admin.post('/api/team', { name: 'Twin', email: 'principal@school.org' })).status, 400, 'emails are unique');
  assert.equal((await admin.post('/api/team', { name: 'Bad', email: 'not-an-email' })).status, 400);
  const id = r.body.user.id;
  const patched = await admin.call('PATCH', `/api/team/${id}`, { email: 'rabbi@school.org' });
  assert.equal(patched.status, 200, patched.text);
  assert.equal(patched.body.user.email, 'rabbi@school.org');
});

test('the login page asks for "Email or username", and signing in with the email works end to end', async () => {
  const r = await admin.post('/api/team', { name: 'Office', email: 'office@school.org' });
  const id = r.body.user.id;
  await app.users.setPassword(id, PW);
  const page = await app.request({ method: 'GET', url: '/login' });
  assert.match(page.text, /placeholder="Email or username"/);
  const ok = await app.request({ method: 'POST', url: '/login', body: { username: 'Office@School.org', password: PW } });
  assert.equal(ok.status, 200, ok.text);
  const bad = await app.request({ method: 'POST', url: '/login', body: { username: 'office@school.org', password: 'Wrong-password-1' } });
  assert.equal(bad.status, 401);
  assert.equal(bad.body.error, 'Invalid credentials');
});

test('My account: changing your own email needs your current password', async () => {
  const r = await admin.post('/api/team', { name: 'Teacher', email: 'teacher@school.org' });
  await app.users.setPassword(r.body.user.id, PW);
  const token = await app.users.createSession(r.body.user.id);
  const call = (body) => app.request({ method: 'PATCH', url: '/api/account', body, token });
  assert.equal((await call({ email: 'new@school.org', current: 'nope' })).status, 400);
  const ok = await call({ email: 'new@school.org', current: PW });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.body.user.email, 'new@school.org');
  assert.equal((await call({ name: 'Teacher Two' })).status, 200, 'renaming yourself still needs no password');
});
