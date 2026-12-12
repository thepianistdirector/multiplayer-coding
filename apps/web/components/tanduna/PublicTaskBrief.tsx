'use client';

import { ClaimProblem, ClaimRecovery, type PublicQuestClaimState } from './PublicQuestClaim';
import { CopyForAgentButton } from './CopyForAgentButton';
import Link from 'next/link';
import { TaskPlanningRequirementsView } from './TaskPlanningRequirementsView';
import type { MergeOutcome } from '../../lib/quest-outcome';
import { questStamp, type StampPull } from '../../lib/quest-stamp';
import { TaskSupersessionNotice } from './TaskSupersessionNotice';
import { useState, type ReactNode } from 'react';
import type { AppContract, Project, QuestGauntletView } from '@multiplayer/server';
import { prerequisiteHold, type TaskPrerequisite } from '../../lib/task-prerequisites';
import { taskWorkStatus } from '../../lib/task-work-status';
import { TaskPrerequisites } from './TaskPrerequisites';
import { Empty } from './Empty';
import { TaskPublicationStatus, hasPublishedProviderReview, type TaskPublicationStatusData } from './TaskPublicationStatus';
import { AgentSetupButton } from './AgentSetupButton';
import { PlainMarkdown } from './PlainMarkdown';
import { ModelRequirementList, ModelInstructionHelp } from './TaskModel';
import { formatDate, humanize, licenseLabel, isOpenTask, plural } from './labels';
import { RepositoryName } from './RepositoryName';
import { questBranch } from '@multiplayer/domain';
import styles from './PublicTaskBrief.module.css';

/**
 * The full saved task exactly as the scoped contract read returns it. The server
 * package index exports `Project` but not `Task`, so the type comes from the read
 * this page performs rather than from persistence internals.
 */
export type SavedTask = Awaited<ReturnType<AppContract['getScopedTask']>>['task'];

/** Same words the downloaded brief uses for an empty list, so page and file agree. */
const NONE_SAVED = 'None saved';

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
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

/** The size rule as the ticket states it; `sizeClass` is null when a maintainer set the line budget by hand. */
export type QuestSizeTerm = { sizeClass: string | null; budget: number };

/** The connected repository, when it is the one this quest was saved against. */
export type QuestRepository = { fullName: string; htmlUrl: string };

function Terms({ values, none }: { values: readonly string[]; none: string }) {
  if (values.length === 0) return <>{none}</>;
  return <>{values.map((value) => <code key={value} className={styles.term}>{value}</code>)}</>;
}

/**
 * One saved quest, as a ticket. The face says what the work is and its terms; the stub holds
 * the stamp and the one thing the reader can do now. Under it, one column: what done means,
 * what to do, how to ship it and the Gauntlet. Ids, the source commit and the rest of the saved
 * record sit folded in "Quest details". `holding` says the reader has this quest claimed. The Roadmap link there shows only when the publication
 * is genuinely bound, and opens the project's current roadmap. `publish` and `controls` are the
 * maintainer's actions. The completion link is a maintainer's reference.
 */
export function PublicTaskBrief({ project, task, publication, prerequisites, gauntlet, claim, size, repository, pulls = [], activity, notice, publish, controls, mergedHref, outcome, claimKind, holding = false }: { project: Project; task: SavedTask; publication?: TaskPublicationStatusData | null; prerequisites?: readonly TaskPrerequisite[]; gauntlet?: ReactNode; claim?: ReactNode; size?: QuestSizeTerm | undefined; repository?: QuestRepository | null | undefined; pulls?: readonly StampPull[]; activity?: QuestGauntletView['activity']; notice?: ReactNode; publish?: ReactNode; controls?: ReactNode; mergedHref?: string | null | undefined; outcome?: MergeOutcome | null; claimKind?: PublicQuestClaimState['kind'] | null; holding?: boolean }) {
  const [claimProblem, reportClaimProblem] = useState<string | null>(null);
  const fields = task.fields;
  const goal = fields.goal.trim();
  const body = fields.body.trim();
  const criteria = fields.acceptanceCriteria;
  const projectHref = `/projects/${project.slug}`;
  const briefHref = `/projects/${project.slug}/quests/${task.id}/brief`;
  // Same gate the status label uses for "Reviewed": state alone is not a binding.
  const showRoadmap = hasPublishedProviderReview(publication);
  // Nothing to hand to an agent once a quest is done, cancelled or replaced.
  const finished = Boolean(task.supersession) || !isOpenTask(task.status);
  const unpublished = publication?.state === 'DRAFT' || publication?.state === 'SUBMITTED';
  // A quest that waits on another one has to say so up front; review bookkeeping is reference data.
  const dependencies = publication?.dependsOnTaskIds ?? [];
  const loadedFirst = new Map((prerequisites ?? []).map((item) => [item.taskId, item]));
  const hold = prerequisiteHold(dependencies.map((id) => loadedFirst.get(id) ?? { taskId: id, title: null, status: null, read: 'not_loaded' }));
  const stamp = questStamp(task, publication ?? null, pulls, hold, activity);
  const canClaim = claimKind === undefined
    ? !task.claim && !hold && (task.status === 'READY' || task.status === 'BACKLOG')
    : claimKind === 'claim' || claimKind === 'join' || claimKind === 'sign-in';
  const canStart = !claimProblem && (holding || canClaim);
  const showChecklist = canStart && !finished && !unpublished;
  // The details repeat the saved work status only when the stamp says something else.
  const workStatus = humanize(taskWorkStatus(task.status, publication));
  // One rule covering the repository makes the others moot; excluded paths still bind.
  const anyFile = fields.allowedPaths.length === 0 || fields.allowedPaths.includes('**');
  const repositoryLink = repository ? <a href={repository.htmlUrl}><RepositoryName fullName={repository.fullName} /></a> : null;
  const completion = task.status === 'DONE' && task.completion
    ? `${stamp.tone === 'merged' ? 'Merged in' : 'Marked done with'} pull request #${task.completion.pullNumber}`
    : null;
  const closedLine = task.supersession
    ? `${task.supersession.kind === 'closed' ? 'Closed' : 'Superseded'}. Unavailable to claim.`
    : completion
      ? <>{mergedHref ? <a href={mergedHref}>{completion}</a> : completion}.</>
      : unpublished && !finished
        ? 'Unpublished. Claims open after publication.'
        : null;

  return (
    <main className={styles.page}>
      {claimProblem ? null : notice}

      {/* The stub follows the title, so on a phone the claim is in the first screen however long the rest is. */}
      <div className={styles.ticket}>
        <header className={styles.head}>
          <p className={styles.from}>
            <Link href={projectHref}>{project.name}</Link>
            {publication?.wave ? <span>{publication.wave.name}</span> : null}
          </p>
          <h1 className={styles.title}>{task.title}</h1>
        </header>
        <div className={styles.stub}>
          {claimProblem ? null : <p className={styles.stampLine}><span className={styles.stamp} data-stamp={stamp.tone}>{stamp.label}</span></p>}
          {!claimProblem && stamp.tone === 'passed' ? <p className={styles.stubLine}>Gauntlet only. Review happens on GitHub.</p> : null}
          {stamp.tone === 'merged' && !completion && outcome ? (
            <div className={styles.outcome}>
              <p>
                <a href={outcome.href} rel="noreferrer">PR #{outcome.number} on GitHub</a>
                {outcome.record ? ` · ${formatDate(outcome.record.mergedAt)}` : null}
              </p>
              <p>
                {outcome.author ? `By @${outcome.author}` : 'Author unavailable'}
                {outcome.head ? <> · PR head <code title={outcome.head}>{outcome.head.slice(0, 8)}</code></> : null}
              </p>
              <p>See GitHub for reviews and merge details.</p>
              {outcome.record ? <Link href={outcome.record.href}>View public Record</Link> : null}
            </div>
          ) : null}
          {closedLine ? <p className={styles.stubLine}>{closedLine}</p> : null}
          {!claimProblem && gauntlet && activity && activity.total > 0 ? (
            <p className={styles.stubLine}><a href="#gauntlet-title">{plural(activity.total, 'linked pull request')}</a></p>
          ) : null}
          {publish ?? null}
          {claimProblem
            ? <ClaimProblem message={claimProblem} slug={project.slug} taskId={task.id} />
            : <ClaimRecovery.Provider value={reportClaimProblem}>{claim ?? null}</ClaimRecovery.Provider>}
          {!claimProblem && !finished && !unpublished && !canStart ? (
            <Link href="/quests?open=1" className="td-btn td-btn-primary td-btn-lg">Find a ready quest</Link>
          ) : null}
          {/* Claiming is the main action while the quest is free; once you hold it, handing it to your agent is. */}
          {!finished && (canStart || unpublished) ? <CopyForAgentButton briefHref={briefHref} className={`td-btn td-btn-lg ${holding ? 'td-btn-primary' : ''}`} /> : null}
        </div>
        <div className={styles.face}>
          {goal ? (
            <div className={styles.objective}>
              <PlainMarkdown source={goal} />
            </div>
          ) : (
            <p className={styles.emptyLine}>No objective saved.</p>
          )}
          <dl className={styles.terms}>
            <div>
              <dt>Change only</dt>
              <dd><Terms values={anyFile ? [] : fields.allowedPaths} none="Any file" /></dd>
            </div>
            {fields.prohibitedPaths.length > 0 ? (
              <div>
                <dt>Never touch</dt>
                <dd><Terms values={fields.prohibitedPaths} none="" /></dd>
              </div>
            ) : null}
            <div>
              <dt>Must pass</dt>
              <dd><Terms values={fields.requiredCommands} none="A manual check" /></dd>
            </div>
            {size ? (
              <div>
                <dt>Size</dt>
                <dd>{size.sizeClass ? `${size.sizeClass}, up to ${size.budget} lines` : `Up to ${size.budget} lines`}</dd>
              </div>
            ) : null}
          </dl>
        </div>
      </div>

      <TaskSupersessionNotice slug={project.slug} supersession={task.supersession} />
      {dependencies.length > 0 ? (
        <div className={styles.status}>
          <TaskPrerequisites heading="h2" taskIds={dependencies} prerequisites={prerequisites ?? []} taskHrefBase={`/projects/${project.slug}/quests`} showIds={false} />
        </div>
      ) : null}

      <div className={styles.reading}>
        <div className={styles.instructions}>
          <section aria-labelledby="criteria-title">
            <h2 id="criteria-title">Done when</h2>
            {criteria.length > 0 ? (
              <>
                {showChecklist ? <p className={styles.localNote}>Checks stay on this page. They don’t change the quest’s status.</p> : null}
                <ul key={`${task.id}:${task.revision}`} className={styles.criteria} role="list" data-boxes={showChecklist}>
                  {criteria.map((criterion, index) => (
                    <li key={`${index}:${criterion}`}>
                      {showChecklist ? (
                        <label><input type="checkbox" autoComplete="off" /><span>{criterion}</span></label>
                      ) : <p>{criterion}</p>}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <Empty title="No acceptance criteria saved." />
            )}
          </section>

          <section aria-labelledby="instructions-title">
            <h2 id="instructions-title">What to do</h2>
            {body ? (
              <div className={styles.prose}>
                <PlainMarkdown source={body} />
              </div>
            ) : (
              <p className={styles.emptyLine}>No work instructions saved.</p>
            )}
          </section>
        </div>
        <div className={styles.guidance}>
          {claimProblem || finished || unpublished ? null : (
            <section className={styles.ship} aria-labelledby="ship-title">
              <h2 id="ship-title">How to ship it</h2>
              {canStart ? (
                <>
                  <ol className={styles.route}>
                    <li><b>{holding ? 'You claimed it.' : 'Claim it.'}</b> It is yours for 48 hours.{repositoryLink ? ' A matching open PR keeps the claim.' : ''}</li>
                    <li><b>Copy the brief into your coding agent</b>, or <a href={briefHref}>download it</a>.</li>
                    {repositoryLink ? (
                      <li><b>Open a pull request</b> on {repositoryLink} from the branch <code className={styles.term}>{questBranch(task.id)}</code>. The Gauntlet checks it before a maintainer does.</li>
                    ) : (
                      <li><Link href={`/projects/${project.slug}/members`}>Ask a maintainer</Link> how to submit your work. If they confirm a GitHub repository, use the branch <code className={styles.term}>{questBranch(task.id)}</code>.</li>
                    )}
                  </ol>
                  <p className={styles.setup}>First time? Connect your agent to Tanduna once and it can read and claim quests itself.</p>
                  <AgentSetupButton className="td-btn" />
                </>
              ) : (
                <p className={styles.setup}>You can <a href={briefHref}>read the brief</a> without claiming this quest.</p>
              )}
            </section>
          )}

          {gauntlet ?? null}
        </div>

        {controls && !claimProblem ? (
          <div className={styles.management}>
            <ClaimRecovery.Provider value={reportClaimProblem}>{controls}</ClaimRecovery.Provider>
          </div>
        ) : null}

        <details className={styles.more} data-quest-details="">
          <summary>Quest details</summary>
          <div className={styles.status}>
            <TaskPublicationStatus publication={publication ?? null} draftLabel={stamp.label !== 'Draft'} taskHrefBase={`/projects/${project.slug}/quests`} />
          </div>
          <dl className={styles.facts}>
            <Fact label="Quest ID"><code className={styles.mono}>{task.id}</code></Fact>
            {claimProblem || workStatus === stamp.label ? null : <Fact label={hold ? 'Saved status' : 'Status'}>{workStatus}</Fact>}
            <Fact label="Revision">Revision {task.revision}</Fact>
            <Fact label="License">{licenseLabel(project.licenseSpdx)}</Fact>
            {publication?.wave ? <Fact label="Wave">{`${publication.wave.position}. ${publication.wave.name}`}</Fact> : null}
            {publication?.roadmapPosition != null ? <Fact label={publication.planAdjusted ? 'Original position' : 'Roadmap position'}>{publication.roadmapPosition}</Fact> : null}
            {publication?.dependsOnTaskIds.length ? <Fact label="Prerequisites"><CodeList values={publication.dependsOnTaskIds} /></Fact> : null}
            {task.modelRequirement ? <Fact label="Model instructions"><ModelRequirementList requirement={task.modelRequirement} /><ModelInstructionHelp /></Fact> : null}
            {repositoryLink ? <Fact label="Repository">{repositoryLink}</Fact> : fields.repositoryId !== null ? <Fact label="Repository ID"><code className={styles.mono}>{fields.repositoryId}</code></Fact> : null}
            {fields.baseSha !== null ? <Fact label="Base commit"><code className={styles.mono}>{fields.baseSha}</code></Fact> : null}
            <Fact label="Allowed paths"><CodeList values={fields.allowedPaths} /></Fact>
            <Fact label="Excluded paths"><CodeList values={fields.prohibitedPaths} /></Fact>
            <Fact label="Proof commands"><CodeList values={fields.requiredCommands} ordered /></Fact>
            <Fact label="Network">{humanize(fields.networkPolicy)}</Fact>
            {fields.maxExecutionPermissions.length > 0 ? <Fact label="Permissions">{fields.maxExecutionPermissions.join(', ')}</Fact> : null}
            {fields.expectedArtifactType ? <Fact label="Expected artifact"><code className={styles.mono}>{fields.expectedArtifactType}</code></Fact> : null}
          </dl>
          {task.planningRequirements ? (
            <section aria-labelledby="planning-title" className={styles.planning}>
              <h3 id="planning-title">Planning requirements</h3>
              <TaskPlanningRequirementsView requirements={task.planningRequirements} evidence={task.planningSourceEvidence ?? null} />
            </section>
          ) : null}
          {repository || task.planningSourceEvidence?.repository ? null : <p className={styles.hint}>No repository URL saved. Ask a <Link href={`/projects/${project.slug}/members`}>maintainer</Link>.</p>}
          <p className={styles.links}>
            <a href={briefHref}>Download Markdown brief</a>
            {showRoadmap ? <Link href={`/projects/${project.slug}`} prefetch={false}>Roadmap</Link> : null}
            <Link href={projectHref}>Back to project</Link>
          </p>
        </details>
      </div>
    </main>
  );
}
