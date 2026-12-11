import Link from 'next/link';
import { Empty } from '../../../../../../components/tanduna/Empty';
import { IssuePicker } from '../../../../../../components/tanduna/IssuePicker';
import { Bar, ContentTitle } from '../../../../../../components/tanduna/LocationBar';
import { TaskCreateForm } from '../../../../../../components/tanduna/TaskCreateForm';
import { requireActor } from '../../../../../../lib/actor';
import { getApp } from '../../../../../../lib/app-instance';
import { questFromIssue, questStart, type QuestStart } from '../../../../../../lib/issue-quest';
import { loadOrNotFound } from '../../../../../../lib/not-found';
import { createQuestAction } from './actions';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'New quest' };

export default async function NewTask({ params, searchParams }: {
  params: Promise<{ projectSlug: string }>;
  searchParams: Promise<{ from?: string | string[]; issue?: string | string[] }>;
}) {
  const { projectSlug } = await params;
  const search = await searchParams;
  const user = await requireActor();
  const app = await getApp();
  const project = await loadOrNotFound(() => app.getPublicProject(projectSlug, user.id));
  const capabilities = await app.capabilitiesFor(user.id, project);
  const repository = await app.getProjectRepositoryConnection(project.slug, user.id);
  const canCreate = capabilities.has('task.create');
  const issuesFrom = canCreate && repository?.visibility === 'PUBLIC' ? repository.fullName : null;
  const start: QuestStart = issuesFrom ? await questStart(app, user.id, project.slug, issuesFrom, search) : { step: 'write', issue: null };
  const base = `/projects/${project.slug}/quests/new`;
  return <>
    <Bar crumbs={[{ label: project.name, href: `/projects/${project.slug}` }, { label: 'Quests', href: `/projects/${project.slug}/quests` }, { label: 'New quest' }]} />
    <main className={canCreate && start.step === 'write' ? 'td-content td-content-wide' : 'td-content td-content-narrow'}>
      <ContentTitle
        title="New quest"
        sub="Describe one change and how a contributor can prove it works."
        actions={issuesFrom && start.step === 'write' && !start.issue ? (
          <Link className="td-btn" href={`${base}?from=issues`} prefetch={false}>Start from an issue</Link>
        ) : null}
      />
      {!canCreate ? (
        <div className="mt-6"><Empty title="A maintainer can create this quest." body="Ask a project maintainer to add the work."
          actions={<Link href={`/projects/${project.slug}/quests`} className="td-btn td-btn-sm">Back to quests</Link>} /></div>
      ) : start.step === 'pick' ? (
        <IssuePicker base={base} repository={issuesFrom!} issues={start.issues} problem={start.problem} />
      ) : <>
        {start.issue ? (
          <div className="td-notice mt-6" data-tone="accent" role="status">
            <p>Filled in from <a href={start.issue.url}>issue #{start.issue.number}</a>. Add the goal and the acceptance criteria. Nothing is saved yet.</p>
            <p><Link href={`${base}?from=issues`}>Pick another issue</Link></p>
          </div>
        ) : null}
        <TaskCreateForm key={start.issue?.number ?? 'blank'} action={createQuestAction} slug={project.slug}
          repository={repository?.fullName ?? null} initial={start.issue ? questFromIssue(start.issue) : undefined} />
      </>}
    </main>
  </>;
}
