import { TaskPlanningRequirementsView } from '../../../../../components/tanduna/TaskPlanningRequirementsView';
import { RepositoryName } from '../../../../../components/tanduna/RepositoryName';
import { taskWorkStatus } from '../../../../../lib/task-work-status';
import { legacyTaskCanBeSuperseded } from '../../../../../lib/task-supersession-form';
import { questCanBeClosed } from '../../../../../lib/task-close-form';
import { TaskSupersessionNotice } from '../../../../../components/tanduna/TaskSupersessionNotice';
import Link from 'next/link';
import { TASK_EFFORT_LEVELS } from '@multiplayer/server';
import type { ReactNode } from 'react';
import { capabilitiesForProjectRole, CLAIM_LASTS_MS, type ProjectRole } from '@multiplayer/domain';
import { Avatar } from '../../../../../components/tanduna/Avatar';
import { Empty } from '../../../../../components/tanduna/Empty';
import { Icon } from '../../../../../components/tanduna/Icon';
import { Bar, ContentTitle, Group } from '../../../../../components/tanduna/LocationBar';
import { PlainMarkdown } from '../../../../../components/tanduna/PlainMarkdown';
import type { SavedTask } from '../../../../../components/tanduna/PublicTaskBrief';
import briefStyles from '../../../../../components/tanduna/PublicTaskBrief.module.css';
import { TaskClaimForm, TaskModelForm } from '../../../../../components/tanduna/TaskForms';
import { claimAction, releaseAction, modelRequirementAction, markDoneAction, publishAction } from './actions';
import { SubmitButton } from '../../../../../components/tanduna/SubmitButton';
import { TaskPublicationWorkspace } from '../../../../../components/tanduna/TaskPublicationWorkspace';
import { loadTaskPrerequisites } from '../../../../../lib/task-prerequisites';
import { TaskPublicationStatus } from '../../../../../components/tanduna/TaskPublicationStatus';
import { submitTaskPublicationAction, reviewTaskPublicationAction, getTaskPublicationAction, withdrawTaskPublicationAction } from '../publication-actions';
import { publicationReviewMode, taskPublicationFrozen } from '../../../../../lib/task-publication-web';
import { StatusTag, Tag } from '../../../../../components/tanduna/Tag';
import { ModelRequirementList, modelName, ModelInstructionHelp } from '../../../../../components/tanduna/TaskModel';
import { formatMoment } from '../../../../../components/tanduna/PollPolicy';
import { humanize, isOpenTask } from '../../../../../components/tanduna/labels';
import { currentActor } from '../../../../../lib/actor';
import { getApp } from '../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../lib/not-found';
import { loadProjectWorkspace } from '../../../../../lib/scoped';

/** Same words the downloaded brief uses for absent values, so page and file agree. */
const NOT_CONFIGURED = 'Not configured';
const NONE_SAVED = 'None saved';

const UNDERWAY = new Set(['IN_PROGRESS', 'BLOCKED', 'IN_REVIEW']);

function taskPath(slug: string, taskId: string): string {
  return `/p/${slug}/tasks/${taskId}`;
}

function missingFields(task: SavedTask): string[] {
  const fields = task.fields;
  const missing: string[] = [];
  if (fields.repositoryId === null) missing.push('repository');
  if (fields.baseSha === null) missing.push('base commit');
  if (fields.allowedPaths.length === 0) missing.push('allowed paths');
  if (fields.acceptanceCriteria.length === 0) missing.push('acceptance criteria');
  const automated = task.planningRequirements?.verification?.automated;
  if (fields.requiredCommands.length === 0 && !automated?.commands.length && !automated?.notApplicableReason?.trim()) missing.push('proof commands');
  return missing;
}

/** One line for the header, from status alone. */
function stateLine(task: SavedTask): string {
  if (task.status === 'DONE') return 'Done.';
  if (task.status === 'CANCELLED') return 'Cancelled.';
  if (task.status === 'READY') return 'Ready for a contributor.';
  if (task.status === 'CLAIMED') return 'Claimed.';
  if (UNDERWAY.has(task.status)) return `${humanize(task.status)}.`;
  return 'Backlog. Claim it to take it on.';
}

function listWords(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

function Code({ value }: { value: string }) {
  return <code className={briefStyles.code}>{value}</code>;
}

function CodeList({ values, ordered = false }: { values: readonly string[]; ordered?: boolean }) {
  if (values.length === 0) return <p className="td-more !mt-1">{NONE_SAVED}</p>;
  const items = values.map((value, index) => (
    <li key={`${index}:${value}`}>
      <Code value={value} />
    </li>
  ));
  return ordered ? (
    <ol className={briefStyles.codeList} data-ordered="true">
      {items}
    </ol>
  ) : (
    <ul className={briefStyles.codeList}>{items}</ul>
  );
}

function Fact({ label, children, empty = false }: { label: string; children: ReactNode; empty?: boolean }) {
  return (
    <>
      <dt>{label}</dt>
      <dd className={empty ? 'text-[var(--text-muted)]' : undefined}>{children}</dd>
    </>
  );
}

const NOTICE: Record<string, { tone: 'success' | 'accent' | 'danger'; text: ReactNode }> = {
  published: { tone: 'success', text: <><b>Published.</b> It is on the quest board for anyone to claim.</> },
  done: { tone: 'success', text: <><b>Marked done.</b> It left the board, and quests waiting on it can be claimed.</> },
  'done-number': { tone: 'danger', text: <><b>Enter the pull request number,</b> for example 12.</> },
  claimed: { tone: 'success', text: <><b>You took this quest.</b> It’s yours for 48 hours, or as long as your pull request is open.</> },
  released: { tone: 'accent', text: <><b>Released.</b> The quest is open again.</> },
  taken: { tone: 'danger', text: <><b>Someone else took it first.</b> The page shows who.</> },
  changed: { tone: 'accent', text: <><b>This quest changed since you loaded it.</b> Your last action was not applied.</> },
  'model-saved': { tone: 'success', text: <><b>Model requirement saved.</b> The brief now carries it.</> },
  'model-cleared': { tone: 'accent', text: <><b>Requirement cleared.</b> No model instructions are saved.</> },
  'model-missing': { tone: 'danger', text: <><b>Provider and model are both needed</b> to add an allowed model.</> },
  'model-full': { tone: 'danger', text: <><b>Eight allowed models is the limit.</b> Remove one first.</> },
  'model-invalid': { tone: 'danger', text: <><b>Could not save.</b> Nothing changed; check the values and try again.</> },
  'requirements-saved': { tone: 'success', text: <><b>Planning requirements saved.</b> Publication review reads them.</> },
  'quest-closed': { tone: 'accent', text: <><b>Quest closed.</b> It is off the board; its text and your reason stay here.</> },
};

/**
 * Task page: the saved task in the project's own chrome. Objective, instructions
 * and acceptance criteria in the reading column; who is on it, which models may
 * do it, repository, scope and validation facts in the properties column.
 */
export default async function TaskPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string; taskId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { projectSlug, taskId } = await params;
  const query = await searchParams;
  const notice = Array.isArray(query.notice) ? query.notice[0] : query.notice;
  const user = await currentActor();
  const app = await getApp();
  const viewerId = user?.id ?? null;
  const { project, task } = await loadOrNotFound(() => app.getScopedTask(projectSlug, taskId, viewerId));
  const workspace = await loadOrNotFound(() => loadProjectWorkspace(app, projectSlug, viewerId));
  const { members } = workspace;
  const membership = viewerId ? (members.find((member) => member.userId === viewerId) ?? null) : null;
  const caps = membership ? capabilitiesForProjectRole(membership.role as ProjectRole) : null;
  const canMaintain = caps?.has('task.create') ?? false;
  const summaryRead = (async () => {
    const { task: taskSummary, pledges } = await loadOrNotFound(() => app.getScopedTaskView(projectSlug, taskId, viewerId));
    const prerequisites = await loadTaskPrerequisites(app, project.slug, taskSummary.publication?.dependsOnTaskIds ?? [], viewerId);
    return { taskSummary, prerequisites, pledgeCount: pledges.length };
  })();
  // Names the task's repository; an unreadable connection only falls back to the saved ID.
  const connectionRead = app.getProjectRepositoryConnection(projectSlug, viewerId).catch(() => null);
  const [{ taskSummary, prerequisites, pledgeCount }, connection] = await Promise.all([summaryRead, connectionRead]);
  const repositoryLink = connection && task.fields.repositoryId === connection.id ? { id: connection.id, fullName: connection.fullName, htmlUrl: connection.htmlUrl } : null;
  const frozen = taskPublicationFrozen(taskSummary.publication, Boolean(task.claim));
  // Only a draft, or a quest that came through a plan, has publication controls to show.
  const showPublication = taskSummary.publication?.state === 'DRAFT' || Boolean(taskSummary.publication?.publicationId);
  // Frozen editing notice only: effective task.create through the native capability
  // union (project role plus organization OWNER/ADMIN), so an org admin who is not an
  // explicit project member still sees the advice. Read only for signed-in frozen views.
  const canEditFrozen = frozen && viewerId !== null ? (await app.capabilitiesFor(viewerId, project)).has('task.create') : false;
  // Effective task.create (project role plus organization owner/admin), as the close route and server check.
  const canCloseQuest = questCanBeClosed(task, taskSummary.publication, pledgeCount) && Boolean(viewerId && (await app.capabilitiesFor(viewerId, project)).has('task.create'));
  const canSupersede = project.visibility === 'PUBLIC' && legacyTaskCanBeSuperseded(task, taskSummary.publication) && Boolean(viewerId && (await app.capabilitiesFor(viewerId, project)).has('task.create'));
  const publication = canMaintain && taskSummary.publication?.publicationId ? await loadOrNotFound(() => app.getTaskPublication(projectSlug, taskSummary.publication!.publicationId!, viewerId)) : null;
  const reviewMode = publicationReviewMode(app);
  const unpublished = taskSummary.publication?.state === 'DRAFT' || taskSummary.publication?.state === 'SUBMITTED';
  // Claiming a public quest joins the project, so someone signed in needs no membership first.
  const mayClaim = membership ? (caps?.has('channel.write') ?? false) : viewerId !== null && project.visibility === 'PUBLIC';
  const canClaim = !unpublished && mayClaim && (task.status === 'BACKLOG' || task.status === 'READY');
  const canMarkDone = canMaintain && !unpublished && !task.supersession && isOpenTask(task.status);
  const merged = task.completion ? `Merged in pull request #${task.completion.pullNumber}` : null;
  // Rows written before claims existed carry no field; treat both as unset.
  const claim = task.claim ?? null;
  const claimant = claim ? (members.find((member) => member.userId === claim.userId)?.displayName ?? claim.userId) : null;
  const mine = claim !== null && claim.userId === viewerId;
  // The Gauntlet bounces a pull request whose author is not the claim holder's linked GitHub account.
  const needsGitHub = mine && isOpenTask(task.status) && (await app.getSourceControlIdentity(viewerId!)) === null;
  const canRelease = claim !== null && task.status === 'CLAIMED' && (mine || canMaintain);
  const requirement = task.modelRequirement ?? null;
  // The server also refuses quests with pledge, run, build-slot or manifest history.
  const planningEditable = canMaintain && taskSummary.publication?.state === 'DRAFT' && !task.supersession && !claim && (task.status === 'BACKLOG' || task.status === 'READY');

  const fields = task.fields;
  const goal = fields.goal.trim();
  const body = fields.body.trim();
  const criteria = fields.acceptanceCriteria;
  const missing = missingFields(task);
  const tasksHref = `/p/${project.slug}/tasks`;
  const briefHref = `${taskPath(project.slug, task.id)}/brief`;
  const publicHref = `/projects/${project.slug}/tasks/${task.id}`;
  const shown = notice ? NOTICE[notice] : undefined;

  return (
    <>
      <Bar
        crumbs={[
          { label: project.name, href: `/p/${project.slug}` },
          { label: 'Quests', href: tasksHref },
          { label: task.title },
        ]}
        meta={<span>rev {task.revision}</span>}
        actions={
          <>
            {canMaintain && !frozen && !task.supersession ? (
              <Link href={`${taskPath(project.slug, task.id)}/edit`} className="td-btn td-btn-sm">
                Edit quest
              </Link>
            ) : null}
            {canSupersede ? <Link href={`${taskPath(project.slug, task.id)}/supersede`} className="td-btn td-btn-sm">Mark superseded</Link> : null}
            {canCloseQuest ? <Link href={`${taskPath(project.slug, task.id)}/close`} className="td-btn td-btn-sm">Close quest</Link> : null}
            <Link href={publicHref} className="td-btn td-btn-ghost td-btn-sm">
              {unpublished ? 'Preview page' : 'Public page'}
            </Link>
            <a href={briefHref} className="td-btn td-btn-sm" title="Download the saved brief (Markdown)">
              <Icon name="list" size={14} />
              Download brief
            </a>

          </>
        }
      />
      <main className="td-content td-content-wide">
        {shown ? (
          <p role="status" className="td-notice mb-4" data-tone={shown.tone}>
            {shown.text}
          </p>
        ) : null}
        <ContentTitle
          title={task.title}
          tags={
            <>
              <StatusTag kind="task" status={taskWorkStatus(task.status, taskSummary.publication)} />
              <Tag dot={false}>Revision {task.revision}</Tag>
              {requirement ? (
                <Tag tone="info" dot={false}>
                  {requirement.allowed.length === 1
                    ? modelName(requirement.allowed[0]!)
                    : `${requirement.allowed.length} model options`}
                </Tag>
              ) : null}
            </>
          }
          sub={task.supersession ? (task.supersession.kind === 'closed' ? 'Closed. Unavailable to claim.' : 'Superseded. Unavailable to claim.') : taskSummary.publication?.state === 'DRAFT' ? 'Draft. Only maintainers can see it until you publish it.' : taskSummary.publication?.state === 'SUBMITTED' ? 'Submitted for review.' : stateLine(task)}
        />

        <TaskSupersessionNotice slug={project.slug} supersession={task.supersession} />
        <div className="mt-4"><TaskPublicationStatus publication={taskSummary.publication ?? null} prerequisites={prerequisites} taskHrefBase={`/p/${project.slug}/tasks`} draftLabel={false} /></div>
        {frozen && canEditFrozen ? <p className="td-notice mt-4">{taskSummary.publication?.publicationId ? 'Submitted content is frozen. Create a new version to change it.' : 'The text is frozen while someone is working on it.'}</p> : null}
        <div className="td-split mt-6">
          <div>
            {canMaintain && !task.supersession && showPublication ? <Group id="publication-title" title="Quest publication" flush>
              {publication ? (
                <TaskPublicationWorkspace key={`${task.id}:${publication.id}`} initialTaskId={task.id} tasks={[]} prepareBase={`/p/${projectSlug}/proposals`} initialTaskEligible={false} polls={[]} initialPublication={publication} reviewAvailable={reviewMode === 'manual'} reviewMode={reviewMode} actions={{ submit: submitTaskPublicationAction.bind(null, projectSlug), review: reviewTaskPublicationAction.bind(null, projectSlug), get: getTaskPublicationAction.bind(null, projectSlug), withdraw: withdrawTaskPublicationAction.bind(null, projectSlug) }} />
              ) : (
                <form action={publishAction}>
                  <input type="hidden" name="slug" value={project.slug} />
                  <input type="hidden" name="taskId" value={task.id} />
                  <p className="td-more !mt-0 mb-3">Publishing puts it on the quest board for anyone to claim. The paths and proof commands are fixed from then on.</p>
                  <SubmitButton pendingLabel="Publishing…">Publish quest</SubmitButton>
                </form>
              )}
            </Group> : null}
            <Group id="objective-title" title="Objective" flush={!(canMaintain && !task.supersession && showPublication)}>
              {goal ? (
                <div className="max-w-[72ch]">
                  <PlainMarkdown source={goal} />
                </div>
              ) : (
                <Empty align="start" title="No objective saved." />
              )}
            </Group>

            <Group id="instructions-title" title="Work instructions">
              {body ? (
                <div className={`max-w-[72ch] ${briefStyles.prose}`}>
                  <PlainMarkdown source={body} />
                </div>
              ) : (
                <Empty align="start" title="No work instructions saved." />
              )}
            </Group>

            <Group id="criteria-title" title="Acceptance criteria" count={criteria.length}>
              {criteria.length > 0 ? (
                <ol className={briefStyles.criteria} role="list">
                  {criteria.map((criterion, index) => (
                    <li key={`${index}:${criterion}`}>
                      <p>{criterion}</p>
                    </li>
                  ))}
                </ol>
              ) : (
                <Empty align="start" title="No acceptance criteria saved." />
              )}
            </Group>
          </div>

          <aside aria-label="Quest properties">
            <section className="td-group !mt-0" aria-labelledby="claim-title">
              <div className="td-group-head">
                <h2 id="claim-title">Who’s on it</h2>
              </div>
              {claim && claimant ? (
                <div className="td-claim" data-mine={mine ? 'true' : undefined}>
                  <Avatar name={claimant} />
                  <div className="td-claim-main">
                    <span className="td-claim-name">{mine ? 'You' : claimant}</span>
                    <span className="td-claim-note">
                      {claim.note ? claim.note : `Since ${formatMoment(claim.claimedAt)}`}
                      {task.status !== 'CLAIMED' ? ` · ${humanize(task.status)}` : ''}
                    </span>
                    {task.status === 'CLAIMED' ? (
                      <span className="td-claim-note">
                        {Date.now() < claim.claimedAt + CLAIM_LASTS_MS
                          ? `Ends ${formatMoment(claim.claimedAt + CLAIM_LASTS_MS)} unless a pull request is open`
                          : 'Past 48 hours: only an open or merged pull request keeps it'}
                      </span>
                    ) : null}
                  </div>
                  {canRelease ? (
                    <TaskClaimForm action={releaseAction} slug={project.slug} taskId={task.id} release />
                  ) : null}
                </div>
              ) : null}
              {needsGitHub ? (
                <p className="td-notice mt-3 text-sm" data-tone="warning">
                  Link your GitHub account before you open the pull request: the Gauntlet bounces one whose author is not you.{' '}
                  <Link href="/app/settings/profile" className="td-link">
                    Link GitHub
                  </Link>
                </p>
              ) : null}
              {claim && claimant ? null : canClaim ? (
                <TaskClaimForm action={claimAction} slug={project.slug} taskId={task.id} />
              ) : (
                <p className="td-more !mt-0">
                  {task.supersession ? (task.supersession.kind === 'closed' ? 'Closed. Unavailable to claim.' : 'Superseded. Unavailable to claim.') : unpublished ? 'Claims open after publication.' : merged ? (
                    connection ? <a href={`${connection.htmlUrl}/pull/${task.completion!.pullNumber}`} className="td-link">{merged}</a> : merged
                  ) : !isOpenTask(task.status) ? (
                    'Closed.'
                  ) : !user ? (
                    <>
                      Nobody yet. <Link href="/auth/sign-in">Sign in</Link> to take it.
                    </>
                  ) : !membership ? (
                    <>
                      Nobody yet. <Link href={`/projects/${project.slug}`}>Join the project</Link> to take it.
                    </>
                  ) : (
                    'Nobody yet.'
                  )}
                </p>
              )}
              {canMarkDone ? (
                <details className="td-details mt-3">
                  <summary>Mark done</summary>
                  <form action={markDoneAction} className="td-details-body grid gap-2">
                    <input type="hidden" name="slug" value={project.slug} />
                    <input type="hidden" name="taskId" value={task.id} />
                    <p className="td-more !mt-0">For work you merged without a green Gauntlet check.</p>
                    <input className="td-input" name="pullNumber" inputMode="numeric" pattern="#?[0-9]+" required placeholder="Pull request number, like 12" aria-label="Pull request number" />
                    <div>
                      <SubmitButton pendingLabel="Saving…" className="td-btn td-btn-sm">Mark done</SubmitButton>
                    </div>
                  </form>
                </details>
              ) : null}
            </section>

            <Group id="model-title" title="Model instructions">
              {requirement ? (
                <ModelRequirementList requirement={requirement} />
              ) : (
                <p className="td-more !mt-0">No model instructions saved.</p>
              )}
              <ModelInstructionHelp />
              {canMaintain && !frozen && !task.supersession && taskSummary.publication?.state !== 'PUBLISHED' ? (
                <details className="td-details mt-3">
                  <summary>{requirement ? 'Edit instructions' : 'Set model instructions'}</summary>
                  <div className="td-details-body">
                    <TaskModelForm key={JSON.stringify(requirement)} action={modelRequirementAction} effortLevels={TASK_EFFORT_LEVELS} slug={project.slug} taskId={task.id} requirement={requirement} />
                  </div>
                </details>
              ) : null}
            </Group>

            <Group id="repository-title" title="Repository">
              <dl className="td-rules">
                <Fact label="Repository" empty={fields.repositoryId === null}>
                  {fields.repositoryId === null ? NOT_CONFIGURED : repositoryLink ? (
                    <a href={repositoryLink.htmlUrl} className="td-link break-words" title={repositoryLink.id}>
                      <RepositoryName fullName={repositoryLink.fullName} />
                    </a>
                  ) : <code className={briefStyles.mono}>{fields.repositoryId}</code>}
                </Fact>
                <Fact label="Base commit" empty={fields.baseSha === null}>
                  {fields.baseSha === null ? NOT_CONFIGURED : <code className={briefStyles.mono}>{fields.baseSha}</code>}
                </Fact>
              </dl>
              {missing.length > 0 ? (
                <p className="td-more">Not configured yet: {listWords(missing)}. Ask a maintainer before starting.</p>
              ) : null}
            </Group>

            <Group id="scope-title" title="Scope">
              <p className="td-more !mt-0 mb-1">Allowed paths</p>
              <CodeList values={fields.allowedPaths} />
              <p className="td-more mb-1">Excluded paths</p>
              <CodeList values={fields.prohibitedPaths} />
              <dl className="td-rules mt-3">
                <Fact label="Network">{humanize(fields.networkPolicy)}</Fact>
                <Fact label="Permissions" empty={fields.maxExecutionPermissions.length === 0}>
                  {fields.maxExecutionPermissions.length > 0 ? fields.maxExecutionPermissions.join(', ') : NONE_SAVED}
                </Fact>
              </dl>
            </Group>

            {task.planningRequirements ? <Group id="planning-title" title="Planning requirements"><TaskPlanningRequirementsView requirements={task.planningRequirements} evidence={task.planningSourceEvidence ?? null} connection={repositoryLink} />{planningEditable ? <p className="td-more"><Link className="td-link" href={`${taskPath(project.slug, task.id)}/requirements`}>Edit planning requirements</Link></p> : null}</Group> : planningEditable ? (
              <Group id="planning-title" title="Planning requirements">
                <p className="td-more !mt-0">Not set. They are optional.</p>
                <p className="td-more"><Link className="td-btn td-btn-sm" href={`${taskPath(project.slug, task.id)}/requirements`}>Set planning requirements</Link></p>
                <p className="td-more">Or let your agent save them with the MCP tool <code className={briefStyles.mono}>tanduna.tasks.set_requirements</code> (<Link className="td-link" href="/guide/connect-through-mcp">connect through MCP</Link>).</p>
              </Group>
            ) : null}

            <Group id="validation-title" title="Validation">
              <p className="td-more !mt-0 mb-1">Proof commands</p>
              <CodeList values={fields.requiredCommands} ordered />
              <dl className="td-rules mt-3">
                <Fact label="Expected artifact" empty={fields.expectedArtifactType === null}>
                  {fields.expectedArtifactType === null ? NOT_CONFIGURED : humanize(fields.expectedArtifactType)}
                </Fact>
                <Fact label="Quest ID">
                  <code className={briefStyles.mono}>{task.id}</code>
                </Fact>
              </dl>
              <p className="td-more">
                <Link href={tasksHref}>All quests</Link>
              </p>
            </Group>
          </aside>
        </div>
      </main>
    </>
  );
}
