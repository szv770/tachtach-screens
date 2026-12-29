/**
 * "Type your password again" for the few buttons that can do real harm (software update, moving the school, downloading everything):
 * the signed-in admin's password, plus a 2-step code when they have 2-step. The tries share the counters of "change my password".
 */
import realUsers from './users.js';
import { checkPassword, BUSY_TEXT } from './passwordCheck.js';

const GUESS_LIMIT = { max: 6, lockMs: 15 * 60 * 1000 };
const guessKey = (req, what) => `user:${req.user.username}|${what}`;
const TOO_MANY = { error: 'Too many wrong tries. Please wait a few minutes.' };
const no = (status, body) => ({ status, body });

/** The admin's own record, or what to answer. */
export async function adminHere(req, users = realUsers) {
  const me = await users.getUser(req.user.id);
  return me && me.role === 'admin' ? { me } : { no: no(403, { error: 'Your role can’t do that. Ask an admin.' }) };
}

/** null when it is really them, else { status, body } to answer. */
export async function freshLogin(req, me, users = realUsers) {
  const { password, code } = req.body || {};
  if (!me.passwordHash) return no(400, { error: 'Set a password under My account first.' });
  const { status } = await checkPassword({ key: guessKey(req, 'password'), limit: GUESS_LIMIT, username: me.username, password: typeof password === 'string' ? password : '', store: users });
  if (status === 'locked') return no(429, TOO_MANY);
  if (status === 'busy') return no(429, { error: BUSY_TEXT });
  if (status !== 'ok') return no(400, { error: 'That password isn’t right.', code: 'bad_password' });
  if (me.totpEnabled) {
    if (!(await users.takeTry(guessKey(req, '2fa'), GUESS_LIMIT))) return no(429, TOO_MANY);
    if (typeof code !== 'string' || !(await users.verifyTotp(me.id, code))) return no(400, { error: 'That 6-digit code isn’t right. Use a fresh one from your authenticator app.', code: 'bad_code' });
  }
  await users.clearFailures(guessKey(req, 'password'));
  await users.clearFailures(guessKey(req, '2fa'));
  return null;
}
