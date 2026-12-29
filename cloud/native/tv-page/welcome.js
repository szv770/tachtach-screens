/**
 * What a TV shows that belongs to no school yet (/tv). It gets a code from the lobby (src/lobby.mjs), shows it, and waits. When somebody
 * connected it, it hands its one-time ticket to the school, which gives this browser its own pass, and opens the screen.
 */
import { create } from 'qrcode/lib/core/qrcode.js';
import { showCode } from '../../../src/shared/screenCode.js';

const $ = (id) => document.getElementById(id);
const HOST = /^[a-z0-9.-]{1,253}(:\d{1,5})?$/;
const TICKET = /^#join=([0-9a-f]{16}\.[A-Za-z0-9_-]{43})$/;
const PING = 30_000; const PONG = 10_000; const EARLY = 40_000; // a new code comes this long before the old one ends
let ws = null; let tries = 0; let again = null; let beat = null; let renew = null;

const state = (s, note = '') => { document.body.dataset.state = s; $('note').textContent = note; };

function qr(text) {
  const { modules: m } = create(text, { errorCorrectionLevel: 'M' }); let d = '';
  for (let y = 0; y < m.size; y++) for (let x = 0; x < m.size; x++) if (m.get(y, x)) d += `M${x} ${y}h1v1h-1z`;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', `0 0 ${m.size} ${m.size}`); svg.setAttribute('shape-rendering', 'crispEdges');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d); p.setAttribute('fill', '#12141b'); svg.append(p);
  $('qr').replaceChildren(svg);
}

async function join(ticket) {
  state('wait', 'Connected. Opening the screen…');
  const proof = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24)))).replace(/\+/g, '-').replace(/\//g, '_'); const until = Date.now() + 4 * 60_000;
  for (let i = 0; Date.now() < until; i++) { // the ticket is good for minutes: a hiccup of the internet does not lose it
    try {
      const r = await fetch('/tv/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ticket, proof }), signal: AbortSignal.timeout?.(15_000) });
      if (r.ok) { location.replace('/screen'); return; }
      if (r.status === 404) break;
    } catch { /* no internet for a moment */ }
    await new Promise((f) => setTimeout(f, Math.min(15_000, 1500 * (i + 1))));
  }
  connect();
}

function drop() { clearTimeout(beat); clearTimeout(renew); const old = ws; ws = null; if (old) { old.onopen = old.onmessage = old.onclose = null; try { old.close(); } catch { /* never opened */ } } }
function retry(ms) { drop(); clearTimeout(again); again = setTimeout(connect, ms ?? Math.min(60_000, 2000 * 2 ** Math.min(tries++, 5)) * (0.7 + Math.random() * 0.6)); }
function ping() {
  beat = setTimeout(() => { try { ws.send('ping'); } catch { /* the next line notices */ } beat = setTimeout(() => { state('wait', 'No internet right now. It goes on by itself.'); retry(); }, PONG); }, PING);
}
function connect() {
  drop(); clearTimeout(again);
  let mine; try { mine = new WebSocket(`wss://${location.host}/tv-line`); } catch { return retry(); }
  ws = mine;
  beat = setTimeout(() => { if (mine === ws) { state('wait', 'No connection right now. It goes on by itself.'); retry(); } }, 15_000); // a socket that hangs while it opens tells nobody
  mine.onclose = () => { if (mine !== ws) return; state('wait', 'No connection right now. It goes on by itself.'); retry(); };
  mine.onmessage = (e) => {
    if (mine !== ws) return;
    if (e.data === 'pong') { clearTimeout(beat); ping(); return; }
    let m; try { m = JSON.parse(e.data); } catch { return; }
    if (m.type === 'code') {
      tries = 0; clearTimeout(beat); ping();
      qr(`https://${location.host}/connect#connect=${m.code}`);
      $('code').textContent = showCode(m.code); $('words').textContent = m.words; $('where').textContent = `${location.host}/connect`;
      state('ready');
      clearTimeout(renew); renew = setTimeout(connect, m.ms - EARLY);
    } else if (m.type === 'again') { state('wait', 'Getting a new code…'); retry(500); }
    else if (m.type === 'go' && HOST.test(m.host) && TICKET.test(`#join=${m.ticket}`)) {
      drop();
      if (m.host === location.host) join(m.ticket); else location.replace(`https://${m.host}/tv#join=${m.ticket}`);
    }
  };
}

/** This page only shows without a pass: whatever a school left on this TV for days without internet (../tv-sw/sw.js) goes now. */
async function clean() {
  try {
    for (const r of await navigator.serviceWorker.getRegistrations()) if (['/screen', '/tv'].includes(new URL(r.scope).pathname)) await r.unregister();
    for (const n of await caches.keys()) if (n.startsWith('tt-tv-')) await caches.delete(n);
  } catch { /* a browser without them kept nothing */ }
}
clean();

const given = TICKET.exec(location.hash);
if (location.hash) history.replaceState(null, '', location.pathname);
if (given) join(given[1]); else connect();
