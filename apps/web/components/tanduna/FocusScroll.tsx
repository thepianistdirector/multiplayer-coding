'use client';

import { useEffect } from 'react';

/** Keep keyboard focus fully visible inside horizontal navigation, including its focus ring. */
export function FocusScroll() {
  useEffect(() => {
    let frame = 0;
    const reveal = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof HTMLElement) || !target.matches(':focus-visible')) return;
      cancelAnimationFrame(frame);
      // Run after the browser's initial focus scroll; it may leave a partly visible link clipped.
      frame = requestAnimationFrame(() => {
        if (document.activeElement !== target) return;
        for (
          let container = target.parentElement;
          container && container !== document.body;
          container = container.parentElement
        ) {
          if (
            !['auto', 'scroll'].includes(getComputedStyle(container).overflowX) ||
            container.scrollWidth <= container.clientWidth
          )
            continue;
          const bounds = container.getBoundingClientRect();
          const focused = target.getBoundingClientRect();
          const left = bounds.left + container.clientLeft + 6;
          const right = bounds.left + container.clientLeft + container.clientWidth - 6;
          const delta =
            focused.left < left
              ? focused.left - left
              : focused.right > right
                ? focused.right - right
                : 0;
          if (delta) container.scrollLeft += delta;
        }
      });
    };
    document.addEventListener('focusin', reveal);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('focusin', reveal);
    };
  }, []);
  return null;
}
