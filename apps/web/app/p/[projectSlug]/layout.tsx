import { AppFrame } from '../../../components/tanduna/Frame';
import { ProjectSidebar, ProjectTabs } from '../../../components/tanduna/ProjectNavigation';
import { currentActor } from '../../../lib/actor';
import { getApp } from '../../../lib/app-instance';
import { loadOrNotFound } from '../../../lib/not-found';
import { listActorProjects, loadProjectWorkspace } from '../../../lib/scoped';

/**
 * Workspace chrome for everything under /p/[slug]: one stable sidebar with the
 * project's identity, grouped sections and channels, and a content panel where
 * each page renders its own location bar. On small screens the sections stay
 * visible as a strip under the top bar. No marketing masthead and no second
 * identity strip.
 */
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
  // Private, forbidden and missing projects collapse to the same 404 before anything renders.
  const { project, channels, members, rail } = await loadOrNotFound(() =>
    loadProjectWorkspace(app, projectSlug, user?.id ?? null),
  );
  const unread = user && members.some((member) => member.userId === user.id)
    ? await loadOrNotFound(() => app.listChannelUnread(project.slug, user.id)) : null;
  const counts = new Map(unread?.channels.map(({ channel, readState }) => [channel.id, readState?.unreadCount ?? 0]));
  const navigationChannels = channels.map((channel) => ({ ...channel, unreadCount: counts.get(channel.id) ?? 0 }));
  const yourProjects = user ? await listActorProjects(app, user.id) : undefined;
  const viewer = user ? { displayName: user.displayName, username: user.username } : null;

  return (
    <AppFrame
      viewer={viewer}
      sidebar={
        <ProjectSidebar
          project={project}
          channels={navigationChannels}
          switcher={rail}
          viewer={viewer}
          yourProjects={yourProjects?.map((item) => ({ slug: item.slug, name: item.name, visibility: item.visibility }))}
        />
      }
      subnav={<ProjectTabs slug={project.slug} />}
    >
      {children}
    </AppFrame>
  );
}
