'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

/**
 * A link that marks itself `aria-current="page"` when the current route matches.
 * `exact` is for hub routes (Home, Overview) whose children have their own entries.
 * `also` names routes without an entry of their own (and their nested routes) that
 * keep this link current, so every page marks where it sits.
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
  const active = (exact ? pathname === href : within(href)) || also.some(within);
  return (
    <Link href={href} className={className} aria-current={active ? 'page' : undefined}>
      {children}
    </Link>
  );
}
