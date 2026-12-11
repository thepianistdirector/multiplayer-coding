'use client';

import { useEffect, type ReactNode } from 'react';

/** Shows a result message that heads its page: the button that caused it can be a screen below. */
export function RevealOnMount({ children }: { children: ReactNode }) {
  useEffect(() => {
    // The top, not the message itself: scrolling just to the message hides the project tabs above it.
    window.scrollTo({ top: 0 });
  }, [children]);
  return <div>{children}</div>;
}
