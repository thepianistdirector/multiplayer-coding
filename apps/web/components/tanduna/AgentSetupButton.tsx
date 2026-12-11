'use client';

import { useRef, useState } from 'react';
import { AGENT_SETUP_BRIEF } from '../../lib/agent-setup-brief';

export function AgentSetupButton({ className = 'td-btn td-btn-primary' }: { className?: string } = {}) {
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState(false);
  const text = useRef<HTMLTextAreaElement>(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(AGENT_SETUP_BRIEF);
      setCopied(true);
      setManual(false);
    } catch {
      setCopied(false);
      setManual(true);
    }
  }

  return <div className="mt-3">
    <button type="button" className={className} onClick={copy}>
      {copied ? 'Copied. Paste it into your agent' : 'Copy setup for my agent'}
    </button>
    <span className="sr-only" role="status">{copied ? 'Setup brief copied to clipboard.' : manual ? 'Automatic copy is unavailable. Select and copy the brief below.' : ''}</span>
    {manual ? <div className="mt-3">
      <label htmlFor="agent-setup-copy">Select and copy this setup brief</label>
      <textarea id="agent-setup-copy" ref={text} className="td-input mt-2 w-full" rows={8} readOnly value={AGENT_SETUP_BRIEF} onFocus={() => text.current?.select()} />
    </div> : null}
  </div>;
}
