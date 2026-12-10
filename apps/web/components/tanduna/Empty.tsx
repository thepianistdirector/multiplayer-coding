import type { ReactNode } from 'react';

/**
 * Empty state: what is missing, why it matters, and the safe next action.
 * `align="start"` makes it read like a row inside a group instead of a centred panel.
 */
export function Empty({
  title,
  body,
  actions,
  align = 'center',
}: {
  title: string;
  body?: string;
  actions?: ReactNode;
  align?: 'center' | 'start';
}) {
  return (
    <div className="td-empty" data-align={align}>
      <p className="td-empty-title">{title}</p>
      {body ? <p className="mt-1">{body}</p> : null}
      {actions ? <div className="td-empty-actions">{actions}</div> : null}
    </div>
  );
}
