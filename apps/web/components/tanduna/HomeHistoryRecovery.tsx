'use client';

import { useEffect, useRef } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';

/** Only Home history traversal needs this pinned-Next recovery; fragment navigation stays native. */
export function shouldReloadHomeHistory(previousHref: string, nextHref: string): boolean {
  const previous = new URL(previousHref);
  const next = new URL(nextHref);
  if (next.pathname !== '/app') return false;
  const fragmentOnly = previous.origin === next.origin &&
    previous.pathname === next.pathname && previous.search === next.search &&
    previous.hash !== next.hash;
  return !fragmentOnly;
}

/**
 * Next 15.5.23 can apply an Explore patch after a rapid history return to Home,
 * leaving Explore under /app. A document reload on this history destination
 * avoids that stale client-tree restoration and reads saved follows afresh.
 * Ordinary Link navigation and every other route keep their normal behavior.
 */
export function HomeHistoryRecovery() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const previousHref = useRef('');

  useEffect(() => {
    previousHref.current = window.location.href;
  }, [pathname, searchParams]);

  useEffect(() => {
    const recover = () => {
      const nextHref = window.location.href;
      const previous = previousHref.current || nextHref;
      previousHref.current = nextHref;
      if (shouldReloadHomeHistory(previous, nextHref)) window.location.reload();
    };
    // Capture the traversal destination before the client's deferred route restoration.
    window.addEventListener('popstate', recover, true);
    return () => window.removeEventListener('popstate', recover, true);
  }, []);
  return null;
}
