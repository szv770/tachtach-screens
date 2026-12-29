/**
 * Health > Move to the cloud (admin only, on a school's own computer only). Paste the link, Copy, compare, Finish. The server does the
 * work (src/server/move.js); this card asks every two seconds how far it is, so the page can be closed meanwhile.
 */
import React, { useEffect, useState } from 'react';
import { colors } from '../../styles/admin-tokens.js';
import { can, effectiveCaps } from '../../../shared/permissions.js';
import { parseMoveLink } from '../../../shared/moveSchool.js';
import { opsApi } from '../../api/ops.js';
import Collapsible from '../ui/Collapsible.jsx';
import FreshLogin, { btn, btnPrimary, card, field, label } from './FreshLogin.jsx';

const small = { fontSize: '14px', lineHeight: 1.5, color: colors.dim, margin: 0 };
const cell = { padding: '6px 8px', textAlign: 'right', fontVariantNumeric: 'tabular-nums', borderTop: `1px solid ${colors.line}` };

function Compare({ result }) {
  const rows = [...result.docs.filter((d) => d.here || d.there), ...result.areas.filter((a) => a.here || a.there)];
  return (
    <table data-testid="move-compare" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px' }}>
      <thead><tr><th style={{ ...cell, textAlign: 'left', border: 0 }}>How many</th><th style={{ ...cell, border: 0 }}>Here</th><th style={{ ...cell, border: 0 }}>In the cloud</th></tr></thead>
      <tbody>{rows.map((r) => (
        <tr key={r.name || r.area} style={r.same ? undefined : { color: colors.danger, fontWeight: 800 }}>
          <td style={{ ...cell, textAlign: 'left' }}>{r.label}</td><td style={cell}>{r.here}</td><td style={cell}>{r.there}</td>
        </tr>))}</tbody>
    </table>
  );
}

export default function MoveCard({ me }) {
  const allowed = me && can(me.caps || effectiveCaps(me), 'system.update');
  const [s, setS] = useState(null);
  const [link, setLink] = useState('');
  const [sheet, setSheet] = useState(null); // 'copy' | 'finish' | 'undo'
  const working = s?.state === 'working';
  const load = () => opsApi.moveStatus().then(setS, () => {});
  useEffect(() => { if (allowed) load(); }, [allowed]);
  useEffect(() => { if (!allowed || !working) return undefined; const t = setInterval(load, 2000); return () => clearInterval(t); }, [allowed, working]);
  if (!allowed || !s?.available) return null;

  const typed = link.trim() ? parseMoveLink(link) : null;
  const host = typed ? typed.host : s.host;
  const press = (what) => async (login) => { setS(await opsApi.move(what, { ...login, ...(link.trim() ? { link: link.trim() } : {}) })); setSheet(null); if (what !== 'undo') setLink(''); };
  const { job, result } = s;

  const linkField = (<>
    <label style={label}>{s.host && !s.needsLink ? `Move link (leave empty to go on with ${s.host})` : 'Move link from the developer'}
      <input data-testid="move-link" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://your-school.example/move#mv_..." autoComplete="off" spellCheck={false} style={field} />
    </label>
    {typed?.error && <div role="alert" style={{ color: colors.danger, fontSize: '14px' }}>{typed.error}</div>}
  </>);
  const undoButton = <button type="button" data-testid="move-undo" style={{ ...btn, justifySelf: 'start' }} onClick={() => setSheet('undo')}>Undo: change the school here again</button>;

  let body;
  if (s.state === 'moved') {
    body = (<>
      <div style={{ fontWeight: 800, fontSize: '17px' }}>This school has moved to <a href={`https://${s.host}/admin`} style={{ color: colors.accent }}>{s.host}</a></div>
      <p style={small}>Everybody signs in there, with the same name, password and 2-step code as here. The screen on this computer goes on, but it shows what was here on the day of the move. Nothing can be changed here any more.</p>
      {undoButton}
    </>);
  } else if (s.state === 'finishing') {
    const ready = s.needsLink ? !!typed?.host : !typed?.error;
    body = (<>
      <div role="alert" data-testid="move-finishing" style={{ fontWeight: 800, fontSize: '17px', color: colors.danger }}>The move to {s.host} is not finished yet</div>
      <p style={small}>The cloud was asked to take over, but its answer did not come. It may be the school already. So that no change gets lost, nothing can be changed here until this is clear. The screen goes on.</p>
      <p style={small}><b style={{ color: colors.text }}>Press Finish again.</b> It asks the cloud and does what is still missing. {s.needsLink ? 'This computer started again since then, so paste the move link once more.' : ''}</p>
      {s.error && <div role="alert" data-testid="move-error" style={{ color: colors.danger, fontSize: '14px', fontWeight: 700 }}>{s.error}</div>}
      {linkField}
      <button type="button" data-testid="move-finish" disabled={!ready} onClick={() => setSheet('finish')} style={{ ...btnPrimary, justifySelf: 'start', opacity: ready ? 1 : 0.5 }}>Finish again</button>
      {undoButton}
    </>);
  } else if (working) {
    const part = job?.total ? Math.round((job.done / job.total) * 100) : 0;
    body = (
      <div aria-live="polite" data-testid="move-progress" style={{ display: 'grid', gap: '8px' }}>
        <div style={{ fontWeight: 800, fontSize: '16px' }}>{job?.step || 'Starting'}...</div>
        <progress value={part} max="100" style={{ width: '100%', height: '14px', accentColor: colors.accent }} aria-label="How far it is" />
        <p style={small}>To {s.host}. {job?.total ? `${job.done} of ${job.total}.` : ''} You can close this page: it goes on by itself.</p>
      </div>
    );
  } else {
    body = (<>
      <p style={small}>Copies everything of this school to its own place on the internet: slides, messages, schedule, students, pictures, fonts, and the people who can sign in. Nothing changes here until you press Finish, and the screen goes on the whole time. You can copy as often as you like: only what is new is sent.</p>
      {s.error && <div role="alert" data-testid="move-error" style={{ color: colors.danger, fontSize: '14px', fontWeight: 700 }}>{s.error}</div>}
      {result && (<>
        <div data-testid="move-result" style={{ fontWeight: 800, fontSize: '16px' }}>{result.complete ? `Everything is in the cloud (${s.host}).` : result.ok ? `All lists are in the cloud (${s.host}). Some files or other things did not go.` : 'Not everything is the same on both sides. Copy again.'}</div>
        <Collapsible id="move-compare" title="Compare both sides" summary={result.ok ? 'The same number of entries' : 'Not the same'}><Compare result={result} /></Collapsible>
        {result.left.length > 0 && (
          <Collapsible id="move-left" title="What did not go" summary={`${result.left.length}`} defaultOpen={!result.complete}>
            <ul data-testid="move-left" style={{ ...small, paddingLeft: '18px' }}>{result.left.slice(0, 200).map((l) => <li key={l.what} style={{ overflowWrap: 'anywhere' }}><b style={{ color: colors.text }}>{l.what}</b>: {l.why}</li>)}</ul>
          </Collapsible>
        )}
      </>)}
      {linkField}
      {host && <div data-testid="move-target" style={{ fontSize: '15px' }}>This goes to <b>{host}</b></div>}
      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
        <button type="button" data-testid="move-copy" disabled={!host} onClick={() => setSheet('copy')} style={{ ...(result?.ok ? btn : btnPrimary), opacity: host ? 1 : 0.5 }}>{result ? 'Copy again' : 'Copy'}</button>
        {result?.ok && host && <button type="button" data-testid="move-finish" onClick={() => setSheet('finish')} style={btnPrimary}>Finish the move</button>}
      </div>
    </>);
  }
  return (
    <section data-testid="move-card" style={card}>
      <h2 style={{ margin: 0, fontFamily: 'var(--f-display)', fontSize: '18px', fontWeight: 600 }}>Move to the cloud</h2>
      {body}
      {sheet === 'copy' && (
        <FreshLogin me={me} title={`Copy to ${host}?`} button="Copy" go={press('copy')} onClose={() => setSheet(null)}>
          <p style={{ margin: 0 }}>Everything of this school is sent to <b>{host}</b>, also the student list and the logins. Only go on if this is the address the developer gave you.</p>
        </FreshLogin>)}
      {sheet === 'finish' && (
        <FreshLogin me={me} title="Finish the move?" button="Finish the move" go={press('finish')} onClose={() => setSheet(null)}>
          <p style={{ margin: 0 }}>The last changes are copied, and from then on <b>{host}</b> is the school. Everybody signs in again there, with the same password and 2-step code. Here nothing can be changed any more.</p>
          <p style={{ margin: 0 }}>Phones that get alerts, and AI apps, have to be connected again there. Your own videos have to be added again.</p>
          {result && !result.complete && <p style={{ margin: 0, color: colors.danger, fontWeight: 700 }}>Some things did not go to the cloud. Look at the list first.</p>}
        </FreshLogin>)}
      {sheet === 'undo' && (
        <FreshLogin me={me} title="Change the school here again?" button="Yes, use this computer again" go={press('undo')} onClose={() => setSheet(null)}>
          {s.state === 'finishing' && <p style={{ margin: 0, color: colors.danger, fontWeight: 700 }}>First look if {s.host} already works as the school. If it does, do not press this: press Finish again.</p>}
          <p style={{ margin: 0 }}>This computer takes changes again. What was changed at {s.host} since the move does not come back here, and what you change here does not go there: from now on there are two.</p>
        </FreshLogin>)}
    </section>
  );
}
