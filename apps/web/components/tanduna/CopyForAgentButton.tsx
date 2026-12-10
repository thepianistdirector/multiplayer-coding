'use client';

import { useState } from 'react';
import { copyBrief } from '../../lib/copy-brief';

type State = { kind: 'idle' | 'copied' | 'failed' } | { kind: 'manual'; text: string };

/** One press puts the whole quest brief on the clipboard, ready to paste into a coding agent. */
export function CopyForAgentButton({ briefHref, className }: { briefHref: string; className: string }) {
  const [state, setState] = useState<State>({ kind: 'idle' });

  async function copy() {
    try {
      const refused = await copyBrief(briefHref);
      setState(refused === null ? { kind: 'copied' } : { kind: 'manual', text: refused });
    } catch {
      setState({ kind: 'failed' });
    }
  }

  return (
    <>
      <button type="button" className={className} onClick={copy}>
        {state.kind === 'copied' ? 'Copied. Paste it into your agent' : 'Copy for my agent'}
      </button>
      <span className="sr-only" role="status">{state.kind === 'copied' ? 'Quest brief copied to clipboard.' : ''}</span>
      {state.kind === 'failed' ? <p role="alert" className="w-full">Could not load the brief. Try again, or download it.</p> : null}
      {state.kind === 'manual' ? (
        <label className="block w-full">
          Your browser blocked the copy. Select the brief below and copy it.
          <textarea className="td-input mt-2 w-full" rows={10} readOnly value={state.text} onFocus={(event) => event.currentTarget.select()} />
        </label>
      ) : null}
    </>
  );
}
