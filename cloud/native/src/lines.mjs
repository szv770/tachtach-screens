/**
 * The live lines of one school: WebSockets the engine keeps open while the school sleeps. What a line is, whose it is and since when
 * is written on the socket itself (serializeAttachment), so it survives a nap; whether it may still listen is asked again before every
 * message. Nothing here keeps a timer, and "ping" is answered by the engine without waking anybody.
 *
 * A message is { type, data }. `changed` carries nothing: the page asks for the content itself, through its own gate, so a line never
 * holds more than what /api/state would give that visitor. Only what the content can not say travels as it is (MAY_HEAR).
 */
import { BUILD } from '../out/meta.mjs';

const PING = 'ping';
/**
 * Kind of line -> how many there may be, and how many of one group (one person, one address, one TV). The oldest of the biggest group makes
 * room. 20 viewers at one address, not 4 as on the Pi: a whole building has one address, and a page that is pushed out here hears nothing.
 */
export const MOST = { tv: { all: 40, group: 2 }, page: { all: 60, group: 12 }, viewer: { all: 40, group: 20 } };
/** A client can ignore a close, and the engine keeps its socket until it answers (seen 2026-12-28). So many may be held, closed ones included, before nobody of that kind or group gets a new one. */
export const held = (most) => most * 3 + 10;
const TALKS_ON_MS = 10_000; // a line that still talks this long after it was closed ignores the close; before that, messages just cross
const QUIET_MS = 90_000; // a TV pings every 30 s: after three missed ones it has no power, or no internet
/** The events that go out as they are. Everything else becomes `changed`; what is in no list never carries content to anybody. */
export const MAY_HEAR = {
  tv: ['countdown-start', 'countdown-end', 'freeze-update', 'screen-command', 'kiosk-reload', 'video-link-update', 'occasion-moment', 'rss-update', 'google-photos-update'],
  page: ['screen-command', 'screen-slide', 'history'],
  viewer: ['screen-command', 'screen-slide'],
};
/** Of no use to a page that is not the TV, and not in the content either. */
const TV_ONLY = ['kiosk-reload', 'rss-update'];
const MAX_BYTES = 64 * 1024; // a bigger event becomes `changed`
const SEEN_MS = 5 * 60_000; // "TV last seen" is written at most this often
const SEEN_MOST = 60;
const idOf = (tv) => String(tv).split(':')[0];
/** Close codes: 4001 not allowed (any more), 4003 said something a page never says, 4008 made room for a newer one. The page (src/shared/liveLine.js) reads them. */
export const CLOSE = { notAllowed: 4001, unwanted: 4003, room: 4008 };

/** What a line of this kind gets of an event: the event itself, `changed`, or nothing. */
export function heard(kind, to, type, data) {
  if (to === 'previews' ? kind === 'tv' : to === 'screens' && kind !== 'tv' && TV_ONLY.includes(type)) return null;
  if (type === 'history') return kind === 'page' ? 'event' : null;
  if (kind === 'viewer' && type === 'screen-command' && data?.action !== 'blank') return null; // the remote control of the TV is the admin's business
  return MAY_HEAR[kind]?.includes(type) ? 'event' : 'changed';
}

export class Lines {
  #ctx; #o; #queue = []; #news = false; #check = false; #chain = Promise.resolve();
  /** @param {{ stillGood(grants: object[]): Promise<boolean[]>, busy(): boolean, cut(): void, now(): number, log(e: Error): void, seen: { read(): Record<string, number>, write(all: Record<string, number>): void } }} o */
  constructor(ctx, o) {
    this.#ctx = ctx; this.#o = o;
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, 'pong'));
  }

  #held(kind) { return this.#ctx.getWebSockets(kind).map((ws) => ({ ws, ...ws.deserializeAttachment() })); }
  #open(kind) { return this.#held(kind).filter((l) => l.ws.readyState === 1 && !l.shut); }
  /** When a line last proved that somebody is there: its opening, or its last ping (the engine notes that without waking the school). */
  #heard(l) { return Math.max(l.at, this.#ctx.getWebSocketAutoResponseTimestamp(l.ws)?.getTime() ?? 0); }
  #tvs() { const now = this.#o.now(); return this.#open('tv').filter((l) => now - this.#heard(l) < QUIET_MS); }
  count(kind) { return (kind === 'tv' ? this.#tvs() : this.#open(kind)).length; }

  /** Too many sockets that nobody lets go of: no new line, and all of them are cut off. */
  full({ kind, group }) {
    const all = this.#held(kind);
    const full = all.length >= held(MOST[kind].all) || all.filter((l) => l.grant.group === group).length >= held(MOST[kind].group);
    if (full) this.#o.cut();
    return full;
  }
  /** `grant` and `first` come from the app (src/server/lineGate.js take). */
  accept(ws, { grant, first }) {
    const { kind, group } = grant; const at = this.#o.now();
    const room = (list, most) => {
      const size = {}; for (const l of list) size[l.grant.group] = (size[l.grant.group] ?? 0) + 1;
      for (const l of list.sort((a, b) => size[b.grant.group] - size[a.grant.group] || a.at - b.at).slice(0, Math.max(0, list.length - most + 1))) this.#close(l.ws, CLOSE.room);
    };
    room(this.#open(kind).filter((l) => l.grant.group === group), MOST[kind].group);
    room(this.#open(kind), MOST[kind].all);
    this.#ctx.acceptWebSocket(ws, [kind]);
    ws.serializeAttachment({ grant, at });
    if (kind === 'tv') this.#seen(grant.tv, at);
    for (const m of [{ type: 'connected', data: { build: BUILD } }, ...first]) ws.send(JSON.stringify(m));
    this.#check = true; // somebody may have been signed out between the gate and here
  }
  /** `bye` first: when a line is closed from outside its own message, the engine keeps the connection half open, and the page's close event comes seconds late (measured 2026-12-28). */
  #close(ws, code) { try { ws.serializeAttachment({ ...ws.deserializeAttachment(), shut: this.#o.now() }); ws.send(JSON.stringify({ type: 'bye', data: { code } })); ws.close(code, ''); } catch { /* already closed */ } }
  /** A page only ever says "ping". Anything else, however small or big, ends the line: every message would wake the school. One that ignores that too is cut off. */
  unwanted(ws) { const { shut } = ws.deserializeAttachment(); if (!shut) this.#close(ws, CLOSE.unwanted); else if (this.#o.now() - shut > TALKS_ON_MS) this.#o.cut(); }
  closed(ws) {
    const l = { ws, ...ws.deserializeAttachment() };
    if (l.grant?.kind === 'tv') this.#seen(l.grant.tv, this.#heard(l));
    try { ws.close(1000, ''); } catch { /* already closed */ }
  }

  // ── When a TV was last here ──
  // A TV is known by the first part of its key: another TV in the same place goes on with its line in the list.
  #seen(tv, at) {
    const id = idOf(tv); const all = this.#o.seen.read(); const was = all[id];
    if (was !== undefined && at - was < SEEN_MS && was <= this.#o.now()) return;
    this.#o.seen.write(Object.fromEntries(Object.entries({ ...all, [id]: at }).sort((a, b) => b[1] - a[1]).slice(0, SEEN_MOST)));
  }
  tvSeenAll() { const all = { ...this.#o.seen.read() }; for (const l of this.#open('tv')) all[idOf(l.grant.tv)] = Math.max(all[idOf(l.grant.tv)] ?? 0, this.#heard(l)); return all; }
  tvSeen() { return Math.max(0, ...Object.values(this.tvSeenAll())) || null; }
  tvKeys() { return [...new Set(this.#tvs().map((l) => l.grant.tv))]; }
  tvSince() { const all = this.#tvs(); return all.length ? Math.min(...all.map((l) => l.at)) : null; }

  // ── Is a TV really painting? ──
  // Its last note (every five minutes, src/shared/kioskAlive.js) stands on its own line: a nap keeps it, nothing is written to the database, and with the line it is gone.
  tvNote(key, note) { for (const l of this.#open('tv')) if (l.grant.tv === key) { const { ws, ...kept } = l; ws.serializeAttachment({ ...kept, note }); } }
  tvNotes() { const out = {}; for (const { grant, at, note } of this.#tvs()) { const id = idOf(grant.tv); const o = out[id]; out[id] = { since: Math.min(o?.since ?? at, at), note: (o?.note?.at ?? 0) > (note?.at ?? 0) ? o.note : note ?? null }; } return out; }

  // ── Sending ──
  forApp() { return { tvNote: (key, note) => this.tvNote(key, note), tvNotes: () => this.tvNotes(), tell: (...a) => this.tell(...a), count: (k) => this.count(k), tvSince: () => this.tvSince(), tvSeen: () => this.tvSeen(), tvKeys: () => this.tvKeys(), tvSeenAll: () => this.tvSeenAll() }; }
  /** to: 'screens' (the TV; other pages only learn that something changed), 'all', 'previews' (never the TV): the three broadcasts of src/server/sse.js. */
  tell(to, type, data) { if (this.count()) { this.#queue.push({ to, type, data, json: JSON.stringify({ type, data }) }); this.#soon(); } }
  /** Something that a page shows was saved. */
  news() { this.#news = true; this.#soon(); }
  /** A login, or the live view, was changed: whoever may not listen any more loses the line now. */
  checkAll() { this.#check = true; this.#soon(); }
  /** In the middle of a request it waits for the end of that request: everything is saved by then, and ten changes are one message. */
  #soon() { if (!this.#o.busy()) this.#ctx.waitUntil(this.flush()); }
  flush() { this.#chain = this.#chain.then(() => this.#flush()).catch((e) => this.#o.log(e)); return this.#chain; }

  async #flush() {
    if (!this.#queue.length && !this.#news && !this.#check) return;
    const queue = this.#queue; const news = this.#news;
    this.#queue = []; this.#news = false; this.#check = false;
    const all = this.#open();
    if (!all.length) return;
    let good;
    try { good = await this.#o.stillGood(all.map((l) => l.grant)); } catch (e) { this.#news ||= news; this.#check = true; throw e; } // nothing is sent; asked again next time
    all.forEach(({ ws, grant: { kind, tv } }, i) => {
      if (good[i] !== true) return this.#close(ws, CLOSE.notAllowed);
      let changed = news;
      const say = (json) => { try { ws.send(json); } catch { /* closed meanwhile */ } };
      for (const { to, type, data, json } of queue) {
        if (data?.only && kind === 'tv' && idOf(tv) !== data.only) continue; // meant for one TV
        const how = heard(kind, to, type, data);
        if (how === 'event' && json.length <= MAX_BYTES) say(json); else if (how) changed = true;
      }
      if (changed) say('{"type":"changed","data":{}}');
    });
  }
}
