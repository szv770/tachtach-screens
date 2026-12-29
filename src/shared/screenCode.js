/** The code a waiting TV shows: 8 characters without look-alikes (no 0 O, 1 I L, 5 S, 6 G, 8 B). 22^8 = 5 x 10^10, and it lives ten minutes. */
export const CODE_CHARS = '23479ACDEFHJKMNPRTUWXY';
export const CODE_LENGTH = 8;
/** Waiting TVs are spread over a few lobbies, so that a flood reaches only one of them. The first character of a code says which. */
export const LOBBIES = 8;
export const lobbyOf = (code) => `lobby-${CODE_CHARS.indexOf(String(code)[0]) % LOBBIES}`;
/** What a person typed or scanned, or null when it can not be a code. */
export function cleanCode(raw) {
  const s = String(raw ?? '').slice(0, 40).toUpperCase().replace(/[\s.\-–—]/g, '');
  return s.length === CODE_LENGTH && [...s].every((c) => CODE_CHARS.includes(c)) ? s : null;
}
/** ABCD EFGH: easier to read across a room. */
export const showCode = (code) => `${code.slice(0, 4)} ${code.slice(4)}`;
/** The part after # in the address of the QR code. A server never sees it. */
export const CONNECT_HASH = /^#connect=([0-9A-Za-z]{8})$/;
