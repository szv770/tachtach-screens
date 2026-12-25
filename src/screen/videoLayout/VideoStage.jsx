import React, { useEffect, useMemo, useRef } from 'react';
import { playerSrc } from '../../shared/videoLayout.js';
import { F } from '../design/ui.jsx';

/**
 * The video itself. `mode` (src/shared/videoLayout.js playerMode): play | mute | pause | stop.
 * The frame is never moved, re-keyed or re-parented while it plays: that would load the stream again.
 *  - youtube: YouTube's own player page, driven by its postMessage commands (really muted / paused)
 *  - file:    a plain <video>
 *  - page:    any other player (JEM). Nothing can be sent to it, so 'stop' takes it off the page and it loads again after.
 */
const YT = 'https://www.youtube-nocookie.com';
const FILL = { position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0, background: '#000', pointerEvents: 'none' };

function YouTube({ src, mode, onFail }) {
  const ref = useRef(null); const ready = useRef(false);
  const modeRef = useRef(mode); modeRef.current = mode;
  const say = (func, args = []) => ref.current?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args }), YT);
  const apply = () => {
    const m = modeRef.current;
    if (m === 'pause' || m === 'stop') { say('mute'); say('pauseVideo'); return; }
    say(m === 'mute' ? 'mute' : 'unMute'); say('playVideo');
  };
  useEffect(() => {
    const on = (e) => {
      if (e.origin !== YT || e.source !== ref.current?.contentWindow) return;
      let d; try { d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch { return; }
      if (d?.event === 'onReady') { ready.current = true; apply(); }
      if (d?.event === 'onError') onFail?.();
    };
    window.addEventListener('message', on);
    // the player only talks once it is asked; ask until it answers
    const id = setInterval(() => { if (ready.current) clearInterval(id); else ref.current?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 'tt' }), YT); }, 1000);
    return () => { window.removeEventListener('message', on); clearInterval(id); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { apply(); }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps
  // YouTube refuses a player that sends no referrer, so this one frame says which site it is on (http://localhost:3000)
  return <iframe ref={ref} title="Video" src={src} allow="autoplay; encrypted-media" referrerPolicy="strict-origin-when-cross-origin" style={FILL} />;
}

function File({ src, mode, onFail }) {
  const ref = useRef(null);
  useEffect(() => {
    const v = ref.current; if (!v) return;
    v.muted = mode !== 'play';
    if (mode === 'play' || mode === 'mute') v.play?.().catch(() => {}); else v.pause();
  }, [mode]);
  return <video ref={ref} src={src} autoPlay loop playsInline muted={mode !== 'play'} onError={onFail} style={{ ...FILL, objectFit: 'contain' }} />;
}

export default function VideoStage({ link, mode, nonce, real, onFail }) {
  const src = useMemo(() => playerSrc(link, window.location.origin), [link]);
  let body;
  if (!real) {
    body = (
      <div data-video-placeholder="" style={{ position: 'absolute', inset: 0, display: 'grid', placeContent: 'center', justifyItems: 'center', gap: 22, background: '#0b0a08', color: '#efe9da' }}>
        <svg width="130" height="130" viewBox="0 0 100 100" aria-hidden><circle cx="50" cy="50" r="45" fill="none" stroke="currentColor" strokeWidth="4" /><path d="M41 32V68L69 50Z" fill="currentColor" /></svg>
        <div style={{ fontFamily: F.en, fontSize: 32, fontWeight: 650 }}>The video plays here on the TV</div>
      </div>
    );
  } else if (mode === 'stop' || !link) body = null;
  else if (link.kind === 'youtube') body = <YouTube key={`y${nonce}`} src={src} mode={mode} onFail={onFail} />;
  else if (link.kind === 'file') body = <File key={`f${nonce}`} src={src} mode={mode} onFail={onFail} />;
  else body = <iframe key={`p${nonce}`} title="Video" src={src} sandbox="allow-scripts allow-same-origin allow-forms allow-presentation" allow="autoplay; encrypted-media; fullscreen" style={FILL} />;
  return <div data-video={mode} style={{ position: 'absolute', inset: 0, background: '#000', overflow: 'hidden' }}>{body}</div>;
}
