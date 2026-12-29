/**
 * What the app asks the cloud school it runs in (cloud/native/app/swaps/cloudSchool.mjs). On a Pi and on Windows there is none:
 * no move into it is going on, and nobody makes nightly copies.
 */
export const moveGoingOn = () => false;
/** null, or { ready, at, date, docs }: the last nightly copy (cloud/native/src/backup.mjs). */
export const nightlyBackup = () => null;
/** True for 30 days after a backup was put back: nothing is cleaned away, because the state before it may still be wanted. */
export const keepsFiles = () => false;
