/**
 * The lobby: a small object for TVs that belong to no school yet (there are a few, see lobbyOf). A TV that waits is one WebSocket; its code, its two words and its
 * age are written on that socket and nowhere else, so there is no list to clean up: gone TV, gone code. It knows no school data.
 *
 * TV -> { type: 'code', code, words }. A signed-in person names the code to their own school, which asks here: look (three pairs of words to
 * choose from), then claim (the right pair, the school's address and a one-time ticket) -> the TV gets { type: 'go', host, ticket }.
 * A code is good for one claim, right or wrong, and for ten minutes. The TV never sends anything but "ping", which the engine answers itself.
 */
import { DurableObject } from 'cloudflare:workers';
import { EASY_WORDS } from '../../../src/shared/easyWords.js';
import { CODE_CHARS, CODE_LENGTH, lobbyOf } from '../../../src/shared/screenCode.js';

export const CODE_MS = 10 * 60_000;
export const MOST = { all: 2000, address: 30 };
const QUIET_MS = 90_000; // the TV page pings every 30 s
const CUT_MS = 10 * 60_000;

const random = (n) => { const max = 2 ** 32 - (2 ** 32 % n); const a = new Uint32Array(1); do crypto.getRandomValues(a); while (a[0] >= max); return a[0] % n; };
const pick = (list) => list[random(list.length)];
const newCode = () => Array.from({ length: CODE_LENGTH }, () => pick(CODE_CHARS)).join('');
const newWords = () => { const a = pick(EASY_WORDS); let b; do b = pick(EASY_WORDS); while (b === a); return `${a} ${b}`; };
const no = (status) => new Response(null, { status, headers: { 'cache-control': 'no-store' } });

export class Lobby extends DurableObject {
  constructor(ctx, env) { super(ctx, env); ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')); }
  now() { return Date.now(); }

  #on(ws) { return ws.deserializeAttachment(); }
  #alive(ws) {
    const s = this.#on(ws); const now = this.now();
    if (ws.readyState !== 1 || s.done || now - s.at > CODE_MS) return false;
    return now - Math.max(s.at, this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0) < QUIET_MS;
  }
  #end(ws, message) {
    try { ws.serializeAttachment({ ...this.#on(ws), done: true }); if (message) ws.send(JSON.stringify(message)); ws.close(1000, ''); } catch { /* it is gone */ }
  }
  #find(code) { return this.ctx.getWebSockets(`code:${code}`).find((ws) => this.#alive(ws)) ?? null; }

  /** Only the front door calls this (front.mjs); `x-tt-address` is its own header. */
  async fetch(request) {
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') return no(404);
    const from = `from:${(request.headers.get('x-tt-address') ?? 'none').slice(0, 200)}`;
    const all = this.ctx.getWebSockets();
    // Whoever stayed longer than a code lives makes room (the TV page itself comes back for a new code before that).
    for (const ws of all) if (this.now() - this.#on(ws).at > CODE_MS && !this.#on(ws).done) this.#end(ws, { type: 'again' });
    if (all.length >= MOST.all) {
      // Sockets that ignore a close stay in the list for good; only a fresh start of this object ends them. The waiting TVs come back by themselves.
      // When that was is written down: a fresh start forgets everything else.
      if (all.some((ws) => this.#on(ws).done) && Math.abs(this.now() - ((await this.ctx.storage.get('cut')) ?? 0)) > CUT_MS) {
        await this.ctx.storage.put('cut', this.now()); await this.ctx.storage.sync(); this.ctx.abort('sockets that ignore a close');
      }
      return no(503);
    }
    // Too many from one address: the one that waits longest makes room. A refusal would let one phone keep a school's new TVs out for good, and
    // sockets that ignore a close must not count.
    const same = this.ctx.getWebSockets(from).filter((ws) => ws.readyState === 1 && !this.#on(ws).done).sort((a, b) => this.#on(a).at - this.#on(b).at);
    for (const ws of same.slice(0, Math.max(0, same.length - MOST.address + 1))) this.#end(ws, { type: 'again' });
    let code; do code = newCode(); while (lobbyOf(code) !== this.ctx.id.name || this.ctx.getWebSockets(`code:${code}`).length);
    const words = newWords();
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server, [`code:${code}`, from]);
    server.serializeAttachment({ at: this.now(), code, words });
    server.send(JSON.stringify({ type: 'code', code, words, ms: CODE_MS }));
    return new Response(null, { status: 101, webSocket: client });
  }
  webSocketMessage(ws) { this.#end(ws); }
  webSocketClose(ws) { this.#end(ws); }
  webSocketError(ws) { this.#end(ws); }

  // ── For a school (school.mjs), after it checked the person ──
  /** Three pairs of words, one of them right, the same three every time for one code: asking again must not give the right one away. */
  look(code) {
    const ws = this.#find(code); if (!ws) return null;
    const s = this.#on(ws);
    if (!s.choices) {
      const list = [s.words]; while (list.length < 3) { const w = newWords(); if (!w.split(' ').some((x) => list.join(' ').split(' ').includes(x))) list.push(w); }
      for (let i = 2; i > 0; i--) { const j = random(i + 1); [list[i], list[j]] = [list[j], list[i]]; }
      s.choices = list; ws.serializeAttachment(s);
    }
    return { words: s.choices };
  }
  /** 'ok' | 'words' (wrong ones: the code is used up) | 'gone'. */
  claim(code, { words, host, ticket }) {
    const ws = this.#find(code); if (!ws) return 'gone';
    if (words !== this.#on(ws).words) { this.#end(ws, { type: 'again' }); return 'words'; }
    this.#end(ws, { type: 'go', host, ticket });
    return 'ok';
  }
}
