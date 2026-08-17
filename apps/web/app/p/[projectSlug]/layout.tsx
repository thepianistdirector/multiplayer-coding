import Link from 'next/link';
import { Rail } from '../../../components/Shell';
import { currentActor } from '../../../lib/actor';
import { getApp } from '../../../lib/app-instance';
import { loadOrNotFound } from '../../../lib/not-found';
import { loadProjectWorkspace } from '../../../lib/scoped';

export default async function ProjectLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ projectSlug: string }>;
}) {
  const { projectSlug } = await params;
  const user = await currentActor();
  const app = await getApp();
  const { project, channels, members, rail } = await loadOrNotFound(() =>
    loadProjectWorkspace(app, projectSlug, user?.id ?? null),
  );
  const links: Array<[string, string]> = [
    ['Activity', `/p/${project.slug}`],
    ['Proposals', `/p/${project.slug}/proposals`],
    ['Tasks', `/p/${project.slug}/tasks`],
    ['Builds', `/p/${project.slug}/builds`],
    ['Pulls', `/p/${project.slug}/pulls`],
    ['Releases', `/p/${project.slug}/releases`],
    ['Treasury', `/p/${project.slug}/treasury`],
    ['Members', `/p/${project.slug}/members`],
  ];
  return (
    <div className="flex min-h-screen">
      <Rail projects={rail} />
      <aside className="hidden w-60 shrink-0 border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] p-3 md:block">
        <div className="px-2 pb-3">
          <div className="font-semibold">{project.name}</div>
          <div className="text-xs text-[var(--text-muted)]">{project.visibility}</div>
        </div>
        <p className="px-2 text-[10px] uppercase text-[var(--text-muted)]">Channels</p>
        {channels.map((channel) => (
          <Link
            key={channel.id}
            href={`/p/${project.slug}/channels/${channel.id}`}
            className="block rounded-control px-2 py-1 hover:bg-[var(--bg-hover)]"
          >
            #{channel.name}
          </Link>
        ))}
        <p className="mt-4 px-2 text-[10px] uppercase text-[var(--text-muted)]">Project</p>
        {links.map(([label, href]) => (
          <Link key={href} href={href} className="block rounded-control px-2 py-1 hover:bg-[var(--bg-hover)]">
            {label}
          </Link>
        ))}
      </aside>
      <div className="min-w-0 flex-1">{children}</div>
      <aside className="hidden w-72 shrink-0 border-l border-[var(--border-subtle)] bg-[var(--bg-sidebar)] p-4 xl:block">
        <h2 className="text-xs uppercase text-[var(--text-muted)]">Members</h2>
        <ul className="mt-2 space-y-1">
          {members.map((member) => (
            <li key={member.userId} className="flex justify-between text-sm">
              <span>{member.displayName}</span>
              <span className="text-[var(--text-muted)]">{member.role}</span>
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}
