import Link from 'next/link';
import { ProjectProgress } from '../../../../components/tanduna/ProjectProgress';
import { ProjectProgressBaseline } from '../../../../components/tanduna/ProjectProgressBaseline';
import { projectProgressDisplay } from '../../../../lib/project-progress';
import { progressBaselineDisplay } from '../../../../lib/project-progress-baseline';
import { confirmOriginalPlan } from './actions';
import { SiteFrame } from '../../../../components/tanduna/Frame';
import { PublishedTaskPlanPage } from '../../../../components/tanduna/PublishedTaskPlanPage';
import { HumanRoadmap, type HumanRoadmapPlan } from '../../../../components/tanduna/HumanRoadmap';
import roadmapStyles from '../../../../components/tanduna/HumanRoadmap.module.css';
import { Icon } from '../../../../components/tanduna/Icon';
import { currentActor } from '../../../../lib/actor';
import { getApp } from '../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../lib/not-found';
import {
  readRoadmapTaskCursor,
  roadmapPlanFragment,
  type RoadmapListedPlanCursor,
  type RoadmapQuery,
} from '../../../../lib/published-task-plan-page';

/** Full task records per plan on one page of the technical plan list. */
const TASK_PAGE_SIZE = 50;
/** Quests per plan read for the plain-language wave list when the technical list is closed (the backend maximum). */
const QUEST_LIST_SIZE = 100;

/**
 * Published plans keep their own frozen ordering; separate polls do not form a global wave sequence.
 *
 * The route reads the plan headers (the existing page of at most ten) and then one
 * page of at most fifty frozen tasks per listed plan, never a whole publication.
 * Each listed plan has its own task cursor in the query, `taskCursor.<publication id>`,
 * beside the existing header `cursor`; links keep every other listed plan where it is.
 * Each plan's article is the native fragment target of its own task-page links: it has
 * an id and `tabIndex={-1}` so the browser scrolls to and focuses it without JS, and
 * `scroll-mt-20` (5rem, 70px at the app's 14px root font) keeps it below the sticky
 * 64px site header at every width.
 */
export default async function PublishedRoadmapPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string }>;
  searchParams: Promise<RoadmapQuery>;
}) {
  const { projectSlug } = await params,
    query = await searchParams;
  const actor = await currentActor(),
    app = await getApp();
  const viewerId = actor?.id ?? null;
  const project = await loadOrNotFound(() => app.getPublicProject(projectSlug, viewerId));
  const raw = Array.isArray(query.cursor) ? query.cursor[0] : query.cursor;
  // The technical plan list renders every frozen instruction, so it is only rendered on request
  // (or when a plan or task page cursor in the query shows the reader is paging through it).
  const showPlans =
    Boolean(raw) || query.plans === '1' || Object.keys(query).some((key) => key.startsWith('taskCursor.'));
  const pageSize = showPlans ? TASK_PAGE_SIZE : QUEST_LIST_SIZE;
  const [result, projectProgress, capabilities, roadmap] = await Promise.all([
    loadOrNotFound(() => app.listPublishedTaskPlanHeaders(projectSlug, viewerId, raw ? { cursor: raw } : {})),
    loadOrNotFound(() => app.getProjectProgress(projectSlug, viewerId)),
    actor ? app.capabilitiesFor(actor.id, project) : Promise.resolve(null),
    loadOrNotFound(() => app.getProjectRoadmap(projectSlug, viewerId)),
  ]);
  const listed = await Promise.all(
    result.plans.map(async (plan) => {
      const request = readRoadmapTaskCursor(query, plan.id);
      const page = await loadOrNotFound(() =>
        app.getPublishedTaskPlanTaskPage(
          projectSlug,
          plan.id,
          viewerId,
          request.cursor === null ? { pageSize } : { pageSize, cursor: request.cursor },
        ),
      );
      return { plan, request, page };
    }),
  );
  // Only cursors the backend accepted travel on; a reset or malformed one is not repeated in links.
  const cursors: RoadmapListedPlanCursor[] = listed.map(({ plan, request, page }) => ({
    publicationId: plan.id,
    cursor: request.cursor !== null && !page.page.reset ? request.cursor : null,
  }));
  const headerCursor = raw && !result.reset ? raw : null;
  // The plain-language wave list reuses each plan's task page only when it is the first page; a plan
  // the reader paged further in the technical list points to that list instead of mixing pages.
  const humanPlans: HumanRoadmapPlan[] = listed.map(({ plan, request, page }) => ({
    header: plan,
    quests: (request.cursor !== null && !page.page.reset ? [] : page.tasks).map(({ task }) => {
      const current = page.currentTasks.find((item) => item.taskId === task.taskId);
      return {
        taskId: task.taskId,
        waveId: 'waveId' in task ? task.waveId : null,
        title: task.fields.title,
        goal: task.fields.goal,
        editedTitle: current?.editedTitle ?? null,
        movedTo: current?.movedTo ? { title: current.movedTo.title, href: `/p/${projectSlug}/proposals/${current.movedTo.proposalId}` } : null,
        status: current?.status ?? null,
      };
    }),
  }));
  const base = `/projects/${projectSlug}/roadmap`;
  // The plan list below explains an empty later page; on the first page this is the only notice.
  const emptyWaves = raw ? 'No waves on this page.' : 'No quest plan has been published yet.';
  const plansHref = `${base}?${new URLSearchParams([...(headerCursor ? [['cursor', headerCursor]] : []), ['plans', '1']]).toString()}`;
  return (
    <SiteFrame viewer={actor ? { displayName: actor.displayName, username: actor.username } : null}>
      <main className={`${roadmapStyles.page} min-w-0`}>
        <nav aria-label="Breadcrumb" className={roadmapStyles.crumbs}>
          <Link href="/explore">Explore</Link>
          <Icon name="chevron-right" size={12} />
          <Link href={`/projects/${projectSlug}`}>{project.name}</Link>
          <Icon name="chevron-right" size={12} />
          <span aria-current="page">Roadmap</span>
        </nav>
        <h1 className={roadmapStyles.title}>{project.name} roadmap</h1>
        <HumanRoadmap
          roadmap={roadmap.roadmap}
          plans={humanPlans}
          projectSlug={projectSlug}
          plansHref={plansHref}
          emptyNotice={emptyWaves}
        />
        {!showPlans && !result.plans.length ? null : !showPlans ? (
          <p className="border-t border-[var(--border-subtle)] pt-6">
            <Link className="td-link" href={`${base}?plans=1#published-plans`} prefetch={false}>
              Show the published quest plans
            </Link>{' '}
            <span className="td-muted text-sm">· full quest instructions, review and progress</span>
          </p>
        ) : (
        <section id="published-plans" aria-labelledby="published-plans-title" className="space-y-4 border-t border-[var(--border-subtle)] pt-6">
        <h2 id="published-plans-title" className="text-lg font-medium">Published quest plans</h2>
        <p>Each approved poll has its own frozen waves and quest order.</p>
        <ProjectProgress summary={projectProgressDisplay(projectProgress)} />
        <ProjectProgressBaseline
          key={`${project.id}:${viewerId ?? 'anonymous'}`}
          projectSlug={project.slug}
          taskCount={projectProgress.progress.total}
          waveCount={projectProgress.waves.total}
          baseline={projectProgress.originalBaseline ? progressBaselineDisplay(projectProgress.originalBaseline) : null}
          canConfirm={capabilities?.has('project.configure') ?? false}
          action={confirmOriginalPlan.bind(null, project.slug)}
        />
        {result.reset ? (
          <p role="status" className="td-notice">
            That page no longer matches this roadmap. Showing the latest published plans.
          </p>
        ) : null}
        {!result.plans.length ? (
          <p className="td-notice">
            {raw
              ? 'No published plans are on this page. Return to the latest plans to continue.'
              : 'No quest plan has been published yet.'}
          </p>
        ) : null}
        {listed.map(({ plan, request, page }) => (
          <article
            key={plan.id}
            id={roadmapPlanFragment(plan.id)}
            tabIndex={-1}
            className="min-w-0 scroll-mt-20 space-y-4 border-t border-[var(--border-subtle)] pt-6 outline-none"
          >
            <h2 className="text-lg font-medium break-words">
              <Link
                className="td-link"
                href={`/p/${projectSlug}/proposals/${plan.proposalId}`}
                prefetch={false}
              >
                {plan.title}
              </Link>
            </h2>
            <p className="text-sm td-muted">
              Published {new Date(plan.publishedAt).toISOString().slice(0, 10)} · Wave numbering belongs to this plan.
            </p>
            <PublishedTaskPlanPage
              page={page}
              optionLabel=""
              projectSlug={projectSlug}
              navigation={{ base, headerCursor, plans: cursors, reset: request.malformed }}
            />
          </article>
        ))}
        {result.nextCursor || raw ? (
          <nav aria-label="Published plan pages" className="flex flex-wrap gap-3">
            {raw ? (
              <Link className="td-btn td-btn-sm" href={`${base}?plans=1`} prefetch={false}>
                Latest plans
              </Link>
            ) : null}
            {result.nextCursor ? (
              <Link
                className="td-btn td-btn-sm"
                href={`${base}?cursor=${encodeURIComponent(result.nextCursor)}`}
                prefetch={false}
              >
                Older plans
              </Link>
            ) : null}
          </nav>
        ) : null}
        </section>
        )}
      </main>
    </SiteFrame>
  );
}
