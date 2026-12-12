import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { AppFrame } from '../../../../components/tanduna/Frame';
import { GitHubRepositoryConnection } from '../../../../components/tanduna/GitHubRepositoryConnection';
import { Bar, ContentTitle, Group } from '../../../../components/tanduna/LocationBar';
import { ProjectBar } from '../../../../components/tanduna/ProjectNav';
import { QuestRuleSetting } from '../../../../components/tanduna/QuestRuleSetting';
import { isPublicProject } from '../../../../components/tanduna/labels';
import { currentActor } from '../../../../lib/actor';
import { navigationViewer } from '../../../../lib/navigation-viewer';
import { getApp } from '../../../../lib/app-instance';
import { authReturnEntry } from '../../../../lib/auth-return';
import { publicRepositoryConnection } from '../../../../lib/github-connection-handlers';
import { loadOrNotFound } from '../../../../lib/not-found';
import { pageTitle, publicMetadata } from '../../../../lib/page-title';
import { setQuestRuleAction } from './quest-rule-actions';

type Params = Promise<{ projectSlug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { projectSlug } = await params;
  return publicMetadata(async (app) => ({
    title: pageTitle('Settings', (await app.getPublicProject(projectSlug, null)).name),
  }));
}

/** What a maintainer can change in a project. The server checks each change again when it is saved. */
export default async function ProjectSettings({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: Promise<{ github?: string }>;
}) {
  const { projectSlug } = await params;
  const user = await currentActor();
  const app = await getApp();
  const project = await loadOrNotFound(() => app.getPublicProject(projectSlug, user?.id ?? null));
  if (!user) redirect(authReturnEntry('/auth/sign-in', `/projects/${project.slug}/settings`));
  const [capabilities, canEditDetails, plan] = await Promise.all([
    app.capabilitiesFor(user.id, project),
    app.canEditProjectIdentity(user.id, project.slug),
    app.getQuestPlanCapability(user.id, project.slug),
  ]);
  const canConnect = capabilities.has('repo.connect');
  const canConfigure = capabilities.has('project.configure');
  // Someone with nothing to change here has the project page.
  if (!canConnect && !canConfigure && !canEditDetails && !plan.canPreview) notFound();
  const isPublic = isPublicProject(project);
  const [connection, viewer] = await Promise.all([
    loadOrNotFound(() => app.getProjectRepositoryConnection(project.slug, user.id)),
    navigationViewer(user),
  ]);
  // The rule only bites on a published public project with a connected repository.
  const questRule =
    connection && isPublic && project.status !== 'DRAFT'
      ? await loadOrNotFound(() => app.getQuestRule(project.slug, user.id))
      : null;
  const { github } = await searchParams;
  const editors = [
    canEditDetails
      ? { href: `/projects/${project.slug}/settings/details`, label: 'Name and category', hint: 'Name, tagline and category.' }
      : null,
    canConfigure && isPublic
      ? { href: `/projects/${project.slug}/settings/story`, label: 'Story', hint: 'The description and links on the project page.' }
      : null,
    canConfigure
      ? { href: `/projects/${project.slug}/settings/roadmap`, label: 'Roadmap', hint: 'Vision, long-term goals and quarterly milestones.' }
      : null,
    plan.canPreview
      ? { href: `/projects/${project.slug}/settings/plan`, label: 'Waves and prerequisites', hint: 'Group quests, set dates and review what can start.' }
      : null,
    canConfigure ? { href: `/projects/${project.slug}/settings/images`, label: 'Images', hint: 'The cover and the gallery.' } : null,
  ].filter((editor) => editor !== null);

  return (
    <AppFrame
      viewer={viewer}
      subnav={<ProjectBar project={project} canManage={canConnect} />}
    >
      <Bar crumbs={[{ label: project.name, href: `/projects/${project.slug}` }, { label: 'Settings' }]} />
      <main className="td-content td-content-narrow td-settings">
        <ContentTitle
          title="Settings"
          sub={project.name}
          actions={<Link href={`/projects/${project.slug}`} className="td-btn">View project</Link>}
        />
        <div className="td-box mt-6">
          <GitHubRepositoryConnection
            key={project.slug}
            projectSlug={project.slug}
            initialConnection={publicRepositoryConnection(connection)}
            canConnect={canConnect}
            enabled={process.env.GITHUB_CONNECTION_MODE === 'live'}
            {...(github ? { callbackStatus: github } : {})}
          />
        </div>
        {questRule?.canChange ? (
          <QuestRuleSetting
            projectSlug={project.slug}
            requireQuest={questRule.requireQuest}
            action={setQuestRuleAction}
          />
        ) : null}
        {editors.length > 0 ? (
          <Group id="project-page-title" title="Project page">
            <ul className="td-list">
              {editors.map((editor) => (
                <li key={editor.href} className="td-row">
                  <div className="td-row-main">
                    <Link href={editor.href} className="td-row-title td-editor-link">
                      {editor.label}
                    </Link>
                    <span className="td-row-sub">{editor.hint}</span>
                  </div>
                </li>
              ))}
            </ul>
          </Group>
        ) : null}
      </main>
    </AppFrame>
  );
}
