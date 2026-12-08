'use client';

/*
 * This file is a client boundary on purpose. Do not remove the directive.
 *
 * When this view rendered as a Server Component under the public roadmap, the
 * sections below arrived in the browser as separate streamed rows under the
 * outer <div>. During hydration React claimed that <div> and moved its cursor
 * to the first <p>; a not-yet-resolved child row then made React replay the
 * <div> from scratch without moving the cursor back, so the second pass saw
 * the wrong node and threw a hydration mismatch (React 418) even though the
 * server HTML and the client tree were identical. Rendering the whole tree
 * from plain props inside one client module avoids that shape.
 */
import type { ReactNode } from 'react';
import type { TaskPlanningRequirements, TaskPlanningSourceEvidence } from '@multiplayer/server';
import { RepositoryName } from './RepositoryName';

/** Fixed locale and zone, so the server and the browser print the same text. */
const WHEN = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });

function when(value: number | undefined | null): string {
  return typeof value === 'number' && Number.isFinite(value) ? `${WHEN.format(new Date(value))} UTC` : 'time not recorded';
}

/** A full commit id as selectable text that wraps on narrow screens; never shortened. */
function Sha({ value }: { value: string }) {
  return <span className="break-all font-mono text-[12.5px]">{value}</span>;
}

function sameSha(left: string | null | undefined, right: string | null | undefined): boolean {
  return typeof left === 'string' && typeof right === 'string' && left.toLowerCase() === right.toLowerCase();
}

function text(value: string | null | undefined): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

function Ordered({ values, mono = false, empty }: { values: readonly string[]; mono?: boolean; empty: string }) {
  if (values.length === 0) return <p className="td-muted">{empty}</p>;
  return (
    <ol className="list-decimal space-y-1 pl-5">
      {values.map((value, index) => (
        <li key={index} className={mono ? 'break-all font-mono text-[12.5px]' : 'break-words'}>
          {value}
        </li>
      ))}
    </ol>
  );
}

function Choice({ choice }: { choice: { provider: string; model: string; effort: string } }) {
  return (
    <span className="break-all">
      <span className="font-mono text-[12.5px]">{choice.provider}</span> · <span className="font-mono text-[12.5px]">{choice.model}</span> ·{' '}
      {choice.effort} effort
    </span>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <h4 className="mb-1 font-medium">{title}</h4>
      {children}
    </div>
  );
}

/**
 * The saved planning requirements of one task and the source observations the
 * host recorded for them, in plain sections. It shows what was written and
 * what was observed, and says so when something is missing or does not match.
 * Nothing here means the work ran, a model was used, or any check passed.
 */
export function TaskPlanningRequirementsView({
  requirements,
  evidence,
  connection = null,
}: {
  requirements: TaskPlanningRequirements | null;
  evidence: TaskPlanningSourceEvidence | null;
  /** The project's connected repository, when known, so its name shows instead of the saved connection ID. */
  connection?: { id: string; fullName: string; htmlUrl: string } | null;
}) {
  if (!requirements) {
    return <p className="td-muted">No planning requirements saved.</p>;
  }
  const repository = requirements.repository ?? null;
  const observedRepository = evidence?.repository ?? null;
  const observedSkills = evidence?.skills ?? [];
  const models = requirements.models ?? null;
  const deliverable = requirements.deliverable ?? null;
  const verification = requirements.verification ?? null;
  const acceptanceWorkflow = requirements.acceptanceWorkflow ?? [];
  const requiredSkills = requirements.requiredSkills ?? [];
  const repositoryMatches =
    repository !== null &&
    observedRepository !== null &&
    observedRepository.connectionId === repository.connectionId &&
    observedRepository.baseBranch === repository.baseBranch &&
    sameSha(observedRepository.baseSha, repository.baseSha);

  return (
    <div className="space-y-4 text-sm">
      <p className="td-muted">
        Saved planning and recorded observations. They describe what is intended and what was seen at a point in time,
        not anything that has run or passed.
      </p>

      <Part title="Repository and baseline">
        {repository ? (
          <dl className="space-y-1">
            <div>
              <dt className="inline font-medium">Connection: </dt>
              {connection && repository.connectionId === connection.id ? (
                <dd className="inline">
                  <a href={connection.htmlUrl} className="td-link break-words" title={connection.id}>
                    <RepositoryName fullName={connection.fullName} />
                  </a>
                </dd>
              ) : (
                <dd className="inline break-all font-mono text-[12.5px]">{text(repository.connectionId) ?? 'not set'}</dd>
              )}
            </div>
            <div>
              <dt className="inline font-medium">Base branch: </dt>
              <dd className="inline break-all font-mono text-[12.5px]">{text(repository.baseBranch) ?? 'not set'}</dd>
            </div>
            <div>
              <dt className="inline font-medium">Base commit: </dt>
              <dd className="inline">{repository.baseSha ? <Sha value={repository.baseSha} /> : <span className="font-mono text-[12.5px]">not set</span>}</dd>
            </div>
          </dl>
        ) : (
          <p className="td-muted">No repository baseline saved.</p>
        )}
        {observedRepository ? (
          <p className="mt-1">
            Observed {when(observedRepository.observedAt)}:{' '}
            <a href={observedRepository.repositoryUrl} className="td-link break-all" rel="noopener noreferrer">
              {observedRepository.repositoryUrl}
            </a>
            , public, branch <span className="font-mono text-[12.5px]">{observedRepository.baseBranch}</span> at{' '}
            <Sha value={observedRepository.baseSha} />. {repositoryMatches ? 'This matches the saved baseline.' : 'This does not match the saved baseline above.'}
          </p>
        ) : (
          <p className="td-muted mt-1">No source observation of the repository was recorded.</p>
        )}
      </Part>

      <Part title="Models and effort">
        {models ? (
          <dl className="space-y-1">
            <div>
              <dt className="inline font-medium">Recommended: </dt>
              <dd className="inline">{models.recommended ? <Choice choice={models.recommended} /> : 'none chosen'}</dd>
            </div>
            <div>
              <dt className="inline font-medium">Fallback: </dt>
              <dd className="inline">{models.fallback ? <Choice choice={models.fallback} /> : 'none'}</dd>
            </div>
            <div>
              <dt className="font-medium">Allowed</dt>
              <dd>
                {models.allowed.length > 0 ? (
                  <ul className="list-disc space-y-1 pl-5">
                    {models.allowed.map((choice, index) => (
                      <li key={index}>
                        <Choice choice={choice} />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="td-muted">No allowed choice saved.</p>
                )}
              </dd>
            </div>
          </dl>
        ) : (
          <p className="td-muted">No model choices saved.</p>
        )}
      </Part>

      <Part title="Deliverable">
        {deliverable ? (
          <>
            <p>
              <span className="font-medium">Type: </span>
              {text(deliverable.kind)?.replaceAll('_', ' ') ?? 'not set'}
            </p>
            {text(deliverable.description) ? (
              <p className="whitespace-pre-wrap break-words">{deliverable.description}</p>
            ) : (
              <p className="td-muted">No description saved.</p>
            )}
          </>
        ) : (
          <p className="td-muted">No deliverable saved.</p>
        )}
      </Part>

      <Part title="Automated checks">
        {verification ? (
          verification.automated.commands.length > 0 ? (
            <Ordered values={verification.automated.commands} mono empty="No commands saved." />
          ) : (
            <p className="td-muted">
              {text(verification.automated.notApplicableReason)
                ? `Not applicable: ${verification.automated.notApplicableReason}`
                : 'No commands saved and no reason given.'}
            </p>
          )
        ) : (
          <p className="td-muted">No verification saved.</p>
        )}
      </Part>

      <Part title="Manual QA">
        {verification ? (
          verification.manual.steps.length > 0 ? (
            <div className="space-y-2">
              <Ordered values={verification.manual.steps} empty="No steps saved." />
              <div>
                <h5 className="mb-1 font-medium">Evidence to collect</h5>
                <Ordered values={verification.manual.evidence} empty="No evidence described." />
              </div>
            </div>
          ) : (
            <p className="td-muted">
              {text(verification.manual.notApplicableReason)
                ? `Not applicable: ${verification.manual.notApplicableReason}`
                : 'No steps saved and no reason given.'}
            </p>
          )
        ) : (
          <p className="td-muted">No verification saved.</p>
        )}
      </Part>

      <Part title="Acceptance workflow">
        <Ordered values={acceptanceWorkflow} empty="No acceptance workflow saved." />
      </Part>

      <Part title="Pinned skills">
        {requiredSkills.length > 0 ? (
          <ul className="space-y-3">
            {requiredSkills.map((skill, index) => {
              const observed = observedSkills.find(
                (item) =>
                  item.repositoryUrl === skill.repositoryUrl &&
                  sameSha(item.commitSha, skill.commitSha) &&
                  item.path === skill.path &&
                  item.downloadUrl === skill.downloadUrl,
              );
              return (
                <li key={index} className="min-w-0 space-y-0.5">
                  <p className="font-medium break-words">{text(skill.name) ?? 'Unnamed skill'}</p>
                  <p className="break-all">
                    {text(skill.repositoryUrl) ? (
                      <a href={skill.repositoryUrl} className="td-link" rel="noopener noreferrer">
                        {skill.repositoryUrl}
                      </a>
                    ) : (
                      <span className="td-muted">repository not set</span>
                    )}
                    {' · '}
                    {text(skill.commitSha) ? <Sha value={skill.commitSha} /> : <span className="font-mono text-[12.5px]">commit not set</span>}
                    {' · '}
                    <span className="font-mono text-[12.5px]">{text(skill.path) ?? 'path not set'}</span>
                  </p>
                  <p className="break-all">
                    {text(skill.downloadUrl) ? (
                      <a href={skill.downloadUrl} className="td-link" rel="noopener noreferrer">
                        Download at this commit
                      </a>
                    ) : (
                      <span className="td-muted">No download address saved.</span>
                    )}
                    {' · '}
                    {observed ? `Observed ${when(observed.observedAt)}.` : 'No matching source observation recorded.'}
                  </p>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="td-muted">No mandatory skills.</p>
        )}
      </Part>
    </div>
  );
}
