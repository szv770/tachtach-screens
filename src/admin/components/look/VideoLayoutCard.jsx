import React, { useCallback, useEffect, useState } from 'react';
import Collapsible from '../ui/Collapsible.jsx';
import { apiFetch } from '../../hooks/useAdminState.js';
import { Field, Hint, Choices, SwitchRow, fieldStyle } from './kit.jsx';
import { NumberField, ConfirmDialog } from '../ui.jsx';
import { colors } from '../../styles/admin-tokens.js';
import { primaryBtn, secondaryBtn } from '../schedule/scheduleFields.jsx';
import { videoLayoutOptions, allowedPlaces, defaultPlace, VL_LIMITS } from '../../../shared/videoLayout.js';

const NAMES = {
  ZMANIM: 'Zmanim', LIMUDIM: 'Daily learning', HAYOM_YOM: 'Hayom Yom', PIRKEI_AVOS: 'Pirkei Avos', DAILY_QUOTE: 'Daily quote', DAILY_WORD: 'Daily Word', DAILY_STORY: 'Daily Story',
  DAILY_LETTER: 'Daily Letter', AVERAGES: 'Test averages', SHIURIM: 'Shiurim', SPEAKER: 'Guest speaker', OCCASION: 'Countdown', MENU: 'Menu', BIRTHDAYS: 'Birthdays', CHAZAN: 'Chazan',
  PARSHA_TIDBITS: 'Parsha', IMAGE_SLIDE: 'Pictures', PDF_SLIDE: 'PDFs', VIDEO_SLIDE: 'Your own videos', GOOGLE_PHOTOS_SLIDE: 'Photo albums', RSS_SLIDE: 'News feeds', WEATHER: 'Weather',
  MIVTZAH_LEADERBOARD: 'Mivtzah points', MIVTZAH_LIVE_EMBED: 'Mivtzah live page', WEB_PAGE: 'Web pages', SCHEDULE: 'Schedule', SHABBOS: 'Friday page', MOTZEI: 'Motzei Shabbos page',
};
const PLACE = { strip: 'Box under the video', big: 'Big, instead of the video', both: 'Both', off: 'Not in this layout' };
const KIND = { youtube: 'YouTube video', file: 'Video file', page: 'Web player' };
const RAILS = [{ value: 'quietday', label: 'Quiet day' }, { value: 'dayline', label: 'Day line' }, { value: 'quiet', label: 'Quiet' }];

/** Look & Settings > Layout: the second screen layout (big video + strip of boxes). Classic stays the default. */
export default function VideoLayoutCard({ settings, apply, slides = [], canLink }) {
  const o = videoLayoutOptions(settings);
  const save = (patch, msg) => apply({ videoLayout: patch }, msg);
  const [link, setLink] = useState(null);
  const [url, setUrl] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [trying, setTrying] = useState(false);
  const [ask, setAsk] = useState(null);
  const load = useCallback(() => apiFetch('/api/video-link').then(setLink).catch(() => setLink({ set: false })), []);
  useEffect(() => { load(); }, [load]);
  const call = async (method, path, body, ok) => {
    setBusy(true); setMsg('');
    try {
      const r = await apiFetch(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
      if (r?.set !== undefined) setLink(r);
      setUrl(''); setMsg(ok);
    } catch (e) { setMsg(e.message || 'That did not work.'); }
    setBusy(false);
  };
  const page = link?.kind === 'page';
  const [frame, setFrame] = useState(undefined);
  const saved = link?.set ? `${link.host}|${link.kind}` : '';
  useEffect(() => {
    setFrame(undefined);
    if (saved && canLink) apiFetch('/api/video-link/check', { method: 'POST', body: '{}' }).then((r) => setFrame(r.framable)).catch(() => {});
  }, [saved, canLink]);
  const silentStops = page && (!o.sound || o.muteInSession);
  const kinds = [...new Set(slides.filter((s) => s.enabled && NAMES[s.type]).map((s) => s.type))];
  const portrait = settings.orientation === 'portrait';

  return (
    <Collapsible id="look-video-layout" title="Screen layout" icon="screen" summary={o.on ? 'Video: big video with boxes under it' : 'Classic: one page at a time'}>
      <Field label="Layout on the TV" hint="Classic is the screen you have now. Video puts a big video on top, with your slides as boxes under it. Switch back any time.">
        <Choices ariaLabel="Layout on the TV" value={o.on ? 'video' : 'classic'} options={[{ value: 'classic', label: 'Classic' }, { value: 'video', label: 'Video' }]}
          onChange={(v) => { if (v === 'video' && !o.on) setAsk('on'); else if (v === 'classic') save({ on: false }, 'The TV is back to Classic'); }} />
      </Field>
      {portrait && <Hint>Your screen is set to portrait. The Video layout is for wide screens, so a portrait TV stays on Classic.</Hint>}
      <div style={{ marginTop: '12px' }}>
        <button type="button" style={secondaryBtn} onClick={() => setTrying((x) => !x)}>{trying ? 'Close the preview' : 'Try it here first'}</button>
        <Hint>The preview uses your real slides and does not touch the TV. The video itself only plays on the TV.</Hint>
        {trying && <iframe title="Video layout preview" src="/screen?preview=true&layout=video" style={{ width: '100%', aspectRatio: '16 / 9', border: `1px solid ${colors.line}`, borderRadius: '10px', marginTop: '10px', background: '#000' }} />}
      </div>

      <Field label="Video link" hint={canLink ? 'Paste a YouTube link, or the private link or embed code from your stream. It is kept secret: after saving, nobody can read it back here.' : 'Only someone who can change settings may set the link.'}>
        <div data-testid="video-link-status" style={{ fontSize: '15px', color: colors.text, marginBottom: '8px' }}>
          {!link ? 'Checking…' : link.set ? `Saved: ${KIND[link.kind]} from ${link.host}` : 'No link saved yet. Without one, your usual full pages show in the video space.'}
        </div>
        {canLink && (
          <>
            <input aria-label="Video link" type="password" autoComplete="off" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" style={{ ...fieldStyle, width: '100%' }} />
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '8px' }}>
              <button type="button" disabled={busy || !url.trim()} style={{ ...primaryBtn, opacity: busy || !url.trim() ? 0.5 : 1 }} onClick={() => call('PUT', '/api/video-link', { url }, 'Link saved')}>{link?.set ? 'Replace link' : 'Save link'}</button>
              {link?.set && <button type="button" disabled={busy} style={secondaryBtn} onClick={() => call('POST', '/api/video-link/reload', {}, 'The TV is loading the video again')}>Restart the video</button>}
              {link?.set && <button type="button" disabled={busy} style={secondaryBtn} onClick={() => setAsk('clear')}>Remove link</button>}
            </div>
            {frame === false && <Hint style={{ color: colors.danger }}>This site says it does not allow being shown inside another page, so the video will most likely stay blank. Ask them for an embed link, or for permission for your screen.</Hint>}
            {page && (
              <div style={{ marginTop: '12px' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  <button type="button" disabled={busy} style={secondaryBtn} onClick={() => call('POST', '/api/video-link/setup', { on: true }, 'The sign-in window is open on the TV')}>Sign in on the TV</button>
                  <button type="button" disabled={busy} style={secondaryBtn} onClick={() => call('POST', '/api/video-link/setup', { on: false }, 'The sign-in window is closed')}>Close sign-in</button>
                </div>
                <Hint>If the site asks for a login, plug a keyboard and mouse into the TV's computer and tap this. The site opens full size on the TV: sign in there, tick "remember me" if it has one, and press Done. The login stays in that computer's browser. This admin never sees the password. If it keeps asking you to sign in, the site does not keep logins inside another page: only they can fix that, with an embed link or a code for your screen.</Hint>
              </div>
            )}
            <div role="status" style={{ minHeight: '20px', fontSize: '14px', color: colors.dim, marginTop: '6px' }}>{msg}</div>
          </>
        )}
      </Field>

      <SwitchRow on={o.sound} onChange={(v) => save({ sound: v }, v ? 'Video sound on' : 'Video sound off')} label="Video sound" />
      <SwitchRow on={o.muteInSession} onChange={(v) => save({ muteInSession: v }, 'Saved')} label="Quiet during seder" note="Silent during schedule blocks that show the Now in session badge (Schedule, block details)." />
      {silentStops && <Hint>This kind of player cannot be muted from outside, so when it has to be silent the TV shows your full pages instead of the video.</Hint>}

      <Field label="Hours the video plays" hint="Leave both empty for all day. Outside these hours your full pages show. It never plays on Shabbos or Yom Tov.">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
          <input type="time" aria-label="Video starts at" value={o.from} onChange={(e) => save({ from: e.target.value }, 'Hours saved')} style={{ ...fieldStyle, width: '140px' }} />
          <span>to</span>
          <input type="time" aria-label="Video stops at" value={o.until} onChange={(e) => save({ until: e.target.value }, 'Hours saved')} style={{ ...fieldStyle, width: '140px' }} />
        </div>
      </Field>

      <Field label="Side rail" hint="Quiet day: now and the rest of the day in calm type. Day line: the same on a line with dots. Quiet: only now and next.">
        <Choices ariaLabel="Side rail style" value={o.rail} options={RAILS} onChange={(v) => save({ rail: v }, 'Side rail changed')} />
      </Field>

      <Field label="Big moments" hint="Every so often one thing fills the video space for a moment: a photo, a birthday, the averages. Letters, PDFs and your own videos take the time they need.">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
          <span>Every</span><NumberField ariaLabel="Minutes between big moments" value={o.momentEvery} min={VL_LIMITS.momentEvery.min} max={VL_LIMITS.momentEvery.max} onCommit={(v) => save({ momentEvery: v }, 'Saved')} /><span>minutes, for</span>
          <NumberField ariaLabel="Seconds a big moment stays" value={o.momentSeconds} min={VL_LIMITS.momentSeconds.min} max={VL_LIMITS.momentSeconds.max} onCommit={(v) => save({ momentSeconds: v }, 'Saved')} /><span>seconds</span>
        </div>
      </Field>
      <SwitchRow on={o.keepSound} onChange={(v) => save({ keepSound: v }, 'Saved')} label="Keep the sound on during short moments" note="Off: the video goes silent while a picture or birthday covers it." />

      {kinds.length > 0 && (
        <Field label="Where each slide goes" hint="Only slides that are switched on are listed.">
          <div style={{ display: 'grid', gap: '8px' }}>
            {kinds.map((t) => (
              <label key={t} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '6px 12px' }}>
                <span style={{ fontSize: '15px' }}>{NAMES[t]}</span>
                <select value={o.places[t] || defaultPlace(t)} onChange={(e) => save({ places: { [t]: e.target.value } }, `${NAMES[t]} moved`)} style={{ ...fieldStyle, width: '230px' }}>
                  {allowedPlaces(t).map((p) => <option key={p} value={p}>{PLACE[p]}</option>)}
                </select>
              </label>
            ))}
          </div>
        </Field>
      )}
      {ask === 'on' && <ConfirmDialog title="Switch the TV to Video?" message={link?.set ? 'The TV changes right away. You can switch back to Classic here at any time.' : 'There is no video link yet, so the TV will show your full pages with the new side rail until you add one.'} confirmLabel="Switch the TV" danger={false} onConfirm={() => { setAsk(null); save({ on: true }, 'The TV now uses the Video layout'); }} onCancel={() => setAsk(null)} />}
      {ask === 'clear' && <ConfirmDialog title="Remove the video link?" message="The video stops on the TV. To use it again you will need to paste the link again." confirmLabel="Remove link" onConfirm={() => { setAsk(null); call('DELETE', '/api/video-link', null, 'Link removed'); }} onCancel={() => setAsk(null)} />}
    </Collapsible>
  );
}
