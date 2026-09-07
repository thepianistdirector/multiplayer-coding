'use client';

import type { ReactNode } from 'react';
import { useDisclosureMenu } from './useDisclosureMenu';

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
  const { ref, summaryRef, onKeyDown, onBlur, onClick } = useDisclosureMenu();

  return (
    <details ref={ref} className={className} onKeyDown={onKeyDown} onBlur={onBlur} onClick={onClick}>
      <summary ref={summaryRef} className={summaryClassName} aria-label={summaryAriaLabel}>
        {label}
      </summary>
      <div className={panelClassName}>{children}</div>
    </details>
  );
}
