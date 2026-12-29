/**
 * What moves when a school goes from its Raspberry Pi (or Windows PC) to the cloud, and what stays. Pure: used by the sender
 * (src/server/move.js), by the cloud that receives it (cloud/native/src/moving.mjs), by the backup file and by the admin page.
 * EVERY file or folder that can be in data/ stands in this table; test/moveSchool.test.js fails on a new one until somebody decides.
 * A name that is not here is never sent and never taken.
 */
import { isPrivateAddress } from './embedCheck.js';

/** name -> [what it is, for people; 'list' or 'thing'; where its entries are ('' = the thing's own keys)] */
export const MOVE_DOCS = Object.freeze({
  'users.json': ['People who can sign in', 'thing', 'users'],
  'settings.json': ['Settings', 'thing', ''],
  'slides.json': ['Slides', 'list', ''],
  'announcements.json': ['Messages and announcements', 'thing', 'items'],
  'schedule.json': ['Weekly schedule', 'thing', 'entries'],
  'schedule-dates.json': ['Days with their own schedule', 'thing', ''],
  'schedule-blocks.json': ['Schedule building blocks', 'thing', 'blocks'],
  'schedule-templates.json': ['Saved schedules', 'list', ''],
  'custom-days.json': ['Special days', 'list', ''],
  'roster.json': ['Student list', 'thing', 'people'],
  'chazan.json': ['Chazan rotation', 'thing', 'order'],
  'averages.json': ['Test averages', 'thing', 'students'],
  'shiurim.json': ['Shiurim', 'thing', 'shiurim'],
  'occasions.json': ['Occasions and countdowns', 'thing', 'occasions'],
  'menu.json': ['Menu', 'thing', 'days'],
  'daily-words.json': ['Daily words', 'thing', 'words'],
  'daily-stories.json': ['Daily stories', 'thing', 'stories'],
  'daily-letters.json': ['Daily letters', 'thing', 'stories'],
  'quick-templates.json': ['Quick messages', 'thing', 'templates'],
  'saved-letters.json': ['Saved letters', 'thing', 'letters'],
  'google-albums.json': ['Google Photos albums', 'list', ''],
  'rss-feeds.json': ['News feeds', 'list', ''],
  'fonts.json': ['Fonts you added', 'list', ''],
  'live.json': ['Live link', 'thing', ''],
  'video-link.json': ['Private video link', 'thing', ''],
  'freeze.json': ['Freeze and off-hours', 'thing', ''],
  'kiddush-levana.json': ['Kiddush Levana notes', 'thing', ''],
  'push.json': ['Phones that get alerts', 'thing', 'subscriptions'],
  'oauth-clients.json': ['AI apps that signed in', 'thing', 'clients'],
  'activity.json': ['History', 'list', ''],
  'undo.json': ['Undo', 'list', ''],
});

/** Folders whose files move one by one. Photos stand in a folder per album. */
export const MOVE_AREAS = Object.freeze({ uploads: 'Pictures and videos', fonts: 'Font files', 'google-photos': 'Album photos' });

/** Stays on the Pi, with the reason as the admin reads it ('' = not worth a line). Folders end with a slash. */
export const STAYS = Object.freeze({
  'cache.json': 'Zmanim, weather and daily study: the cloud fetches them itself',
  'zmanim-dates.json': '', 'rss-cache/': '',
  'videos.json': 'Your own videos: add them again in the cloud', 'videos/': '',
  'pack/': '', 'pack-work/': '', // its files go one by one as documents: isPackDoc
  'messages.json': '', 'pinned.json': '', 'legacy/': '', // emptied long ago: their content is in announcements.json
  'auth.json': '', // the old one-password login: users.json took it over
  'move.json': '', 'tls/': '', 'vitals.jsonl': '', '.puppeteer-tmp/': '', '.gitkeep': '',
  'update-request.json': '', 'update-status.json': '', 'update-installed.json': '', 'update-notified.json': '', 'update-cache.git/': '',
  'kiosk-restart-request.json': '', 'kiosk-restart-installed.json': '',
  'cloud-keys.json': '', 'files-coming.json': '', 'files-uploads.json': '', 'files-fonts.json': '', 'oauth-codes.json': '', 'screens.json': '', // made by each cloud school for itself: never taken from outside
});

const ALBUM = /^google-photos\/[A-Za-z0-9_-]{1,64}\.json$/; // the list of photos of one album, a document like the others
export const isAlbumList = (name) => typeof name === 'string' && ALBUM.test(name);
/** The data pack: the cloud can not ask Chabad.org for Hayom Yom itself (it turns away computers in data centers). Its files carry their own checksums, so they go byte for byte. */
const PACK = /^pack\/(manifest|perpetual|weekly|days-\d{4}-\d{2})\.json$/;
export const isPackDoc = (name) => typeof name === 'string' && PACK.test(name);
export const isMoveDoc = (name) => typeof name === 'string' && (Object.hasOwn(MOVE_DOCS, name) || isAlbumList(name) || isPackDoc(name));
export const docLabel = (name) => (name === 'pack/perpetual.json' ? 'Hayom Yom of the whole year' : isPackDoc(name) ? 'Daily study texts' : isAlbumList(name) ? 'Photos of an album' : MOVE_DOCS[name]?.[0] ?? name);

/** 'move' | 'area' | 'stay' | 'spare' (a .bak or .tmp copy) | 'unknown', for one name in data/ */
export function placeOf(name, isFolder = false) {
  if (isFolder) return Object.hasOwn(MOVE_AREAS, name) ? 'area' : Object.hasOwn(STAYS, `${name}/`) ? 'stay' : 'unknown';
  if (Object.hasOwn(MOVE_DOCS, name)) return 'move';
  if (Object.hasOwn(STAYS, name)) return 'stay';
  return /\.(bak|tmp)$/.test(name) ? 'spare' : 'unknown';
}

const isThing = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
/** How many entries a document has: both sides count with this. */
export function countEntries(name, doc) {
  if (Array.isArray(doc)) return doc.length;
  if (!isThing(doc)) return 0;
  const key = isAlbumList(name) ? 'photos' : name === 'pack/perpetual.json' ? 'hayomYom' : MOVE_DOCS[name]?.[2];
  const at = key ? doc[key] : doc;
  return Array.isArray(at) ? at.length : isThing(at) ? Object.keys(at).length : 0;
}

/** bcrypt, and not a made-up cost that would keep a school busy for hours at one sign-in. */
const HASH = /^\$2[aby]\$(0[4-9]|1[0-4])\$[./A-Za-z0-9]{53}$/;
/** null when this can be kept, else what is wrong. Everything that arrives is judged by this, whoever sent it. */
export function docProblem(name, doc) {
  if (!isMoveDoc(name)) return 'This is not a document of a school.';
  const [, shape, key] = isAlbumList(name) ? ['', 'thing', 'photos'] : isPackDoc(name) ? ['', 'thing', ''] : MOVE_DOCS[name];
  if (shape === 'list' ? !Array.isArray(doc) : !isThing(doc)) return 'It has the wrong form.';
  if (key && doc[key] != null && typeof doc[key] !== 'object') return 'It has the wrong form.';
  if (name === 'users.json') return usersProblem(doc);
  if (name === 'rss-feeds.json') { const ids = doc.map((f) => f?.id); if (new Set(ids).size !== ids.length) return 'Two news feeds have the same id. Delete one of them first.'; }
  return null;
}
export function usersProblem(doc) {
  if (!isThing(doc) || !Array.isArray(doc.users)) return 'The list of people has the wrong form.';
  const ids = new Set(); const names = new Set(); let admins = 0;
  for (const u of doc.users) {
    if (!isThing(u) || typeof u.id !== 'string' || !/^[A-Za-z0-9-]{1,64}$/.test(u.id) || typeof u.username !== 'string' || !u.username || u.username.length > 64 || !['admin', 'editor'].includes(u.role)) return 'A person in the list has the wrong form.';
    if (ids.has(u.id) || names.has(u.username)) return 'Two people in the list have the same name to sign in.';
    ids.add(u.id); names.add(u.username);
    if (u.passwordHash != null && !(typeof u.passwordHash === 'string' && HASH.test(u.passwordHash))) return 'A password in the list has the wrong form.';
    if (u.role === 'admin') admins++;
  }
  return admins ? null : 'There is no admin in the list of people.';
}

/** The people without what belongs to one address: who is signed in where, trusted devices, half sign-ins, wrong tries. Passwords, 2-step, invites and AI keys stay. */
export const signedOut = (doc) => ({ ...doc, preauth: [], lockouts: {}, users: (doc?.users ?? []).map((u) => ({ ...u, sessions: [], trustedDevices: [] })) });

// ── Files ───────────────────────────────────────────────────────────────────
const TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml', mp4: 'video/mp4', webm: 'video/webm', ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2' };
const IN_AREA = { uploads: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'svg', 'mp4', 'webm'], fonts: ['ttf', 'otf', 'woff', 'woff2'], 'google-photos': ['jpg'] };
const NAME = /^[A-Za-z0-9_][A-Za-z0-9_-]{0,120}\.([a-z0-9]{2,5})$/;
export const MAX_FILE = 60_000_000; // an upload is 50 MB at most
const extOf = (name) => name.slice(name.lastIndexOf('.') + 1).toLowerCase();
export const fileType = (name) => TYPES[extOf(name)];
export function fileNameOk(area, name) {
  if (typeof name !== 'string' || !Object.hasOwn(IN_AREA, area)) return false;
  let last = name;
  if (area === 'google-photos') { const m = /^[A-Za-z0-9_-]{1,64}\/([^/]+)$/.exec(name); if (!m) return false; [, last] = m; }
  const ext = NAME.exec(last)?.[1];
  return !!ext && IN_AREA[area].includes(ext);
}
const SVG_ACTIVE = /<\s*(script|foreignObject|iframe|embed|object|audio|video|animate|set|handler|use)\b|\son[a-z]+\s*=|javascript:|<!ENTITY|<!DOCTYPE[^>]*\[/i;
/** Do the first bytes fit the ending? A picture of another picture kind passes (browsers look at the bytes too); a page or a program does not. */
export function bytesFit(name, b) {
  const text = (from, to) => String.fromCharCode(...b.subarray(from, to));
  if (b.length < 12) return false;
  const picture = (b[0] === 0xff && b[1] === 0xd8) || text(1, 4) === 'PNG' || (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') || text(0, 4) === 'GIF8';
  switch (TYPES[extOf(name)]?.split('/')[0]) {
    case 'image': { if (extOf(name) !== 'svg') return picture; const t = new TextDecoder().decode(b); return /<svg[\s>]/i.test(t.slice(0, 5000)) && !SVG_ACTIVE.test(t); }
    case 'video': return text(4, 8) === 'ftyp' || (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3);
    case 'font': return (b[0] === 0 && b[1] === 1 && b[2] === 0 && b[3] === 0) || ['OTTO', 'wOFF', 'wOF2', 'true', 'ttcf'].includes(text(0, 4));
    default: return false;
  }
}

// ── The address with the code ───────────────────────────────────────────────
export const CODE = /^mv_[A-Za-z0-9_-]{43}$/; // 32 random bytes
/** The code stands after the #, so a browser that opens the link by mistake does not send it. */
export const moveLink = (host, code) => `https://${host}/move#${code}`;
/** { host, code } or { error }. Only a public https name: never an IP address, a port or a name inside a building. */
export function parseMoveLink(raw) {
  const wrong = { error: 'That is not a move link. It looks like https://your-school.example/move#mv_... Copy all of it.' };
  let u; try { u = new URL(String(raw ?? '').trim()); } catch { return wrong; }
  const code = u.hash.slice(1);
  if (u.protocol !== 'https:' || u.username || u.password || u.port || u.search || u.pathname.replace(/\/$/, '') !== '/move' || !CODE.test(code)) return wrong;
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (/^[\d.]+$|[:[\]]/.test(host) || !host.includes('.') || /\.(local|localhost|internal|lan|home|arpa)$/.test(host) || isPrivateAddress(host)) return { error: 'That address is not on the internet. The link of a cloud school has a name like your-school.example.' };
  return { host, code };
}

/** One request never carries more than this (a document can be a little bigger: MAX_DOC). A multipart upload wants at least 5 MiB a part. */
export const PART = 6 * 1024 * 1024;
export const MAX_DOC = 8_000_000;
