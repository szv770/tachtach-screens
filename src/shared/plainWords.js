/**
 * One name for each kind of thing on the screen, in plain words (owner 2026-11-29: the admin must be easy for people who
 * are not the owner). Every admin label, Help and search use these; saved data and internal keys never change
 * ('takeover' stays the key, people just read "Full screen").
 */
export const KIND_NAME = Object.freeze({
  slide: 'Slide',
  banner: 'Banner',
  note: 'Side note',
  takeover: 'Full screen',
});

/** What each kind does on the TV, in one short sentence. */
export const KIND_EFFECT = Object.freeze({
  slide: 'Takes its turn with the other slides.',
  banner: 'A strip along the bottom. Never stops the slides.',
  note: 'A small card in the side column.',
  takeover: 'Covers the whole screen and pauses everything.',
});
