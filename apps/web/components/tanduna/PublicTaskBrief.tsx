'use client';

import { CopyForAgentButton } from './CopyForAgentButton';
import Link from 'next/link';
import { TaskPlanningRequirementsView } from './TaskPlanningRequirementsView';
import { taskWorkStatus } from '../../lib/task-work-status';
import { TaskSupersessionNotice } from './TaskSupersessionNotice';
import type { ReactNode } from 'react';
import type { AppContract, Project } from '@multiplayer/server';
import type { TaskPrerequisite } from '../../lib/task-prerequisites';
import { Empty } from './Empty';
import { TaskPublicationStatus, hasPublishedProviderReview, type TaskPublicationStatusData } from './TaskPublicationStatus';
import { AgentSetupButton } from './AgentSetupButton';
import { Icon } from './Icon';
import { PlainMarkdown } from './PlainMarkdown';
import { ModelRequirementList, ModelInstructionHelp } from './TaskModel';
import { StatusTag, Tag } from './Tag';
import { licenseLabel, isOpenTask } from './labels';
import { questBranch } from '@multiplayer/domain';
import styles from './PublicTaskBrief.module.css';

/**
 * The full saved task exactly as the scoped contract read returns it. The server
 * package index exports `Project` but not `Task`, so the type comes from the read
 * this page performs rather than from persistence internals.
 */
export type SavedTask = Awaited<ReturnType<AppContract['getScopedTask']>>['task'];

/** Same words the downloaded brief uses for absent values, so page and file agree. */
const NOT_CONFIGURED = 'Not configured';
const NONE_SAVED = 'None saved';

function savedValue(value: string | null): ReactNode {
  return value === null ? NOT_CONFIGURED : <code className={styles.mono}>{value}</code>;
}

function Fact({ label, empty = false, children }: { label: string; empty?: boolean; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd data-empty={empty ? 'true' : undefined}>{children}</dd>
    </div>
  );
}

/** Saved paths or commands in their saved order. Commands are numbered because their order is part of the instruction. */
function CodeList({ values, ordered = false }: { values: readonly string[]; ordered?: boolean }) {
  if (values.length === 0) return <p className={styles.none}>{NONE_SAVED}</p>;
  const items = values.map((value, index) => (
    <li key={`${index}:${value}`}>
      <code className={styles.code}>{value}</code>
    </li>
  ));
  return ordered ? (
    <ol className={styles.codeList} data-ordered="true">
      {items}
    </ol>
  ) : (
    <ul className={styles.codeList}>{items}</ul>
  );
}

/**
 * Public detail of one saved task. Renders saved facts only: title, status,
 * revision, objective, work instructions, ordered acceptance criteria, and the
 * repository, scope and validation fields when configured. The actions are the
 * existing Markdown brief download, which always returns the saved data even
 * when the repository is not configured, a Roadmap link to the project's work
 * plan shown only when the publication is genuinely bound (published, provider
 * review passed, publication ID and snapshot hash present), and the way back to
 * the project. The Roadmap link opens the project's current roadmap; it does not
 * select an older plan for a superseded task. Nothing here reserves work or starts
 * an agent.
 */
export function PublicTaskBrief({ project, task, publication, prerequisites, gauntlet, claim }: { project: Project; task: SavedTask; publication?: TaskPublicationStatusData | null; prerequisites?: readonly TaskPrerequisite[]; gauntlet?: ReactNode; claim?: ReactNode }) {
  const fields = task.fields;
  const goal = fields.goal.trim();
  const body = fields.body.trim();
  const criteria = fields.acceptanceCriteria;
  const projectHref = `/projects/${project.slug}`;
  // The header tag says Draft for an open draft; a closed one shows its closed state, so the status line keeps Draft.
  const headerStatus = taskWorkStatus(task.status, publication);
  const briefHref = `/p/${project.slug}/tasks/${task.id}/brief`;
  const membersHref = `/p/${project.slug}/members`;
  const roadmapHref = `/projects/${project.slug}/roadmap`;
  // Same gate the status label uses for "Reviewed": state alone is not a binding.
  const showRoadmap = hasPublishedProviderReview(publication);
  // BACKLOG is the saved planning state; the task vocabulary has no draft value.
  const inBacklog = task.status === 'BACKLOG';
  // Nothing to hand to an agent once a quest is done, cancelled or replaced.
  const finished = Boolean(task.supersession) || !isOpenTask(task.status);
  const unpublished = publication?.state === 'DRAFT' || publication?.state === 'SUBMITTED';

  return (
    <main className={styles.page}>
      <nav aria-label="Breadcrumb" className={styles.crumbs}>
        <ol>
          <li data-ancestor="far">
            <Link href="/quests">Quests</Link>
            <Icon name="chevron-right" size={12} />
          </li>
          <li data-ancestor="parent">
            <Link href={projectHref} title={project.name}>
              {project.name}
            </Link>
            <Icon name="chevron-right" size={12} />
          </li>
          <li>
            <span aria-current="page" title={task.title}>
              {task.title}
            </span>
          </li>
        </ol>
      </nav>

      <header className={styles.head}>
        <div className={styles.tags}>
          <StatusTag kind="task" status={headerStatus} />
          <Tag dot={false}>Revision {task.revision}</Tag>
        </div>
        <p className={styles.kicker}>
          <Link href={projectHref}>{project.name}</Link>
          {publication?.wave ? <span>· {publication.wave.name}</span> : null}
        </p>
        <h1 className={styles.title}>{task.title}</h1>
        {goal ? (
          <div className={styles.objective}>
            <PlainMarkdown source={goal} />
          </div>
        ) : (
          <p className={styles.emptyLine}>No objective saved.</p>
        )}
        <div className={styles.actions}>
          {finished ? null : <CopyForAgentButton briefHref={briefHref} className="td-btn td-btn-primary td-btn-lg" />}
          <a href={briefHref} className={finished ? 'td-btn td-btn-primary td-btn-lg' : 'td-btn td-btn-ghost td-btn-lg'}>
            Download Markdown brief
          </a>
          {showRoadmap ? (
            <Link href={roadmapHref} prefetch={false} className="td-btn td-btn-ghost td-btn-lg">
              Roadmap
            </Link>
          ) : null}
          {claim ? (
            // The sidebar stacks under the instructions on narrow screens; this jumps to the claim.
            <a href="#quest-claim-title" className={`td-btn td-btn-ghost td-btn-lg ${styles.claimJump}`}>
              Who’s on it
            </a>
          ) : null}
          <Link href={projectHref} className="td-btn td-btn-ghost td-btn-lg">
            Back to project
          </Link>
        </div>
        {task.supersession ? <p className={styles.hint}>{task.supersession.kind === 'closed' ? 'Closed' : 'Superseded'}. Unavailable to claim.</p> : unpublished ? <p className={styles.hint}>Unpublished. Claims open after publication.</p> : null}
      </header>

      <ul className={styles.contract} aria-label="Quest contract">
        <li>
          <span>Criteria</span>
          <b>{criteria.length}</b>
        </li>
        <li>
          <span>Proof</span>
          <b>{fields.requiredCommands.length > 0 ? fields.requiredCommands.length + ' command' + (fields.requiredCommands.length === 1 ? '' : 's') : 'Manual'}</b>
        </li>
        <li>
          <span>Fence</span>
          <b className={styles.contractPath}>
            {fields.allowedPaths.filter((path) => path !== '**').join(', ') || 'Whole repo'}
          </b>
        </li>
        <li>
          <span>Delivers</span>
          <b>{fields.expectedArtifactType ? fields.expectedArtifactType.replace(/_/g, ' ') : NOT_CONFIGURED}</b>
        </li>
      </ul>

      <TaskSupersessionNotice slug={project.slug} supersession={task.supersession} />
      <div className="mb-6"><TaskPublicationStatus publication={publication ?? null} draftLabel={headerStatus !== 'DRAFT'} {...(prerequisites ? { prerequisites, taskHrefBase: `/projects/${project.slug}/tasks` } : {})} /></div>
      <div className={styles.layout}>
        <div className={styles.main}>
          <section aria-labelledby="instructions-title">
            <div className={styles.sectionHead}>
              <h2 id="instructions-title">Work instructions</h2>
            </div>
            {body ? (
              <div className={styles.prose}>
                <PlainMarkdown source={body} />
              </div>
            ) : (
              <p className={styles.emptyLine}>No work instructions saved.</p>
            )}
          </section>

          <section aria-labelledby="criteria-title">
            <div className={styles.sectionHead}>
              <h2 id="criteria-title">Acceptance criteria</h2>
              <span className={styles.count}>{criteria.length}</span>
            </div>
            {criteria.length > 0 ? (
              <ol className={styles.criteria} role="list">
                {criteria.map((criterion, index) => (
                  <li key={`${index}:${criterion}`}>
                    <p>{criterion}</p>
                  </li>
                ))}
              </ol>
            ) : (
              <Empty title="No acceptance criteria saved." />
            )}
          </section>
          {gauntlet ?? null}
          {task.planningRequirements ? <section aria-labelledby="planning-title"><details className={styles.record}><summary><h2 id="planning-title">Planning requirements</h2><span>Models, baseline, checks and acceptance workflow</span></summary><TaskPlanningRequirementsView requirements={task.planningRequirements} evidence={task.planningSourceEvidence ?? null} /></details></section> : null}
        </div>

        <aside className={styles.aside} aria-label="Quest details">
          {claim ?? null}
          <section className={styles.group} aria-labelledby="contributing-title">
            <h2 id="contributing-title">{task.supersession ? 'Preserved quest' : unpublished || inBacklog ? 'Reviewing this plan' : 'Contributing'}</h2>
            {task.supersession ? <p className={styles.hint}>Read the replacement plan above for current planning. This downloaded brief preserves the old instructions.</p> : unpublished || inBacklog ? (
              <ol className={styles.steps}>
                <li>Read the plan and acceptance criteria.</li>
                <li>Download the brief.</li>
                {unpublished ? null : <li><Link href={`/p/${project.slug}/tasks/${task.id}`}>Claim this quest</Link> to take it on.</li>}
              </ol>
            ) : (
              <ol className={styles.steps}>
                <li>{finished ? 'Download the brief.' : 'Copy the brief into your coding agent, or download it.'}</li>
                <li>Work in the named repository from the saved base commit.</li>
                <li>
                  Open the pull request from branch <code className={styles.mono}>{questBranch(task.id)}</code>. The Gauntlet checks it before a maintainer does.
                </li>
              </ol>
            )}
            {task.supersession ? null : <AgentSetupButton className="td-btn" />}
            <p className={styles.fine}>
              License: <b>{licenseLabel(project.licenseSpdx)}</b>
            </p>
            <p className={styles.fine}><Link href={`/p/${project.slug}/tasks/${task.id}`}>Open in the workspace</Link>{task.supersession || claim ? '.' : unpublished ? ' to follow publication.' : task.claim ? '.' : ' to claim it.'}</p>
          </section>

          <section className={styles.group} aria-labelledby="task-title">
            <h2 id="task-title">Quest</h2>
            <dl className={styles.facts}>
              <Fact label="Quest ID">
                <code className={styles.mono}>{task.id}</code>
              </Fact>
              <Fact label="Wave" empty={!publication?.wave}>
                {publication?.wave ? `${publication.wave.position}. ${publication.wave.name}` : 'None'}
              </Fact>
              {publication?.roadmapPosition != null ? (
                <Fact label="Roadmap position">{publication.roadmapPosition}</Fact>
              ) : null}
              <Fact label="Prerequisites" empty={!publication?.dependsOnTaskIds.length}>
                {publication?.dependsOnTaskIds.length ? (
                  <CodeList values={publication.dependsOnTaskIds} />
                ) : NOT_CONFIGURED}
              </Fact>
              <Fact label="Model instructions" empty={!task.modelRequirement}>
                {task.modelRequirement ? <ModelRequirementList requirement={task.modelRequirement} /> : NOT_CONFIGURED}
                <ModelInstructionHelp />
              </Fact>
            </dl>
          </section>

          <section className={styles.group} aria-labelledby="repository-title">
            <h2 id="repository-title">Repository</h2>
            <dl className={styles.facts}>
              <Fact label="Repository ID" empty={fields.repositoryId === null}>
                {savedValue(fields.repositoryId)}
              </Fact>
              <Fact label="Base commit" empty={fields.baseSha === null}>
                {savedValue(fields.baseSha)}
              </Fact>
            </dl>
            {!task.planningSourceEvidence?.repository ? <div className={styles.notice}>
              <Icon name="info" size={14} />
              <p>
                No repository URL saved. Ask a <Link href={membersHref}>maintainer</Link>.
              </p>
            </div> : <p className={styles.hint}>See the saved source observation in Planning requirements.</p>}
          </section>

          <section className={styles.group} aria-labelledby="scope-title">
            <h2 id="scope-title">Scope</h2>
            <h3>Allowed paths</h3>
            <CodeList values={fields.allowedPaths} />
            <h3>Excluded paths</h3>
            <CodeList values={fields.prohibitedPaths} />
          </section>

          <section className={styles.group} aria-labelledby="validation-title">
            <h2 id="validation-title">Validation</h2>
            <h3>Proof commands</h3>
            <CodeList values={fields.requiredCommands} ordered />
            <h3>Expected artifact</h3>
            <p className={styles.value} data-empty={fields.expectedArtifactType === null ? 'true' : undefined}>
              {savedValue(fields.expectedArtifactType)}
            </p>
          </section>
        </aside>
      </div>
    </main>
  );
}
