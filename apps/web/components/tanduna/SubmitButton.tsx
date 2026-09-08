'use client';

import type { ReactNode } from 'react';
import { useFormStatus } from 'react-dom';

/**
 * Submit control for server-action forms. While the action is in flight the button
 * is disabled (no duplicate submissions) and a polite status announces the wait.
 * Success is never claimed here: the page re-renders from authoritative data.
 */
export function SubmitButton({
  children,
  pendingLabel = 'Working',
  className = 'td-btn td-btn-primary',
  name,
  value,
  disabled = false,
}: {
  children: ReactNode;
  pendingLabel?: string;
  className?: string;
  /** Optional submitter name/value, so one form can carry several intents. */
  name?: string;
  value?: string;
  disabled?: boolean;
}) {
  const { pending } = useFormStatus();
  return (
    <>
      <button
        type="submit"
        className={className}
        disabled={pending || disabled}
        name={name}
        value={value}
      >
        {pending ? pendingLabel : children}
      </button>
      <span role="status" aria-live="polite" className="sr-only">
        {pending ? pendingLabel : ''}
      </span>
    </>
  );
}
