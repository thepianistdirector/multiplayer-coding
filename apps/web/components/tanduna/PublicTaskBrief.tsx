'use client';

import Link from 'next/link';
import { taskWorkStatus } from '../../lib/task-work-status';
import { TaskSupersessionNotice } from './TaskSupersessionNotice';
import type { ReactNode } from 'react';
import type { AppContract, Project } from '@multiplayer/server';
import type { TaskPrerequisite } from '../../lib/task-prerequisites';
import { Empty } from './Empty';
import { TaskPublicationStatus, type TaskPublicationStatusData } from './TaskPublicationStatus';
import { Icon } from './Icon';
import { PlainMarkdown } from './PlainMarkdown';
import { ModelRequirementList, ModelInstructionHelp } from './TaskModel';
import { StatusTag, Tag } from './Tag';
import { licenseLabel } from './labels';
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
 * repository, scope and validation fields when configured. The one action is
 * the existing Markdown brief download, which always returns the saved data even
 * when the repository is not configured. Nothing here reserves work, starts an
 * agent, records a run or certifies the project for token crowdfunding; that
 * needs an open-source license and a public GitHub repository, and neither is
 * read here. Execution, runner and protocol details stay out.
 */
export function PublicTaskBrief({ project, task, publication, prerequisites }: { project: Project; task: SavedTask; publication?: TaskPublicationStatusData | null; prerequisites?: readonly TaskPrerequisite[] }) {
  const fields = task.fields;
  const goal = fields.goal.trim();
  const body = fields.body.trim();
  const criteria = fields.acceptanceCriteria;
  const projectHref = `/projects/${project.slug}`;
  const briefHref = `/p/${project.slug}/tasks/${task.id}/brief`;
  const membersHref = `/p/${project.slug}/members`;
  // BACKLOG is the saved planning state; the task vocabulary has no draft value.
  const inBacklog = task.status === 'BACKLOG';
  const unpublished = publication?.state === 'DRAFT' || publication?.state === 'SUBMITTED';

  return (
    <main className={styles.page}>
      <nav aria-label="Breadcrumb" className={styles.crumbs}>
        <ol>
          <li data-ancestor="far">
            <Link href="/explore">Explore</Link>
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
          <StatusTag kind="task" status={taskWorkStatus(task.status, publication)} />
          <Tag dot={false}>Revision {task.revision}</Tag>
        </div>
        <h1 className={styles.title}>{task.title}</h1>
        {goal ? (
          <div className={styles.objective}>
            <PlainMarkdown source={goal} />
          </div>
        ) : (
          <p className={styles.emptyLine}>No objective saved.</p>
        )}
        <div className={styles.actions}>
          <a href={briefHref} className="td-btn td-btn-primary td-btn-lg">
            Download Markdown brief
          </a>
          <Link href={projectHref} className="td-btn td-btn-ghost td-btn-lg">
            Back to project
          </Link>
        </div>
        <p className={styles.hint}>
          {task.supersession ? 'Preserved legacy instructions. This task is superseded and unavailable to claim.' : unpublished ? 'Unpublished task plan. Claims open after review and approval publish this task.' : inBacklog
            ? 'Backlog task. Claim it in the workspace to coordinate the planned work.'
            : 'Saved instructions for your agent. Claiming work is a separate step in the workspace.'}
        </p>
      </header>

      <TaskSupersessionNotice slug={project.slug} supersession={task.supersession} />
      <div className="mb-6"><TaskPublicationStatus publication={publication ?? null} {...(prerequisites ? { prerequisites, taskHrefBase: `/projects/${project.slug}/tasks` } : {})} /></div>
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
              <Empty
                title="No acceptance criteria saved."
                body="This revision does not say what done means. Confirm it with a maintainer before starting work."
              />
            )}
          </section>
        </div>

        <aside className={styles.aside} aria-label="Task details">
          <section className={styles.group} aria-labelledby="contributing-title">
            <h2 id="contributing-title">{task.supersession ? 'Preserved task' : unpublished || inBacklog ? 'Reviewing this plan' : 'Contributing'}</h2>
            {task.supersession ? <p className={styles.hint}>Read the replacement plan above for current planning. This downloaded brief preserves the old instructions.</p> : unpublished || inBacklog ? (
              <ol className={styles.steps}>
                <li>Read the plan and acceptance criteria.</li>
                <li>Download the brief and coordinate with a maintainer.</li>
                <li>
                  Confirm the repository, scope and readiness before starting implementation.
                </li>
              </ol>
            ) : (
              <ol className={styles.steps}>
                <li>Download the brief and give it to the coding agent you already use.</li>
                <li>Work in the repository the maintainer names, from the saved base commit when there is one.</li>
                <li>
                  Open a pull request on GitHub for maintainer review.
                </li>
              </ol>
            )}
            <p className={styles.fine}>
              Declared license: <b>{licenseLabel(project.licenseSpdx)}</b>. Confirm the repository’s license before contributing.
            </p>
            <p className={styles.fine}><Link href={`/p/${project.slug}/tasks/${task.id}`}>Open task workspace</Link>{task.supersession ? ' to read the preserved details.' : unpublished ? ' to follow publication.' : ' to claim or release work.'}</p>
          </section>

          <section className={styles.group} aria-labelledby="task-title">
            <h2 id="task-title">Task</h2>
            <dl className={styles.facts}>
              <Fact label="Task ID">
                <code className={styles.mono}>{task.id}</code>
              </Fact>
              <Fact label="Wave" empty={!publication?.wave}>
                {publication?.wave ? `${publication.wave.position}. ${publication.wave.name}` : 'Unassigned — no wave was recorded.'}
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
            <div className={styles.notice}>
              <Icon name="info" size={14} />
              <p>
                The task does not include a repository URL. Confirm the location with a <Link href={membersHref}>maintainer</Link> before starting.
              </p>
            </div>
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
            <h3>Required commands</h3>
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
