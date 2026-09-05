import type { ReactNode } from 'react';
import { humanize, statusTone, type StatusKind, type Tone } from './labels';

/** Small pill with a colored dot. Tone carries meaning; the text always carries it too. */
export function Tag({ tone = 'neutral', dot = true, children }: { tone?: Tone; dot?: boolean; children: ReactNode }) {
  return (
    <span className="td-tag" data-tone={tone} data-dot={dot ? 'true' : 'false'}>
      {children}
    </span>
  );
}

/** A status from the server contract, worded and toned consistently. */
export function StatusTag({ kind, status }: { kind: StatusKind; status: string }) {
  return <Tag tone={statusTone(kind, status)}>{humanize(status)}</Tag>;
}

/** The dot alone, for list rows where the text sits beside it. */
export function StatusDot({ kind, status }: { kind: StatusKind; status: string }) {
  return <span className="td-dot" data-tone={statusTone(kind, status)} aria-hidden="true" />;
}
