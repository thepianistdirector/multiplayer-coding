import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { SiteFrame } from '../../../../components/tanduna/Frame';
import { GitHubRepositoryConnection } from '../../../../components/tanduna/GitHubRepositoryConnection';
import { ContentTitle, Group } from '../../../../components/tanduna/LocationBar';
import { ProjectBar } from '../../../../components/tanduna/ProjectNav';
import { QuestRuleSetting } from '../../../../components/tanduna/QuestRuleSetting';
import { isPublicProject } from '../../../../components/tanduna/labels';
import { currentActor } from '../../../../lib/actor';
import { getApp } from '../../../../lib/app-instance';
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
  if (!user) notFound();
  const [capabilities, canEditDetails] = await Promise.all([
    app.capabilitiesFor(user.id, project),
    app.canEditProjectIdentity(user.id, project.slug),
  ]);
  const canConnect = capabilities.has('repo.connect');
  const canConfigure = capabilities.has('project.configure');
  // Someone with nothing to change here has the project page.
  if (!canConnect && !canConfigure && !canEditDetails) notFound();
  const isPublic = isPublicProject(project);
  const connection = await loadOrNotFound(() => app.getProjectRepositoryConnection(project.slug, user.id));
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
    canConfigure ? { href: `/projects/${project.slug}/settings/images`, label: 'Images', hint: 'The cover and the gallery.' } : null,
  ].filter((editor) => editor !== null);

  return (
    <SiteFrame
      viewer={{ displayName: user.displayName, username: user.username }}
      subnav={<ProjectBar project={project} canManage={canConnect} />}
      footer={false}
    >
      {/* Same left edge as the project bar above it. */}
      <main className="td-wrap pt-8 pb-16">
        <div className="max-w-[720px]">
          <ContentTitle title="Settings" sub={`What you can change in ${project.name}.`} />
          <div className="mt-6 rounded-lg border border-[var(--border-subtle)] p-4">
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
                      <Link href={editor.href} className="td-row-title">
                        {editor.label}
                      </Link>
                      <span className="td-row-sub">{editor.hint}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </Group>
          ) : null}
        </div>
      </main>
    </SiteFrame>
  );
}
