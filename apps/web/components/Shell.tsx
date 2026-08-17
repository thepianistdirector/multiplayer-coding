import Link from 'next/link';
import { Mark } from './Mark';

export function Rail({
  projects,
}: {
  projects: Array<{ slug: string; name: string }>;
}) {
  return (
    <aside className="flex w-14 shrink-0 flex-col items-center gap-3 border-r border-[var(--border-subtle)] bg-[var(--bg-rail)] py-3">
      <Link href="/app" aria-label="Home" className="rounded-panel p-1 hover:bg-[var(--bg-hover)]">
        <Mark />
      </Link>
      <Link href="/explore" className="text-[11px] text-[var(--text-muted)]">
        Ex
      </Link>
      {projects.map((project) => (
        <Link
          key={project.slug}
          href={`/p/${project.slug}`}
          title={project.name}
          className="flex h-9 w-9 items-center justify-center rounded-panel bg-[var(--bg-elevated)] text-[11px] font-semibold"
        >
          {project.name.slice(0, 2)}
        </Link>
      ))}
      <Link href="/app/projects/new" className="text-lg text-[var(--accent-primary)]">
        +
      </Link>
    </aside>
  );
}

export function EmptyState({ title, action, href }: { title: string; action: string; href: string }) {
  return (
    <div className="rounded-panel border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8">
      <p className="text-[var(--text-secondary)]">{title}</p>
      <Link href={href} className="mt-3 inline-block text-[var(--accent-secondary)]">
        {action}
      </Link>
    </div>
  );
}
