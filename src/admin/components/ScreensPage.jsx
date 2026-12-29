import React, { useCallback, useEffect, useRef, useState } from 'react';
import { colors, adminFonts, buttonPrimary, buttonSecondary } from '../styles/admin-tokens.js';
import { opsApi } from '../api/ops.js';
import { notify } from '../hooks/useAdminState.js';
import usePolled from '../hooks/usePolled.js';
import { tvWords } from '../../shared/cloudHealth.js';
import { hasLine } from '../../shared/liveLine.js';
import { ago } from '../../shared/health.js';
import { cleanCode, showCode, CODE_LENGTH, CONNECT_HASH } from '../../shared/screenCode.js';
import { Page, Field, Hint, fieldStyle } from './look/kit.jsx';
import { ConfirmDialog } from './ui.jsx';
import Sheet from './ui/Sheet.jsx';

/**
 * Look & Settings > Screens: every TV that shows this school. A new TV shows a QR code; scanning it opens this page with the code after the #.
 * The person names the screen and taps the two words they see on the TV: that tap is the proof that they are looking at the right one.
 */
const big = { minHeight: '52px', fontSize: '16px', width: '100%' };
const NAMES = ['Hallway', 'Dining room', 'Lobby', 'Office'];

function takeCode() {
  const m = CONNECT_HASH.exec(window.location.hash); if (!m) return null;
  window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  return cleanCode(m[1]);
}

function ConnectSheet({ start, onClose, onChanged, names }) {
  const { code: given = '', place = null } = start;
  const [step, setStep] = useState('code');
  const [code, setCode] = useState(given);
  const [words, setWords] = useState([]);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);

  const ask = useCallback(async (raw) => {
    const clean = cleanCode(raw);
    if (!clean) { setError(`The code on the TV has ${CODE_LENGTH} letters and numbers.`); return; }
    setBusy(true); setError('');
    try { const r = await opsApi.lookScreen(clean); if (here.current) { setCode(clean); setWords(r.words); setStep(place ? 'words' : 'name'); } } catch (e) { if (here.current) setError(e.message); }
    if (here.current) setBusy(false);
  }, [place]);
  useEffect(() => { if (given) ask(given); }, [given, ask]);

  const again = (message) => { setStep('code'); setCode(''); setWords([]); setError(message); };
  const nameDone = (e) => {
    e.preventDefault(); const n = name.trim();
    if (!n) return setError('Give the screen a name, for example Hallway.');
    if (names.some((x) => x.toLowerCase() === n.toLowerCase())) return setError('Another screen already has this name.');
    setError(''); return setStep('words');
  };
  const connect = async (pair) => {
    setBusy(true); setError('');
    try {
      const { id } = await opsApi.connectScreen({ code, words: pair, ...(place ? { id: place.id } : { name: name.trim() }) });
      if (here.current) setStep('wait');
      for (let i = 0; i < 20 && here.current; i++) { // the TV hands in its ticket: a second or two
        await new Promise((f) => { setTimeout(f, 1500); });
        const s = (await opsApi.screens().catch(() => null))?.screens.find((x) => x.id === id);
        if (s?.connected && s.online) { onChanged(); if (here.current) setStep('done'); return; }
      }
      onChanged();
      if (here.current) setStep('quiet');
    } catch (e) { if (here.current) again(e.message); }
    if (here.current) setBusy(false);
  };

  const title = { code: place ? `Another TV for ${place.name}` : 'Connect a screen', name: 'What is this screen called?', words: 'Which words are on the TV?', wait: 'Connecting…', done: 'Connected', quiet: 'Not on yet' }[step];
  return (
    <Sheet open onClose={onClose} title={title}>
      <div data-testid="connect-sheet" data-step={step} style={{ display: 'grid', gap: '14px', fontFamily: adminFonts.englishBody, color: colors.text }}>
        {step === 'code' && (
          <form onSubmit={(e) => { e.preventDefault(); ask(code); }} style={{ display: 'grid', gap: '12px' }}>
            <Field label="The code on the TV" htmlFor="tt-screen-code" hint="A new TV shows a square and a code. Scan the square with your phone's camera, or type the code here." style={{ marginTop: 0 }}>
              <input id="tt-screen-code" data-testid="screen-code" autoFocus autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={12} value={code} placeholder="ABCD EFGH"
                onChange={(e) => { setError(''); const v = e.target.value.toUpperCase(); const c = cleanCode(v); setCode(c ? showCode(c) : v); }}
                style={{ ...fieldStyle, width: '100%', minHeight: '60px', fontSize: '26px', fontWeight: 700, letterSpacing: '.08em', textAlign: 'center' }} />
            </Field>
            <button type="submit" disabled={busy} style={{ ...buttonPrimary, ...big, opacity: busy ? 0.6 : 1 }}>{busy ? 'Looking for the TV…' : 'Next'}</button>
          </form>
        )}
        {step === 'name' && (
          <form onSubmit={nameDone} style={{ display: 'grid', gap: '12px' }}>
            <Field htmlFor="tt-screen-name" label="Name" hint="Where it hangs. You see this name here, it is not shown on the TV." style={{ marginTop: 0 }}>
              <input id="tt-screen-name" data-testid="screen-name" autoFocus maxLength={40} value={name} placeholder="Hallway" onChange={(e) => { setError(''); setName(e.target.value); }} style={{ ...fieldStyle, width: '100%' }} />
            </Field>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {NAMES.filter((n) => !names.some((x) => x.toLowerCase() === n.toLowerCase())).map((n) => <button key={n} type="button" onClick={() => { setError(''); setName(n); }} style={{ ...buttonSecondary, minHeight: '44px' }}>{n}</button>)}
            </div>
            <button type="submit" style={{ ...buttonPrimary, ...big }}>Next</button>
          </form>
        )}
        {step === 'words' && (
          <>
            <p style={{ margin: 0, fontSize: '15px', lineHeight: 1.5 }}>Look at the TV and tap the same two words. No TV in front of you? Then somebody sent you this code: close this.</p>
            {words.map((w) => <button key={w} type="button" data-testid="screen-words" disabled={busy} onClick={() => connect(w)} style={{ ...buttonSecondary, ...big, minHeight: '60px', fontSize: '20px', fontWeight: 700, opacity: busy ? 0.6 : 1 }}>{w}</button>)}
            <button type="button" disabled={busy} onClick={onClose} style={{ ...buttonSecondary, ...big, border: 'none', background: 'transparent' }}>None of these</button>
          </>
        )}
        {step === 'wait' && <p role="status" style={{ margin: 0, fontSize: '15px' }}>The TV is opening your screen. This takes a few seconds.</p>}
        {step === 'done' && <><p role="status" data-testid="screen-done" style={{ margin: 0, fontSize: '16px', lineHeight: 1.5 }}><b>{place ? place.name : name.trim()}</b> now shows your screen. It comes back by itself after a power cut.</p><button type="button" onClick={onClose} style={{ ...buttonPrimary, ...big }}>Done</button></>}
        {step === 'quiet' && <><p role="status" style={{ margin: 0, fontSize: '15px', lineHeight: 1.5 }}>The TV did not come on yet. If it still shows a code, start again with that one.</p><button type="button" onClick={() => again('')} style={{ ...buttonPrimary, ...big }}>Start again</button></>}
        {error && <p role="alert" data-testid="screen-error" style={{ margin: 0, color: colors.danger, fontSize: '14px', lineHeight: 1.45 }}>{error}</p>}
      </div>
    </Sheet>
  );
}

function ScreenRow({ s, canConnect, siteName, onRename, onReplace, onRemove, onReload }) {
  const [edit, setEdit] = useState(null);
  const seen = s.lastSeenAt ? Date.now() - Date.parse(s.lastSeenAt) : null;
  const state = !s.connected ? 'Waiting for the TV' : hasLine() ? tvWords(s, Date.now()) : s.online ? 'On' : seen != null ? `Off · last seen ${ago(seen)}` : 'Off';
  const save = async (e) => { e.preventDefault(); if (await onRename(s, edit)) setEdit(null); };
  return (
    <section data-testid="screen-row" data-online={s.online ? 'true' : 'false'} style={{ background: colors.card, borderRadius: 'var(--r-lg)', boxShadow: 'var(--e1)', border: `1px solid ${colors.line}`, padding: '16px', display: 'grid', gap: '12px' }}>
      {edit === null ? (
        <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
          <span aria-hidden style={{ width: 12, height: 12, borderRadius: '50%', flex: 'none', background: s.online ? colors.success : colors.muted }} />
          <span style={{ minWidth: 0 }}>
            <span style={{ display: 'block', fontSize: '17px', fontWeight: 700, overflowWrap: 'anywhere' }}>{s.name || siteName || 'The screen'}</span>
            <span style={{ display: 'block', fontSize: '13px', color: colors.dim }}>{state}{s.by ? ` · connected by ${s.by}` : ''}</span>
          </span>
        </div>
      ) : (
        <form onSubmit={save} style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <input aria-label="Name of the screen" autoFocus maxLength={40} value={edit} onChange={(e) => setEdit(e.target.value)} style={{ ...fieldStyle, flex: '1 1 160px' }} />
          <button type="submit" style={{ ...buttonPrimary, minHeight: '44px' }}>Save</button>
          <button type="button" onClick={() => setEdit(null)} style={{ ...buttonSecondary, minHeight: '44px' }}>Cancel</button>
        </form>
      )}
      {canConnect && edit === null && (
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {onReload && s.online && <button type="button" data-testid="screen-reload" onClick={() => onReload(s)} style={{ ...buttonSecondary, minHeight: '44px' }}>Load the TV page again</button>}
          <button type="button" onClick={() => setEdit(s.name)} style={{ ...buttonSecondary, minHeight: '44px' }}>Rename</button>
          <button type="button" onClick={() => onReplace(s)} style={{ ...buttonSecondary, minHeight: '44px' }}>Use another TV</button>
          <button type="button" data-testid="screen-remove" onClick={() => onRemove(s)} style={{ ...buttonSecondary, minHeight: '44px', color: colors.danger }}>Disconnect</button>
        </div>
      )}
    </section>
  );
}

export default function ScreensPage({ siteName }) {
  const { data, error, reload } = usePolled(opsApi.screens, 15000);
  const [sheet, setSheet] = useState(null);
  const [remove, setRemove] = useState(null);
  // Also when the page is open already and a code is scanned: only the part after the # changes then.
  useEffect(() => { const look = () => { const code = takeCode(); if (code) setSheet({ code, key: code }); }; look(); window.addEventListener('hashchange', look); return () => window.removeEventListener('hashchange', look); }, []);
  const close = useCallback(() => { setSheet(null); reload(); }, [reload]);
  const screens = data?.screens || [];
  const act = async (f, ok) => { try { await f(); notify(ok, 'success'); reload(); return true; } catch (e) { notify(e.message, 'error'); return false; } };

  return (
    <Page intro="Every TV that shows your screen.">
      {error && !data && <p role="alert" style={{ margin: 0, color: colors.danger, fontSize: '14px' }}>{error}</p>}
      {data?.canConnect && (
        <button type="button" data-testid="connect-screen" onClick={() => setSheet({ key: 'typed' })} style={{ ...buttonPrimary, ...big }}>Connect a screen</button>
      )}
      {data && !screens.length && (
        <section data-testid="no-screens" style={{ background: colors.sunken, borderRadius: 'var(--r-lg)', padding: '18px', fontSize: '15px', lineHeight: 1.6 }}>
          <b>No screen yet.</b> Plug in the stick, or open <b style={{ overflowWrap: 'anywhere' }}>{window.location.host}/tv</b> in the browser of any TV. It shows a square: scan it with your phone.
        </section>
      )}
      {screens.map((s) => (
        <ScreenRow key={s.id} s={s} canConnect={data.canConnect} siteName={siteName} onRemove={setRemove}
          onReload={data.canReload ? (x) => act(() => opsApi.restartScreen('page', x.id), `${x.name} is loading its page again`) : null}
          onRename={(x, name) => act(() => opsApi.renameScreen(x.id, name), 'Renamed')} onReplace={(x) => setSheet({ place: x, key: x.id })} />
      ))}
      {data && !data.canConnect && <Hint>This school runs on its own computer, which shows one screen. With the cloud version you can connect as many TVs as you like from your phone.</Hint>}
      {data?.canConnect && screens.length > 1 && <Hint>All screens show the same for now.</Hint>}
      {sheet && <ConnectSheet key={sheet.key} start={sheet} names={screens.map((s) => s.name)} onClose={close} onChanged={reload} />}
      {remove && (
        <ConfirmDialog title={`Disconnect ${remove.name}?`} confirmLabel="Disconnect" message="The TV stops showing your screen at once and goes back to the welcome page. You can connect it again any time."
          onCancel={() => setRemove(null)} onConfirm={() => { const x = remove; setRemove(null); act(() => opsApi.removeScreen(x.id), 'Disconnected'); }} />
      )}
    </Page>
  );
}
