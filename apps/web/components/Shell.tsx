import Link from 'next/link';
import { Empty } from './tanduna/Empty';

/**
 * Legacy entry point. The product chrome now lives in components/tanduna/Frame;
 * this module keeps the older EmptyState signature working for any caller.
 */
export { Frame } from './tanduna/Frame';

export function EmptyState({ title, action, href }: { title: string; action: string; href: string }) {
  return (
    <Empty
      title={title}
      actions={
        <Link href={href} className="td-btn td-btn-sm">
          {action}
        </Link>
      }
    />
  );
}
