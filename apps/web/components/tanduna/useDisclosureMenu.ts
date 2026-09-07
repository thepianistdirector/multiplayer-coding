'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef, type FocusEvent, type KeyboardEvent, type MouseEvent } from 'react';

/** A non-modal native disclosure must close before focus moves behind its panel. */
export function useDisclosureMenu(enabled = true) {
  const ref = useRef<HTMLDetailsElement>(null);
  const summaryRef = useRef<HTMLElement>(null);
  const pathname = usePathname();
  const previousPathname = useRef(pathname);

  useEffect(() => {
    if (previousPathname.current === pathname) return;
    previousPathname.current = pathname;
    if (enabled && ref.current) ref.current.open = false;
  }, [pathname, enabled]);

  useEffect(() => {
    if (!enabled) return;
    const dismissOutside = (event: PointerEvent) => {
      const details = ref.current;
      if (details?.open && event.target instanceof Node && !details.contains(event.target)) details.open = false;
    };
    document.addEventListener('pointerdown', dismissOutside);
    return () => document.removeEventListener('pointerdown', dismissOutside);
  }, [enabled]);

  const onKeyDown = (event: KeyboardEvent<HTMLDetailsElement>) => {
    const details = ref.current;
    if (!enabled || event.key !== 'Escape' || !details?.open) return;
    event.preventDefault();
    details.open = false;
    summaryRef.current?.focus();
  };

  const onBlur = (event: FocusEvent<HTMLDetailsElement>) => {
    const details = ref.current;
    if (enabled && details?.open && !details.contains(event.relatedTarget)) details.open = false;
  };

  const onClick = (event: MouseEvent<HTMLDetailsElement>) => {
    const details = ref.current;
    const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
    if (!enabled || !details?.open || !link || !details.contains(link)) return;
    details.open = false;
    // A same-route link need not navigate, so don't leave focus in the hidden panel.
    if (details.contains(document.activeElement)) summaryRef.current?.focus();
  };

  return { ref, summaryRef, onKeyDown, onBlur, onClick };
}
