'use client';

import { useId, useRef, useState } from 'react';
import { Icon } from './Icon';

/** Public, static text only. Clipboard refusal leaves a keyboard-accessible manual copy. */
export function CopyTextButton({ text, label, success = 'Copied', className = 'td-btn td-btn-sm' }: {
  text: string;
  label: string;
  success?: string;
  className?: string;
}) {
  const [outcome, setOutcome] = useState<'copied' | 'manual' | null>(null);
  const id = useId();
  const area = useRef<HTMLTextAreaElement>(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setOutcome('copied');
    } catch {
      setOutcome('manual');
      requestAnimationFrame(() => area.current?.select());
    }
  }

  return (
    <div className="min-w-0">
      <button type="button" className={className} onClick={copy}>
        {outcome === 'copied' ? <><Icon name="check" />{success}</> : label}
      </button>
      <span className="sr-only" role="status">
        {outcome === 'copied' ? 'Copied to clipboard.' : outcome === 'manual' ? 'Select and copy the text below.' : ''}
      </span>
      {outcome === 'manual' ? (
        <div className="mt-3">
          <label htmlFor={id} className="td-label">Select and copy the text</label>
          <textarea ref={area} readOnly id={id} className="td-input w-full font-mono" rows={6} value={text} onFocus={(event) => event.currentTarget.select()} />
        </div>
      ) : null}
    </div>
  );
}
