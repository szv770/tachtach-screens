/**
 * The one way to check a password typed by somebody: the try is taken before the check (tries sent together can not beat the lock),
 * and only a few checks run at once. A check is slow on purpose (about 0.4 s of work): without a turn, a flood of wrong passwords
 * stops the screen and everybody who is signed in (break-in test 2026-12-28).
 */
import users from './users.js';

const CLOUD = process.env.TACHTACH_CLOUD_NATIVE === '1'; // one thread for everything there: whoever is signed in waits for every check in the queue
const AT_ONCE = CLOUD ? 1 : 2;
const WAITING = CLOUD ? 3 : 8;
export const BUSY_TEXT = 'Many people are signing in right now. Please try again in a moment.';

let checking = 0;
const queue = [];

/** -> { status: 'ok' | 'wrong' | 'locked' | 'busy', user }. Only 'ok' has a user. The caller clears the counter after 'ok'. */
export async function checkPassword({ key, limit, username, password, store = users }) {
  if (checking < AT_ONCE) checking += 1;
  else if (queue.length >= WAITING) return { status: 'busy', user: null };
  else await new Promise((go) => { queue.push(go); }); // the one that ends hands over its place
  try {
    if (!(await store.takeTry(key, limit))) return { status: 'locked', user: null };
    const user = await store.verifyLogin(username, password);
    return user ? { status: 'ok', user } : { status: 'wrong', user: null };
  } finally {
    const next = queue.shift();
    if (next) next(); else checking -= 1;
  }
}
