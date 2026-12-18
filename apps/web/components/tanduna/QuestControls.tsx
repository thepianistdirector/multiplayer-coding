import Link from 'next/link';
import type { ReactNode } from 'react';
import { TASK_EFFORT_LEVELS, type TaskModelRequirement } from '@multiplayer/server';
import type { QuestControlsState } from '../../lib/quest-controls';
import type { TaskFormAction } from '../../lib/task-form';
import { RevealOnMount } from './RevealOnMount';
import { SubmitButton } from './SubmitButton';
import { TaskModelForm, TaskReleaseForm } from './TaskForms';
import styles from './QuestControls.module.css';

type FormPost = (formData: FormData) => Promise<void>;

const NOTICE: Record<string, { tone: 'success' | 'accent' | 'danger'; text: ReactNode }> = {
  published: { tone: 'success', text: <><b>Published.</b> It is on the quest board for anyone to claim.</> },
  done: { tone: 'success', text: <><b>Marked done.</b> It left the board, and quests waiting on it can be claimed.</> },
  'done-number': { tone: 'danger', text: <><b>Enter the pull request number,</b> for example 12.</> },
  released: { tone: 'accent', text: <><b>Released.</b> The quest is open again.</> },
  changed: { tone: 'accent', text: <><b>This quest changed since you loaded it.</b> Your last action was not applied.</> },
  'repository-missing': { tone: 'danger', text: <><b>Not published.</b> Connect a GitHub repository in the project settings first: the Gauntlet only checks pull requests in the project’s repository. The draft is unchanged.</> },
  'repository-mismatch': { tone: 'danger', text: <><b>Not published.</b> This draft names a repository that is not the project’s connected one, so no pull request for it could pass the Gauntlet. Create the quest again from this project. The draft is unchanged.</> },
  'model-saved': { tone: 'success', text: <><b>Model requirement saved.</b> The brief now carries it.</> },
  'model-cleared': { tone: 'accent', text: <><b>Requirement cleared.</b> No model instructions are saved.</> },
  'requirements-saved': { tone: 'success', text: <><b>Planning requirements saved.</b> The brief now carries them.</> },
  'quest-closed': { tone: 'accent', text: <><b>Quest closed.</b> It is off the board; its text and your reason stay here.</> },
};

/** What the last action did, from the `?notice=` it came back with. */
export function QuestNotice({ notice }: { notice: string | string[] | undefined }) {
  const shown = typeof notice === 'string' && Object.hasOwn(NOTICE, notice) ? NOTICE[notice] : undefined;
  return shown ? <RevealOnMount><p role="status" className="td-notice mb-4" data-tone={shown.tone}>{shown.text}</p></RevealOnMount> : null;
}

/** A draft's one next step, on its ticket. */
export function QuestPublishForm({ slug, taskId, action }: { slug: string; taskId: string; action: FormPost }) {
  return (
    <form action={action} className="grid gap-2">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="taskId" value={taskId} />
      <SubmitButton pendingLabel="Publishing…" className="td-btn td-btn-primary td-btn-lg">Publish quest</SubmitButton>
      <p className="td-more !mt-0 text-[12px]">It goes on the quest board for anyone to claim. The paths and proof commands are fixed from then on.</p>
    </form>
  );
}

/** Everything a maintainer can do to a quest, below what a contributor reads. */
export function QuestControls({
  controls,
  claimVersion,
  slug,
  taskId,
  requirement,
  hasPlanningRequirements,
  markDoneAction,
  releaseAction,
  modelAction,
}: {
  controls: QuestControlsState;
  claimVersion: string | undefined;
  slug: string;
  taskId: string;
  requirement: TaskModelRequirement | null;
  hasPlanningRequirements: boolean;
  markDoneAction: FormPost;
  releaseAction: TaskFormAction;
  modelAction: TaskFormAction;
}) {
  const { editHref, requirementsHref, supersedeHref, closeHref, releaseOther, markDone, modelForm, frozenNote } = controls;
  const links = editHref || requirementsHref || supersedeHref || closeHref;
  // Publishing alone lives on the ticket, so there is nothing to head here.
  if (!links && !releaseOther && !markDone && !modelForm && !frozenNote) return null;
  return (
    <section aria-labelledby="maintain-title" className={styles.controls}>
      <h2 id="maintain-title">Maintain</h2>
      {frozenNote ? <p className={styles.note}>{frozenNote}</p> : null}
      {links ? (
        <div className={styles.actions}>
          {editHref ? <Link href={editHref} className="td-btn">Edit quest</Link> : null}
          {requirementsHref ? <Link href={requirementsHref} className="td-btn">{hasPlanningRequirements ? 'Edit planning requirements' : 'Set planning requirements'}</Link> : null}
          {supersedeHref ? <Link href={supersedeHref} className="td-btn">Mark superseded</Link> : null}
          {closeHref ? <Link href={closeHref} className="td-btn">Close quest</Link> : null}
        </div>
      ) : null}
      {releaseOther && claimVersion ? <TaskReleaseForm action={releaseAction} slug={slug} taskId={taskId} claimVersion={claimVersion} /> : null}
      {markDone ? (
        <details className="td-details">
          <summary>Mark done</summary>
          <form action={markDoneAction} className="td-details-body grid gap-2">
            <input type="hidden" name="slug" value={slug} />
            <input type="hidden" name="taskId" value={taskId} />
            <p className="td-more !mt-0">For work you merged without a green Gauntlet check.</p>
            <input className="td-input" name="pullNumber" inputMode="numeric" pattern="#?[0-9]+" required placeholder="Pull request number, like 12" aria-label="Pull request number" />
            <div>
              <SubmitButton pendingLabel="Saving…" className="td-btn">Mark done</SubmitButton>
            </div>
          </form>
        </details>
      ) : null}
      {modelForm ? (
        <details className="td-details">
          <summary>{requirement ? 'Edit instructions' : 'Set model instructions'}</summary>
          <div className="td-details-body">
            <TaskModelForm key={JSON.stringify(requirement)} action={modelAction} effortLevels={TASK_EFFORT_LEVELS} slug={slug} taskId={taskId} requirement={requirement} />
          </div>
        </details>
      ) : null}
    </section>
  );
}
