'use client';

import { useState } from 'react';
import { copyBrief } from '../../lib/copy-brief';

const LABEL = {
  idle: 'Copy for my agent',
  copying: 'Copying…',
  copied: 'Copied. Paste it into your agent',
  // The download sits next to this button on every page that has it.
  failed: 'Couldn’t copy. Download it instead',
};
const ANNOUNCE = { idle: '', copying: '', copied: 'Quest brief copied to clipboard.', failed: 'Could not copy the brief. Download it instead.' };

/** One press puts the whole quest brief on the clipboard, ready to paste into a coding agent. */
export function CopyForAgentButton({ briefHref, className }: { briefHref: string; className: string }) {
  const [state, setState] = useState<keyof typeof LABEL>('idle');

  async function copy() {
    if (state === 'copying') return;
    setState('copying');
    try {
      await copyBrief(briefHref);
      setState('copied');
    } catch {
      setState('failed');
    }
  }

  return (
    <>
      <button type="button" className={className} aria-busy={state === 'copying'} onClick={copy}>
        {LABEL[state]}
      </button>
      <span className="sr-only" role="status">{ANNOUNCE[state]}</span>
    </>
  );
}
