import { useEffect, useState } from 'react';
import { serverNow } from '../../shared/serverClock.js';

/**
 * Current time, re-rendering every `ms` (aligned to the wall clock so all
 * pages flip state on the same second). Pages own their tick so the App's
 * 1 s clock doesn't re-render page content (SlideCarousel is memoized).
 */
export function useNow(ms = 15000) {
  const [now, setNow] = useState(() => new Date(serverNow()));
  useEffect(() => {
    let t;
    const tick = () => {
      setNow(new Date(serverNow()));
      t = setTimeout(tick, ms - (serverNow() % ms) + 20);
    };
    t = setTimeout(tick, ms - (serverNow() % ms) + 20);
    return () => clearTimeout(t);
  }, [ms]);
  return now;
}

/** Place name for page titles ("Zmanim · Miami Beach"). An admin-typed "Show location as" wins; blank = automatic. */
export function placeName(cache, settings) {
  const custom = String(settings?.location?.displayName || '').trim();
  return custom || cache?.weather?.location?.name || settings?.location?.placeName || '';
}
