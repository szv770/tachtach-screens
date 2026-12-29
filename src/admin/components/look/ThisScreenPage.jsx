import React, { useState } from 'react';
import { colors, adminFonts, buttonSecondary } from '../../styles/admin-tokens.js';
import Collapsible from '../ui/Collapsible.jsx';
import SaveBar from '../ui/SaveBar.jsx';
import { notify } from '../../hooks/useAdminState.js';
import useSystemInfo from '../../hooks/useSystemInfo.js';
import { hasLine } from '../../../shared/liveLine.js';
import { oneLine } from '../../../shared/systemInfoUi.js';
import { Page, Field, Hint, useSettingsForm, fieldStyle, getCsrfToken } from './kit.jsx';

/** The school's name (sidebar + Home) and the storage clean-up (not in the cloud version: it has no disk). */
export default function ThisScreenPage({ settings = {}, onSave, me }) {
  const sys = useSystemInfo(!!me && me.role === 'admin');
  const form = useSettingsForm(settings, ['siteName'], onSave, hasLine() ? 'Name' : 'Name & storage');
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState(null);
  const name = form.values.siteName || '';

  const cleanup = async () => {
    setRunning(true); setResult(null);
    try {
      const res = await fetch('/api/cleanup', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': getCsrfToken() }, credentials: 'same-origin' });
      if (!res.ok) { const b = await res.json().catch(() => ({})); setResult({ error: b.error || `Failed (${res.status})` }); }
      else {
        const data = await res.json();
        setResult(data);
        notify(data.deletedFiles?.length ? `Removed ${data.deletedFiles.length} file(s)` : 'Nothing to clean up');
      }
    } catch { setResult({ error: 'Connection error' }); } finally { setRunning(false); }
  };
  const freedMB = result?.freedBytes ? (result.freedBytes / (1024 * 1024)).toFixed(2) : null;

  return (
    <Page intro={sys && !hasLine() ? `Runs on: ${oneLine(sys)}` : undefined}>
      <Collapsible id="look-site-name" title="Name" icon="home" edited={form.count > 0} summary={name ? name : 'Not set - shows "My school"'}>
        <Field label="Name" htmlFor="tt-site-name" hint="The name of your school or place. Shown at the top of the menu and on Home. The names of your TVs are under Screens.">
          <input id="tt-site-name" style={fieldStyle} maxLength={60} placeholder="My school" value={name} onChange={(e) => form.set('siteName', e.target.value)} />
        </Field>
      </Collapsible>

      {!hasLine() && <Collapsible id="set-storage" title="Storage" icon="list" summary="Clean up old uploads and caches">
        <Hint style={{ marginTop: '12px' }}>Removes orphaned uploads, stale Google Photos caches, old backups and temp files. It also runs by itself once a day. Files less than 24 hours old are kept.</Hint>
        <button type="button" onClick={cleanup} disabled={running} style={{ ...buttonSecondary, minHeight: '44px', marginTop: '14px', padding: '0 20px', opacity: running ? 0.6 : 1, cursor: running ? 'wait' : 'pointer' }}>
          {running ? 'Cleaning...' : 'Clean up storage'}
        </button>
        {result && !result.error && (
          <p style={{ fontFamily: adminFonts.englishBody, fontSize: '14px', color: colors.success, marginTop: '10px' }}>
            {result.deletedFiles?.length ? `Removed ${result.deletedFiles.length} file(s), freed ${freedMB} MB.` : 'No orphaned files found.'}
          </p>
        )}
        {result?.error && <p style={{ fontFamily: adminFonts.englishBody, fontSize: '14px', color: colors.danger, marginTop: '10px' }}>{result.error}</p>}
      </Collapsible>}

      <SaveBar count={form.count} onRevert={form.revert} onSave={form.save} saving={form.saving} error={form.error} />
    </Page>
  );
}
