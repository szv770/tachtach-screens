/**
 * Simple view / Full view: how much of the admin a person sees in the menu (owner 2026-12-20: the admin was too much for the
 * principal, office and teachers). PRESENTATION ONLY: this never grants or removes anything. What a person may do is still
 * decided by `effectiveCaps` / `canOpenSection` in permissions.js and the server's rules; Simple just puts the few pages they
 * actually use in the tab bar / sidebar and the rest behind one 'Everything else' entry. Search still finds everything they may open.
 * Pure (no React, no I/O) so the server, the admin UI and the tests share it.
 */
import { canOpenSection } from './permissions.js';

export const VIEW_MODES = Object.freeze(['simple', 'full']);
export const isViewMode = (v) => VIEW_MODES.includes(v);

/** A person's own choice (`user.view`) wins; otherwise Full for admins and Full editors, Simple for every other preset. */
export function defaultView(user) {
  if (!user || user.role === 'admin') return 'full';
  const p = user.preset;
  return p === undefined || p === null || p === '' || p === 'full' ? 'full' : 'simple';
}
export function effectiveView(user) {
  return isViewMode(user?.view) ? user.view : defaultView(user);
}

/** The most pages Simple puts in the menu (Home is extra; 'Everything else' is extra). */
export const SIMPLE_MAX = 4;

/** Everyday pages, most common first. A person gets the first few of these they may open. */
export const SIMPLE_ORDER = Object.freeze([
  'announcements', 'schedule', 'images', 'menu', 'averages', 'daily-word', 'shiurim', 'chazan', 'occasions', 'shabbos', 'slides',
]);

/** Short plain names for the Simple menu (labels only; the page ids never change). */
export const SIMPLE_LABEL = Object.freeze({
  announcements: 'Messages',
  schedule: 'Schedule',
  images: 'Photos',
  menu: 'Menu',
  averages: 'Averages',
  'daily-word': 'Daily',
  shiurim: 'Shiurim',
  chazan: 'Chazan',
  occasions: 'Countdowns',
  shabbos: 'Shabbos',
  slides: 'Slideshow',
});

/** Which pages Simple shows for this person (their own capabilities decide; nothing is ever added that they cannot open). */
export function simpleSections(user, max = SIMPLE_MAX) {
  if (!user) return [];
  return SIMPLE_ORDER.filter((k) => canOpenSection(user, k)).slice(0, max);
}
