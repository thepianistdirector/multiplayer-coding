'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';

/**
 * Native <details> menu. Works without JavaScript; with it, the panel closes when
 * the route changes so a persistent layout does not leave the menu open after a
 * navigation, and Escape closes it from anywhere inside and returns focus to the
 * summary. Expanded state is announced by the browser. When the label is an icon,
 * `summaryAriaLabel` gives the control its accessible name.
 */
export function DisclosureMenu({
  label,
  summaryAriaLabel,
  className = 'td-menu',
  summaryClassName = 'td-btn td-btn-sm',
  panelClassName = 'td-menu-panel',
  children,
}: {
  label: ReactNode;
  summaryAriaLabel?: string;
  className?: string;
  summaryClassName?: string;
  panelClassName?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  const summaryRef = useRef<HTMLElement>(null);
  const pathname = usePathname();

  useEffect(() => {
    if (ref.current) ref.current.open = false;
  }, [pathname]);

  // Element state is read synchronously; Escape bubbles here from the summary or any link inside.
  const onKeyDown = (event: KeyboardEvent<HTMLDetailsElement>) => {
    const details = ref.current;
    if (event.key !== 'Escape' || !details || !details.open) return;
    event.preventDefault();
    details.open = false;
    summaryRef.current?.focus();
  };

  return (
    <details ref={ref} className={className} onKeyDown={onKeyDown}>
      <summary ref={summaryRef} className={summaryClassName} aria-label={summaryAriaLabel}>
        {label}
      </summary>
      <div className={panelClassName}>{children}</div>
    </details>
  );
}
