import Link from 'next/link';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { capabilitiesForProjectRole, isDomainError, type ProjectRole } from '@multiplayer/domain';
import { TASK_EFFORT_LEVELS, type TaskModelOption, type TaskModelRequirement } from '@multiplayer/server';
import { Avatar } from '../../../../../components/tanduna/Avatar';
import { Empty } from '../../../../../components/tanduna/Empty';
import { Icon } from '../../../../../components/tanduna/Icon';
import { Bar, ContentTitle, Group } from '../../../../../components/tanduna/LocationBar';
import { PlainMarkdown } from '../../../../../components/tanduna/PlainMarkdown';
import type { SavedTask } from '../../../../../components/tanduna/PublicTaskBrief';
import briefStyles from '../../../../../components/tanduna/PublicTaskBrief.module.css';
import { SubmitButton } from '../../../../../components/tanduna/SubmitButton';
import { StatusTag, Tag } from '../../../../../components/tanduna/Tag';
import { ModelRequirementList, modelName, providerName } from '../../../../../components/tanduna/TaskModel';
import { formatMoment } from '../../../../../components/tanduna/PollPolicy';
import { humanize, isOpenTask, plural } from '../../../../../components/tanduna/labels';
import { currentActor, requireActor } from '../../../../../lib/actor';
import { getApp, saveApp } from '../../../../../lib/app-instance';
import { loadOrNotFound } from '../../../../../lib/not-found';
import { loadProjectWorkspace } from '../../../../../lib/scoped';

/** Same words the downloaded brief uses for absent values, so page and file agree. */
const NOT_CONFIGURED = 'Not configured';
const NONE_SAVED = 'None saved';

const UNDERWAY = new Set(['IN_PROGRESS', 'BLOCKED', 'IN_REVIEW']);

const MODEL_SUGGESTIONS = [
  ['openai', 'gpt-6-astra'],
  ['openai', 'gpt-5.6-sol'],
  ['anthropic', 'claude-fable-5-1'],
  ['anthropic', 'claude-opus-5'],
  ['anthropic', 'claude-sonnet-5'],
  ['google', 'gemini-3-pro'],
] as const;

function taskPath(slug: string, taskId: string): string {
  return `/p/${slug}/tasks/${taskId}`;
}

function refreshTask(slug: string, taskId: string): void {
  revalidatePath(taskPath(slug, taskId));
  revalidatePath(`/p/${slug}/tasks`);
  revalidatePath(`/p/${slug}`);
}

function isStaleError(error: unknown): boolean {
  return isDomainError(error) && (error.code === 'INVALID_STATE' || error.code === 'INVALID_INPUT');
}

async function claimAction(formData: FormData) {
  'use server';
  const user = await requireActor();
  const app = await getApp();
  const slug = String(formData.get('slug'));
  const taskId = String(formData.get('taskId'));
  const rawNote = formData.get('note');
  const note = typeof rawNote === 'string' && rawNote.trim() ? rawNote.trim().slice(0, 280) : null;
  try {
    await loadOrNotFound(() => app.claimTask(user.id, taskId, note));
  } catch (error) {
    if (isStaleError(error)) redirect(`${taskPath(slug, taskId)}?notice=taken`);
    throw error;
  }
  await saveApp(app);
  refreshTask(slug, taskId);
  redirect(`${taskPath(slug, taskId)}?notice=claimed`);
}

async function releaseAction(formData: FormData) {
  'use server';
  const user = await requireActor();
  const app = await getApp();
  const slug = String(formData.get('slug'));
  const taskId = String(formData.get('taskId'));
  try {
    await loadOrNotFound(() => app.releaseTaskClaim(user.id, taskId));
  } catch (error) {
    if (isStaleError(error)) redirect(`${taskPath(slug, taskId)}?notice=changed`);
    throw error;
  }
  await saveApp(app);
  refreshTask(slug, taskId);
  redirect(`${taskPath(slug, taskId)}?notice=released`);
}

/**
 * Add, remove, save the note, or clear. Every intent is applied to the
 * requirement as currently saved (read under the same request), never to a copy
 * the form carried, so two maintainers editing at once cannot overwrite each
 * other's rows. Invalid input keeps the saved requirement untouched.
 */
async function modelRequirementAction(formData: FormData) {
  'use server';
  const user = await requireActor();
  const app = await getApp();
  const slug = String(formData.get('slug'));
  const taskId = String(formData.get('taskId'));
  const path = taskPath(slug, taskId);
  const removeRaw = formData.get('remove');
  const intent = removeRaw !== null ? 'remove' : String(formData.get('intent') ?? 'save');

  const { task } = await loadOrNotFound(() => app.getScopedTask(slug, taskId, user.id));
  const current = task.modelRequirement ?? null;
  let allowed: TaskModelOption[] = current ? [...current.allowed] : [];

  if (intent === 'remove') {
    // A row is named by provider+model, not by position, so a stale form cannot drop the wrong one.
    let target: unknown;
    try {
      target = JSON.parse(String(removeRaw));
    } catch {
      redirect(`${path}?notice=model-invalid`);
    }
    if (!Array.isArray(target) || typeof target[0] !== 'string' || typeof target[1] !== 'string') {
      redirect(`${path}?notice=model-invalid`);
    }
    const [provider, model] = target as [string, string];
    allowed = allowed.filter((option) => !(option.provider === provider && option.model === model));
  } else if (intent === 'add') {
    const provider = String(formData.get('provider') ?? '').trim();
    const model = String(formData.get('model') ?? '').trim();
    const effort = String(formData.get('minEffort') ?? '');
    if (!provider || !model) redirect(`${path}?notice=model-missing`);
    if (effort !== '' && !(TASK_EFFORT_LEVELS as readonly string[]).includes(effort)) {
      redirect(`${path}?notice=model-invalid`);
    }
    if (allowed.length >= 8) redirect(`${path}?notice=model-full`);
    const minEffort = effort === '' ? null : (effort as TaskModelOption['minEffort']);
    allowed = [
      ...allowed.filter((option) => !(option.provider === provider && option.model === model)),
      { provider, model, minEffort },
    ];
  }
  const rawNote = formData.get('modelNote');
  const note = typeof rawNote === 'string' && rawNote.trim() ? rawNote.trim().slice(0, 280) : null;
  const requirement: TaskModelRequirement | null =
    intent === 'clear' || allowed.length === 0 ? null : { allowed, note };
  try {
    await loadOrNotFound(() => app.setTaskModelRequirement(user.id, taskId, requirement));
  } catch (error) {
    if (isStaleError(error)) redirect(`${path}?notice=model-invalid`);
    throw error;
  }
  await saveApp(app);
  refreshTask(slug, taskId);
  redirect(`${path}?notice=${intent === 'clear' ? 'model-cleared' : 'model-saved'}`);
}

function missingFields(task: SavedTask): string[] {
  const fields = task.fields;
  const missing: string[] = [];
  if (fields.repositoryId === null) missing.push('repository');
  if (fields.baseSha === null) missing.push('base commit');
  if (fields.allowedPaths.length === 0) missing.push('allowed paths');
  if (fields.acceptanceCriteria.length === 0) missing.push('acceptance criteria');
  if (fields.requiredCommands.length === 0) missing.push('required commands');
  return missing;
}

/** One line for the header, from status alone. */
function stateLine(task: SavedTask): string {
  if (task.status === 'DONE') return 'Done.';
  if (task.status === 'CANCELLED') return 'Cancelled.';
  if (task.status === 'READY') return 'Ready for a contributor.';
  if (task.status === 'CLAIMED') return 'Taken. Work has not started.';
  if (UNDERWAY.has(task.status)) return `${humanize(task.status)}.`;
  return 'Planned. Not yet marked ready.';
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
  claimed: { tone: 'success', text: <><b>You took this task.</b> Others see it as taken until you release it.</> },
  released: { tone: 'accent', text: <><b>Released.</b> The task is open again.</> },
  taken: { tone: 'danger', text: <><b>Someone else took it first.</b> The page shows who.</> },
  changed: { tone: 'accent', text: <><b>This task changed since you loaded it.</b> Your last action was not applied.</> },
  'model-saved': { tone: 'success', text: <><b>Model requirement saved.</b> The brief now carries it.</> },
  'model-cleared': { tone: 'accent', text: <><b>Requirement cleared.</b> Any model may do this task.</> },
  'model-missing': { tone: 'danger', text: <><b>Provider and model are both needed</b> to add an allowed model.</> },
  'model-full': { tone: 'danger', text: <><b>Eight allowed models is the limit.</b> Remove one first.</> },
  'model-invalid': { tone: 'danger', text: <><b>Could not save.</b> Nothing changed; check the values and try again.</> },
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
  const { members } = await loadOrNotFound(() => loadProjectWorkspace(app, projectSlug, viewerId));
  const membership = viewerId ? (members.find((member) => member.userId === viewerId) ?? null) : null;
  const caps = membership ? capabilitiesForProjectRole(membership.role as ProjectRole) : null;
  const canMaintain = caps?.has('task.create') ?? false;
  const canClaim = (caps?.has('channel.write') ?? false) && (task.status === 'BACKLOG' || task.status === 'READY');
  // Rows written before claims existed carry no field; treat both as unset.
  const claim = task.claim ?? null;
  const claimant = claim ? (members.find((member) => member.userId === claim.userId)?.displayName ?? claim.userId) : null;
  const mine = claim !== null && claim.userId === viewerId;
  const canRelease = claim !== null && task.status === 'CLAIMED' && (mine || canMaintain);
  const requirement = task.modelRequirement ?? null;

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
          { label: 'Tasks', href: tasksHref },
          { label: task.title },
        ]}
        meta={<span>rev {task.revision}</span>}
        actions={
          <>
            <Link href={publicHref} className="td-btn td-btn-ghost td-btn-sm">
              Public page
            </Link>
            <a href={briefHref} className="td-btn td-btn-sm" title="Download the saved brief (Markdown)">
              <Icon name="list" size={14} />
              Download brief
            </a>
            {canClaim && !claim ? (
              <form action={claimAction}>
                <input type="hidden" name="slug" value={project.slug} />
                <input type="hidden" name="taskId" value={task.id} />
                <SubmitButton pendingLabel="Taking…" className="td-btn td-btn-primary td-btn-sm">
                  <Icon name="check" size={14} />
                  Take this task
                </SubmitButton>
              </form>
            ) : null}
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
              <StatusTag kind="task" status={task.status} />
              <Tag dot={false}>Revision {task.revision}</Tag>
              {requirement ? (
                <Tag tone="info" dot={false}>
                  {requirement.allowed.length === 1
                    ? modelName(requirement.allowed[0]!)
                    : `${requirement.allowed.length} allowed models`}
                </Tag>
              ) : null}
            </>
          }
          sub={stateLine(task)}
        />

        <div className="td-split mt-6">
          <div>
            <Group id="objective-title" title="Objective" flush>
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
                <Empty align="start" title="No acceptance criteria saved." body="Ask a maintainer what done means before starting." />
              )}
            </Group>
          </div>

          <aside aria-label="Task properties">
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
                  </div>
                  {canRelease ? (
                    <form action={releaseAction}>
                      <input type="hidden" name="slug" value={project.slug} />
                      <input type="hidden" name="taskId" value={task.id} />
                      <SubmitButton pendingLabel="Releasing…" className="td-btn td-btn-ghost td-btn-sm">
                        Release
                      </SubmitButton>
                    </form>
                  ) : null}
                </div>
              ) : canClaim ? (
                <form action={claimAction} className="td-box grid gap-2">
                  <input type="hidden" name="slug" value={project.slug} />
                  <input type="hidden" name="taskId" value={task.id} />
                  <p className="td-box-title">Nobody yet</p>
                  <p className="td-box-text">Take it so others know it is being worked on. Release it any time before work starts.</p>
                  <input
                    className="td-input"
                    name="note"
                    maxLength={280}
                    placeholder="Optional note: which agent, when you expect a PR…"
                    aria-label="Note for the team"
                  />
                  <div>
                    <SubmitButton pendingLabel="Taking…">Take this task</SubmitButton>
                  </div>
                </form>
              ) : (
                <p className="td-more !mt-0">
                  {!user ? (
                    <>
                      Nobody yet. <Link href="/auth/sign-in">Sign in</Link> and join the project to take it.
                    </>
                  ) : !membership ? (
                    <>
                      Nobody yet. <Link href={`/projects/${project.slug}`}>Join the project</Link> to take it.
                    </>
                  ) : isOpenTask(task.status) ? (
                    'Nobody yet.'
                  ) : (
                    'Closed.'
                  )}
                </p>
              )}
            </section>

            <Group id="model-title" title="Model">
              {requirement ? (
                <ModelRequirementList requirement={requirement} />
              ) : (
                <p className="td-more !mt-0">Any model. The maintainer has not set a requirement.</p>
              )}
              {canMaintain ? (
                <details className="td-details mt-3">
                  <summary>{requirement ? 'Edit requirement' : 'Require a model'}</summary>
                  <div className="td-details-body">
                    <form action={modelRequirementAction} className="td-model-form">
                      <input type="hidden" name="slug" value={project.slug} />
                      <input type="hidden" name="taskId" value={task.id} />
                      {requirement && requirement.allowed.length > 0 ? (
                        <ul className="td-model-list">
                          {requirement.allowed.map((option, index) => (
                            <li key={index} className="!flex items-center justify-between gap-2">
                              <span className="td-model-meta">
                                {providerName(option.provider)} · {option.model}
                                {option.minEffort ? ` · ${option.minEffort}+` : ''}
                              </span>
                              <button
                                type="submit"
                                name="remove"
                                value={JSON.stringify([option.provider, option.model])}
                                className="td-btn td-btn-ghost td-btn-sm"
                              >
                                Remove
                              </button>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      <div className="td-model-form-row">
                        <input className="td-input" name="provider" list="task-providers" placeholder="Provider" aria-label="Provider" />
                        <input className="td-input" name="model" list="task-models" placeholder="Model id" aria-label="Model id" />
                        <select className="td-input" name="minEffort" aria-label="Minimum effort" defaultValue="">
                          <option value="">Any effort</option>
                          {TASK_EFFORT_LEVELS.map((level) => (
                            <option key={level} value={level}>
                              {level}+
                            </option>
                          ))}
                        </select>
                      </div>
                      <datalist id="task-providers">
                        <option value="openai" />
                        <option value="anthropic" />
                        <option value="google" />
                      </datalist>
                      <datalist id="task-models">
                        {MODEL_SUGGESTIONS.map(([provider, model]) => (
                          <option key={model} value={model}>
                            {providerName(provider)}
                          </option>
                        ))}
                      </datalist>
                      <input
                        className="td-input"
                        name="modelNote"
                        maxLength={280}
                        defaultValue={requirement?.note ?? ''}
                        placeholder="Optional note for contributors"
                        aria-label="Note for contributors"
                      />
                      <div className="td-form-actions">
                        <SubmitButton pendingLabel="Saving…" name="intent" value="add">
                          Add allowed model
                        </SubmitButton>
                        {requirement ? (
                          <>
                            <button type="submit" name="intent" value="save" className="td-btn td-btn-sm">
                              Save note
                            </button>
                            <button type="submit" name="intent" value="clear" className="td-btn td-btn-ghost td-btn-sm">
                              Clear requirement
                            </button>
                          </>
                        ) : null}
                      </div>
                    </form>
                  </div>
                </details>
              ) : null}
            </Group>

            <Group id="repository-title" title="Repository">
              <dl className="td-rules">
                <Fact label="Repository" empty={fields.repositoryId === null}>
                  {fields.repositoryId === null ? NOT_CONFIGURED : <code className={briefStyles.mono}>{fields.repositoryId}</code>}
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

            <Group id="validation-title" title="Validation">
              <p className="td-more !mt-0 mb-1">Required commands</p>
              <CodeList values={fields.requiredCommands} ordered />
              <dl className="td-rules mt-3">
                <Fact label="Expected artifact" empty={fields.expectedArtifactType === null}>
                  {fields.expectedArtifactType === null ? NOT_CONFIGURED : humanize(fields.expectedArtifactType)}
                </Fact>
                <Fact label="Task ID">
                  <code className={briefStyles.mono}>{task.id}</code>
                </Fact>
              </dl>
              <p className="td-more">
                {plural(criteria.length, 'acceptance criterion', 'acceptance criteria')} · <Link href={tasksHref}>All tasks</Link>
              </p>
            </Group>
          </aside>
        </div>
      </main>
    </>
  );
}
