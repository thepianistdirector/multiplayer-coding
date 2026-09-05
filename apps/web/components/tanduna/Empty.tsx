import Link from 'next/link';
import type { ReactNode } from 'react';
import { Icon } from './Icon';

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

/**
 * One line of contextual help with its link, placed where a person decides what
 * to do next. Internal links go through Next; the guide route is authored separately.
 */
export function HelpLine({ href, label, children }: { href: string; label: string; children: ReactNode }) {
  return (
    <p className="td-help">
      <Icon name="info" size={14} />
      <span>{children}</span>
      <Link href={href}>
        {label}
        <Icon name="arrow-right" size={12} />
      </Link>
    </p>
  );
}
