import { formatMoment } from './PollPolicy';

/**
 * The saved instant of a message, when the projection carries one. Read
 * defensively so the thread renders with or without `createdAt` on the
 * summary; nothing is invented when it is absent.
 */
export function messageTimestamp(message: object): number | null {
  if (!('createdAt' in message)) return null;
  const value = (message as { createdAt: unknown }).createdAt;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Explicit UTC date and time, formatted on the server, so nothing drifts on hydration. */
export function MessageTime({ at }: { at: number }) {
  return (
    <time className="td-msg-note" dateTime={new Date(at).toISOString()}>
      {formatMoment(at)}
    </time>
  );
}
