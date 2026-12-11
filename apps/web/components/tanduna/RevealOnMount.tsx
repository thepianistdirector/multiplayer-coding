'use client';

import { useEffect, useRef, type ReactNode } from 'react';

/** Brings a result message into view: the button that caused it can be a screen below. */
export function RevealOnMount({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const message = ref.current;
    if (!message) return;
    // A message on the first screen is shown from the top: scrolling just to it would hide the tabs above it.
    if (message.getBoundingClientRect().bottom + window.scrollY <= window.innerHeight) window.scrollTo({ top: 0 });
    else message.scrollIntoView({ block: 'nearest' });
  }, [children]);
  // The margin keeps the message clear of the sticky top bar.
  return <div ref={ref} className="scroll-mt-20">{children}</div>;
}
