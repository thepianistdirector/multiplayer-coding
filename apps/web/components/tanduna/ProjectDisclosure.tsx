'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { Icon } from './Icon';

export type DisclosureItem = { href: string; label: string };

/** The item whose route contains the current path, using the same rule as `NavLink` without `exact`. */
export function currentDisclosureItem(
  pathname: string,
  items: readonly DisclosureItem[],
): DisclosureItem | null {
  return items.find((item) => pathname === item.href || pathname.startsWith(`${item.href}/`)) ?? null;
}

/**
 * Native <details> around a secondary group of project sections. Works without
 * JavaScript; the browser announces the expanded state.
 *
 * `inline` (sidebar): rendered open while the current route is inside the group so
 * the current row and its `aria-current` are visible on a deep link; otherwise the
 * person opens and closes it.
 *
 * `menu` (small-screen strip): a drop-down panel. The summary names the current
 * section when the route is inside the group and carries `aria-current`, so the
 * strip still says where the person is. The panel closes on route change and on
 * Escape, which returns focus to the summary, like the existing menu.
 */
export function ProjectDisclosure({
  label,
  items,
  mode,
  children,
}: {
  label: string;
  items: readonly DisclosureItem[];
  mode: 'inline' | 'menu';
  children: ReactNode;
}) {
  const pathname = usePathname() ?? '';
  const current = currentDisclosureItem(pathname, items);
  const ref = useRef<HTMLDetailsElement>(null);
  const summaryRef = useRef<HTMLElement>(null);
  // The menu closes only when the route actually changes. A person may open the
  // native details before hydration; the first effect run must not undo that.
  const previousPathname = useRef(pathname);

  useEffect(() => {
    if (previousPathname.current === pathname) return;
    previousPathname.current = pathname;
    if (mode === 'menu' && ref.current) ref.current.open = false;
  }, [pathname, mode]);

  const onKeyDown = (event: KeyboardEvent<HTMLDetailsElement>) => {
    const details = ref.current;
    if (mode !== 'menu' || event.key !== 'Escape' || !details || !details.open) return;
    event.preventDefault();
    details.open = false;
    summaryRef.current?.focus();
  };

  if (mode === 'inline') {
    return (
      <details
        ref={ref}
        className="td-nav-details"
        open={current !== null || undefined}
        data-current={current ? 'true' : undefined}
      >
        <summary ref={summaryRef} className="td-nav-caption td-nav-summary">
          <span>{label}</span>
          <Icon name="chevron-down" size={12} />
        </summary>
        {children}
      </details>
    );
  }
  return (
    <details ref={ref} className="td-menu td-seg-details" onKeyDown={onKeyDown}>
      <summary
        ref={summaryRef}
        className="td-seg-item"
        aria-current={current ? 'true' : undefined}
        aria-label={current ? `${label}: ${current.label}` : label}
      >
        {current ? current.label : label}
        <Icon name="chevron-down" size={12} />
      </summary>
      <div className="td-menu-panel td-seg-panel">{children}</div>
    </details>
  );
}
