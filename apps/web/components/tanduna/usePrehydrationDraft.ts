'use client';

import { useId, useLayoutEffect, useRef, useState } from 'react';

type Snapshot = { data: FormData; controls: Map<string, string> };

/** Adopt edits made in the server-rendered form before React takes control.
 * Capture before hydrating its children: textarea hydration can overwrite the DOM
 * value before a ref or layout effect runs. Keep the first render identical to
 * the server, then restore the captured draft before the browser paints.
 * The saved baseline and revision remain the caller's authoritative initial props.
 */
export function usePrehydrationDraft(adopt: (snapshot: Snapshot) => void): string {
  const id = useId();
  const [snapshot] = useState<Snapshot | null>(() => {
    if (typeof document === 'undefined') return null;
    const form = document.getElementById(id);
    if (!(form instanceof HTMLFormElement)) return null;
    const controls = new Map<string, string>();
    for (const node of form.elements) {
      if (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement || node instanceof HTMLSelectElement) {
        if (node.id) controls.set(node.id, node.value);
      }
    }
    return { data: new FormData(form), controls };
  });
  const restored = useRef(false);
  useLayoutEffect(() => {
    if (restored.current) return;
    restored.current = true;
    if (snapshot) adopt(snapshot);
  }, [snapshot, adopt]);
  return id;
}
