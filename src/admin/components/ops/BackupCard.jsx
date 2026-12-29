/** Health > Backup (admin only, cloud version only): when the last nightly copy was made, and all lists as one locked file. */
import React, { useEffect, useState } from 'react';
import { colors } from '../../styles/admin-tokens.js';
import { can, effectiveCaps } from '../../../shared/permissions.js';
import { opsApi } from '../../api/ops.js';
import { notify } from '../../hooks/useAdminState.js';
import FreshLogin, { btn, card, field, label } from './FreshLogin.jsx';

export default function BackupCard({ me }) {
  const allowed = me && can(me.caps || effectiveCaps(me), 'system.update');
  const [s, setS] = useState(null);
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState(''); const [again, setAgain] = useState('');
  useEffect(() => { if (allowed) opsApi.backup().then(setS, () => {}); }, [allowed]);
  if (!allowed || !s?.available) return null;
  const close = () => { setOpen(false); setPw(''); setAgain(''); };
  const go = async (login) => {
    const blob = await opsApi.downloadBackup({ ...login, filePassword: pw });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `school-backup-${new Date().toISOString().slice(0, 10)}.ttbackup`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    close(); notify('The backup is in your downloads.', 'success');
  };
  const { ready, at } = s.last || {};
  return (
    <section data-testid="backup-card" style={card}>
      <h2 style={{ margin: 0, fontFamily: 'var(--f-display)', fontSize: '18px', fontWeight: 600 }}>Backup</h2>
      <p style={{ margin: 0, fontSize: '14px', lineHeight: 1.5, color: colors.dim }}>
        {!ready ? 'There is no nightly backup yet: the developer has to switch it on.' : at ? `Last backup: ${new Date(at).toLocaleString([], { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}. One is made every night and kept for 14 days. To get something back, ask the developer.` : 'The first backup is made tonight.'}
        {' '}Pictures, fonts and videos are not in a backup.
      </p>
      <button type="button" style={{ ...btn, justifySelf: 'start' }} onClick={() => setOpen(true)}>Download everything</button>
      {open && (
        <FreshLogin me={me} title="Download everything" button="Download" ready={pw.length >= 12 && pw === again} go={go} onClose={close}>
          <p style={{ margin: 0 }}>You get one locked file with all lists of the school, also the student list. Choose a password for the file and keep it somewhere safe: <b>without it nobody can open the file, also not the developer.</b></p>
          <label style={label}>New password for the file (at least 12 characters)<input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" style={field} /></label>
          <label style={label}>The same once more<input type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" style={field} /></label>
          {again && pw !== again && <div role="alert" style={{ color: colors.danger, fontSize: '14px' }}>The two are not the same.</div>}
        </FreshLogin>)}
    </section>
  );
}
