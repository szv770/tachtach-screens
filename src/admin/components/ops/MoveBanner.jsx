import React from 'react';
import { colors, adminFonts } from '../../styles/admin-tokens.js';
import { opsApi } from '../../api/ops.js';
import usePolled from '../../hooks/usePolled.js';
import Icon from '../ui/Icon.jsx';

/** Bar on every admin page of a copy that is not the school: moved away, or still moving in. Changes are refused there (src/server/move.js). */
export default function MoveBanner() {
  const { data } = usePolled(opsApi.moveNote, 60_000, { on: 'line-up' }); // hardly ever changes: no look at every news
  if (!data?.state) return null;
  return (
    <div role="status" data-testid="move-banner" style={{ display: 'flex', alignItems: 'center', gap: '10px', margin: '0 0 12px', padding: '12px 14px', borderRadius: 'var(--r-md)', background: colors.warnSoft, border: '1px solid var(--warn)', color: colors.text, fontFamily: adminFonts.englishBody, fontSize: '15px', fontWeight: 700 }}>
      <Icon name="external" size={18} style={{ color: colors.warn, flexShrink: 0 }} />
      {data.state === 'moved'
        ? <span>This school has moved to <a href={`https://${data.host}/admin`} style={{ color: 'inherit' }}>{data.host}</a>. Change it there.</span>
        : data.state === 'finishing' ? <span>Read only: the move to {data.host} is not finished yet. An admin can press Finish again under Health.</span>
        : <span>Read only: a move is going on. Change the school on the old address until it is finished.</span>}
    </div>
  );
}
