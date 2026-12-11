import Link from 'next/link';
import { Mark } from '../Mark';

/** Mark and wordmark. Links to the signed-in home when a session exists, else to the landing. */
export function Brand({ href }: { href: '/' | '/me' }) {
  return (
    <Link href={href} className="td-brand">
      <Mark size={30} />
      <span>Tanduna</span>
    </Link>
  );
}
