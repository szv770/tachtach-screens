/**
 * The live lines of one school: WebSockets the engine keeps open while the school sleeps. What a line is, whose it is and since when
 * is written on the socket itself (serializeAttachment), so it survives a nap; whether it may still listen is asked again before every
 * message. Nothing here keeps a timer, and "ping" is answered by the engine without waking anybody.
 *
 * A message is { type, data }. `changed` carries nothing: the page asks for the content itself, through its own gate, so a line never
 * holds more than what /api/state would give that visitor. Only what the content can not say travels as it is (MAY_HEAR).
 */
const PING = 'ping';
/** Kind of line -> how many there may be, and how many of one group (one person, one address, one TV). The oldest makes room, as on the Pi (src/server/sse.js). */
export const MOST = { tv: { all: 20, group: 2 }, page: { all: 60, group: 12 }, viewer: { all: 40, group: 4 } };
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
  /** @param {{ stillGood(grants: object[]): Promise<boolean[]>, busy(): boolean, now(): number, log(e: Error): void, seen: { read(): number | null, write(ms: number): void } }} o */
  constructor(ctx, o) {
    this.#ctx = ctx; this.#o = o;
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, 'pong'));
  }

  #open(kind) { return this.#ctx.getWebSockets(kind).filter((ws) => ws.readyState === 1).map((ws) => ({ ws, ...ws.deserializeAttachment() })); }
  count(kind) { return this.#open(kind).length; }

  /** `grant` and `first` come from the app (src/server/lineGate.js take). */
  accept(ws, { grant, first }) {
    const { kind, group } = grant; const at = this.#o.now();
    const room = (list, most) => { for (const l of list.sort((a, b) => a.at - b.at).slice(0, Math.max(0, list.length - most + 1))) this.#close(l.ws, CLOSE.room); };
    room(this.#open(kind).filter((l) => l.grant.group === group), MOST[kind].group);
    room(this.#open(kind), MOST[kind].all);
    this.#ctx.acceptWebSocket(ws, [kind]);
    ws.serializeAttachment({ grant, at });
    if (kind === 'tv') this.#seen();
    for (const m of [{ type: 'connected', data: {} }, ...first]) ws.send(JSON.stringify(m));
    this.#check = true; // somebody may have been signed out between the gate and here
  }
  /** `bye` first: when a line is closed from outside its own message, the engine keeps the connection half open, and the page's close event comes seconds late (measured 2026-12-28). */
  #close(ws, code) { try { ws.send(JSON.stringify({ type: 'bye', data: { code } })); ws.close(code, ''); } catch { /* already closed */ } }
  /** A page only ever says "ping". Anything else, however small or big, ends the line: every message would wake the school. */
  unwanted(ws) { this.#close(ws, CLOSE.unwanted); }
  closed(ws) {
    if (ws.deserializeAttachment()?.grant.kind === 'tv') this.#seen();
    try { ws.close(1000, ''); } catch { /* already closed */ }
  }

  // ── When a TV was last here ──
  #seen() { const now = this.#o.now(); const was = this.#o.seen.read(); if (was === null || now - was >= SEEN_MS || was > now) this.#o.seen.write(now); }
  tvSeen() { return this.count('tv') ? this.#o.now() : this.#o.seen.read(); }
  tvSince() { const all = this.#open('tv'); return all.length ? Math.min(...all.map((l) => l.at)) : null; }

  // ── Sending ──
  forApp() { return { tell: (...a) => this.tell(...a), count: (k) => this.count(k), tvSince: () => this.tvSince(), tvSeen: () => this.tvSeen() }; }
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
    all.forEach(({ ws, grant: { kind } }, i) => {
      if (good[i] !== true) return this.#close(ws, CLOSE.notAllowed);
      let changed = news;
      const say = (json) => { try { ws.send(json); } catch { /* closed meanwhile */ } };
      for (const { to, type, data, json } of queue) {
        const how = heard(kind, to, type, data);
        if (how === 'event' && json.length <= MAX_BYTES) say(json); else if (how) changed = true;
      }
      if (changed) say('{"type":"changed","data":{}}');
    });
  }
}
