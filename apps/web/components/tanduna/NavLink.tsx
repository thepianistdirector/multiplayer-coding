'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

/**
 * A link that marks itself `aria-current="page"` when the current route matches.
 * `exact` is for hub routes (Home, Overview) whose children have their own entries.
 * `also` names other routes that keep this link current, matched the same way, so
 * every page marks where it sits.
 */
export function NavLink({
  href,
  exact = false,
  also = [],
  className,
  children,
}: {
  href: string;
  exact?: boolean;
  also?: readonly string[];
  className?: string;
  children: ReactNode;
}) {
  const pathname = usePathname() ?? '';
  const within = (route: string) => pathname === route || pathname.startsWith(`${route}/`);
  const matches = (route: string) => (exact ? pathname === route : within(route));
  const active = matches(href) || also.some(matches);
  return (
    <Link href={href} className={className} aria-current={active ? 'page' : undefined}>
      {children}
    </Link>
  );
}
