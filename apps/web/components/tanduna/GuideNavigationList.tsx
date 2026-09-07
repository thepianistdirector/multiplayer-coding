'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';

/** Keep the current guide visible in the narrow horizontal section list. */
export function GuideNavigationList({ className, children }: { className: string; children: ReactNode }) {
  const ref = useRef<HTMLUListElement>(null);
  const pathname = usePathname();
  useEffect(() => {
    const list = ref.current;
    if (!list) return;
    const reveal = () => {
      const current = list.querySelector<HTMLElement>('[aria-current="page"]');
      if (!current || list.scrollWidth <= list.clientWidth) return;
      const container = list.getBoundingClientRect();
      const item = current.getBoundingClientRect();
      if (item.left < container.left) list.scrollLeft += item.left - container.left;
      else if (item.right > container.right) list.scrollLeft += item.right - container.right;
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(list);
    return () => observer.disconnect();
  }, [pathname]);
  return <ul ref={ref} className={className}>{children}</ul>;
}
