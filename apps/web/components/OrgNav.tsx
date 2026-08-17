import Link from 'next/link';

export function OrgNav({ slug }: { slug: string }) {
  return (
    <nav className="mb-4 flex gap-3 text-sm text-[var(--text-secondary)]">
      <Link href={`/o/${slug}`}>Overview</Link>
      <Link href={`/o/${slug}/projects`}>Projects</Link>
      <Link href={`/o/${slug}/members`}>Members</Link>
    </nav>
  );
}
