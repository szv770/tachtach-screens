import React, { useEffect, useRef, useState } from 'react';

/**
 * 'Sign in on the TV' (admin > Layout > Video link). The video's own site, full size and usable with a keyboard and mouse on
 * the TV's computer, INSIDE this page: a login made here is kept by the browser for exactly this place, so the video frame is
 * signed in afterwards, also after a restart (if the site remembers people). What is typed goes straight to that site.
 * 'Open in its own window' is for sites whose sign-in refuses to run in a frame. Closes by itself after 20 minutes.
 * Real pixels, outside ScreenScaler: this is a tool for the person at the keyboard, not a page for the hall.
 */
const LIMIT_MS = 20 * 60000;
const btn = { font: '600 18px var(--f-en, sans-serif)', minHeight: 48, padding: '0 20px', borderRadius: 10, border: '1px solid #6b6455', background: '#2a261e', color: '#f3ead2', cursor: 'pointer' };

export default function VideoSignIn({ onDone }) {
  const [url, setUrl] = useState(null);
  const [n, setN] = useState(0);
  const done = useRef(onDone); done.current = onDone;
  useEffect(() => {
    fetch('/api/screen/video-link').then((r) => (r.ok ? r.json() : null)).then((j) => setUrl(j?.url || '')).catch(() => setUrl(''));
    const id = setTimeout(() => done.current(), LIMIT_MS);
    return () => clearTimeout(id);
  }, []);
  return (
    <div data-video-signin="" style={{ position: 'fixed', inset: 0, zIndex: 10000, direction: 'ltr', background: '#14110a', color: '#f3ead2', display: 'flex', flexDirection: 'column', fontFamily: 'sans-serif' }}>
      <div style={{ flex: 'none', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, padding: '10px 16px' }}>
        <span style={{ flex: 1, minWidth: 260, fontSize: 20, fontWeight: 600 }}>Sign in to the video below. When it plays, press Done.<span style={{ display: 'block', fontSize: 15, fontWeight: 400, opacity: 0.8 }}>Signed in, but it asks again? This site does not keep logins inside another page. Ask them for an embed link or a code for this screen.</span></span>
        <button type="button" style={btn} onClick={() => setN((x) => x + 1)}>Reload</button>
        {url && <button type="button" style={btn} onClick={() => window.open(url, '_blank', 'popup,noopener,width=1200,height=800')}>Open in its own window</button>}
        <button type="button" style={{ ...btn, background: '#d4a84b', color: '#14110a', borderColor: '#d4a84b' }} onClick={() => done.current()}>Done</button>
      </div>
      {url ? (
        <iframe key={n} title="Video sign in" src={url} sandbox="allow-scripts allow-same-origin allow-forms allow-presentation allow-popups allow-popups-to-escape-sandbox allow-modals allow-storage-access-by-user-activation"
          allow="autoplay; encrypted-media; fullscreen; storage-access; publickey-credentials-get" style={{ flex: 1, width: '100%', border: 0, background: '#fff' }} />
      ) : <div style={{ margin: 'auto', fontSize: 22 }}>{url === null ? 'Opening…' : 'No video link is saved yet.'}</div>}
    </div>
  );
}
