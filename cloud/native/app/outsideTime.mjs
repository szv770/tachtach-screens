/** How long the current piece of work may still wait for other sites. Outside of the alarm there is no such limit, only the normal one per call. */
import { AsyncLocalStorage } from 'node:async_hooks';

const until = new AsyncLocalStorage();
export const withinTime = (ms, work) => until.run(Date.now() + ms, work);
/** Milliseconds left of the current piece of work. */
export const timeLeft = () => (until.getStore() ?? Infinity) - Date.now();
/** Milliseconds for the next call: `most`, or less when the time is nearly used up. */
export function timeFor(most) {
  const end = until.getStore();
  if (end === undefined) return most;
  const left = end - Date.now();
  if (left <= 0) throw new Error('No time left to ask other sites.');
  return Math.min(most, left);
}
