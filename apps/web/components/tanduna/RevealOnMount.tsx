'use client';

import { useEffect, useRef, type ReactNode } from 'react';

/** Brings a result message into view: the button that caused it can be a screen below. */
export function RevealOnMount({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: 'nearest' });
  }, [children]);
  // The margin keeps the message clear of the sticky top bar.
  return <div ref={ref} className="scroll-mt-20">{children}</div>;
}
