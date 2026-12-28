import React, { useState, useEffect, useMemo } from 'react';
import { Panel, Empty, F, Bidi } from '../../design/ui.jsx';
import { Fit } from '../../design/fit.jsx';
import { isHebrew } from '../../design/time.js';

/** 'latest' = first item; 'random' = deterministic per day. */
function pickItem(items, mode) {
  if (!items || items.length === 0) return null;
  if (mode === 'random') {
    const today = new Date().toISOString().slice(0, 10);
    let hash = 0;
    for (let i = 0; i < today.length; i++) { hash = ((hash << 5) - hash) + today.charCodeAt(i); hash |= 0; }
    return items[Math.abs(hash) % items.length];
  }
  return items[0];
}

/** Feed id -> what this page fetched itself, kept between two showings: in the cloud version every question wakes the school. */
const fetched = new Map();

/** RSS page in the quote look: Torah-text face, one accent rule, the source. */
export default function RSSSlide({ slide, rssCache, rssFeeds }) {
  const feedId = slide?.rssFeedId;
  const [, setCount] = useState(0);
  const feed = (rssFeeds || []).find((f) => f.id === feedId);
  const have = [rssCache?.[feedId], fetched.get(feedId)].filter(Boolean).sort((a, b) => String(b.fetchedAt || '').localeCompare(String(a.fetchedAt || '')))[0];
  // An `rss-update` can be missed (the line was down, or the list was too long for a message): the feed itself says when it was last fetched.
  const old = !have || String(feed?.lastFetched || '') > String(have.fetchedAt || '');
  useEffect(() => {
    if (!feedId || !old) return;
    fetch(`/api/rss/cache/${feedId}`).then((r) => (r.ok ? r.json() : null)).then((d) => { if (d) { fetched.set(feedId, d); setCount((n) => n + 1); } }).catch(() => {});
  }, [feedId, old, feed?.lastFetched]);

  const items = have?.items || [];
  const item = useMemo(() => pickItem(items, slide?.rssDisplayMode || 'latest'), [items, slide?.rssDisplayMode]);
  if (!item) return <Panel><Empty en="Waiting for feed content…" /></Panel>;

  const m = feed?.mapping || { primary: 'title', secondary: 'author', body: 'description', attribution: 'author' };
  const primary = String(item[m.primary] || '').trim();
  const body = String(item[m.body] || '').trim();
  const attribution = String(item[m.attribution] || '').trim();
  const secondary = String(item[m.secondary] || '').trim();
  const lead = primary || body;
  const hb = isHebrew(lead);
  const showBody = primary && body;

  return (
    <Panel pad="56px 72px 48px">
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', textAlign: 'center', minHeight: 0, gap: 22 }}>
        <Fit data-s="" vcenter wrap max={showBody ? 92 : 120} dir={hb ? 'rtl' : 'ltr'} style={{
          '--i': 1, width: '92%', flex: showBody ? 1.3 : 1, minHeight: 0, textAlign: 'center', lineHeight: 1.2,
          fontFamily: hb ? 'var(--f-th)' : 'var(--f-te)', fontWeight: 500, fontStyle: !primary && !hb ? 'italic' : 'normal',
        }}>{lead}</Fit>
        {showBody && (
          <Fit data-s="" vcenter wrap max={44} dir={isHebrew(body) ? 'rtl' : 'ltr'} style={{ '--i': 2, width: '84%', flex: 1, minHeight: 0, textAlign: 'center', lineHeight: 1.4, color: 'var(--inkDim)', fontFamily: F.en, fontWeight: 500 }}>{body}</Fit>
        )}
        {(attribution || secondary) && (
          <>
            <div data-s="" style={{ '--i': 3, width: 72, height: 3, borderRadius: 2, background: 'var(--accentText)', flex: 'none' }} />
            <Bidi as="div" text={attribution || secondary} data-s="" style={{ '--i': 4, fontFamily: F.en, fontSize: 30, color: 'var(--inkDim)', fontWeight: 500, flex: 'none' }} />
          </>
        )}
      </div>
    </Panel>
  );
}
