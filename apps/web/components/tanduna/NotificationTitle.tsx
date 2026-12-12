import Link from 'next/link';
import { Icon } from './Icon';

/** Use the destination classified for this notice. A title without one stays plain text. */
export function NotificationTitle({
  title, target, className, descriptionId,
}: {
  title: string;
  target: { href: string; external: boolean } | null;
  className: string | undefined;
  descriptionId: string | undefined;
}) {
  if (!target) return <>{title}</>;
  if (target.external) {
    return (
      <a href={target.href} className={className} rel="noreferrer" aria-describedby={descriptionId}>
        {title}
        <Icon name="external" size={12} />
        <span className="sr-only"> (external link)</span>
      </a>
    );
  }
  return (
    <Link href={target.href} className={className} prefetch={false} aria-describedby={descriptionId}>
      {title}
    </Link>
  );
}
