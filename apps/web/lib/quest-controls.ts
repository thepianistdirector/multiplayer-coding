import { capabilitiesForProjectRole, type ProjectRole } from '@multiplayer/domain';
import type { AppContract, Project } from '@multiplayer/server';
import type { TaskPublicationStatusData } from '../components/tanduna/TaskPublicationStatus';
import { isOpenTask } from '../components/tanduna/labels';
import { questCanBeClosed } from './task-close-form';
import { taskPublicationFrozen } from './task-publication-web';
import { legacyTaskCanBeSuperseded } from './task-supersession-form';

type ControlsApp = Pick<AppContract, 'capabilitiesFor' | 'loadProjectWorkspace'>;
type SavedTask = Awaited<ReturnType<AppContract['getScopedTask']>>['task'];

/** What this viewer may do to the quest beyond claiming it. The server checks each action again. */
export interface QuestControlsState {
  publish: boolean;
  markDone: boolean;
  /** A maintainer may release someone else's claim; the holder releases their own from the claim box. */
  releaseOther: boolean;
  modelForm: boolean;
  editHref: string | null;
  requirementsHref: string | null;
  supersedeHref: string | null;
  closeHref: string | null;
  frozenNote: string | null;
}

export async function questControls({
  app,
  project,
  task,
  publication,
  pledgeCount,
  viewerId,
}: {
  app: ControlsApp;
  project: Project;
  task: SavedTask;
  publication: TaskPublicationStatusData | null;
  pledgeCount: number;
  viewerId: string | null;
}): Promise<QuestControlsState | null> {
  if (!viewerId) return null;
  // `effective` is the project role plus organization owner or admin; `ofRole` is the project role alone.
  const effective = (await app.capabilitiesFor(viewerId, project)).has('task.create');
  const members = await app.loadProjectWorkspace(project.slug, viewerId).then((view) => view.members, () => []);
  const membership = members.find((member) => member.userId === viewerId) ?? null;
  const ofRole = membership ? capabilitiesForProjectRole(membership.role as ProjectRole).has('task.create') : false;

  const state = publication?.state;
  const claim = task.claim ?? null;
  const open = isOpenTask(task.status);
  const unpublished = state === 'DRAFT' || state === 'SUBMITTED';
  const frozen = taskPublicationFrozen(publication ?? undefined, Boolean(claim));
  // Editing, closing and the rest live on their own routes next to the downloadable brief.
  const base = `/projects/${project.slug}/quests/${task.id}`;

  const controls: QuestControlsState = {
    // The database also requires project membership for any quest write.
    publish: membership !== null && effective && state === 'DRAFT' && !task.supersession,
    markDone: ofRole && !unpublished && !task.supersession && open,
    releaseOther: ofRole && claim !== null && claim.userId !== viewerId && task.status === 'CLAIMED',
    modelForm: ofRole && !frozen && !task.supersession && state !== 'PUBLISHED',
    editHref: ofRole && !frozen && !task.supersession ? `${base}/edit` : null,
    // The server also refuses quests with pledge, run, build-slot or manifest history.
    requirementsHref: ofRole && state === 'DRAFT' && !task.supersession && !claim && (task.status === 'BACKLOG' || task.status === 'READY') ? `${base}/requirements` : null,
    supersedeHref: effective && project.visibility === 'PUBLIC' && legacyTaskCanBeSuperseded(task, publication ?? undefined) ? `${base}/supersede` : null,
    closeHref: effective && questCanBeClosed(task, publication ?? undefined, pledgeCount) ? `${base}/close` : null,
    frozenNote: effective && frozen
      ? publication?.publicationId ? 'This quest came from a published plan, so its text is frozen.' : 'The text is frozen while someone is working on it.'
      : null,
  };
  return Object.values(controls).some(Boolean) ? controls : null;
}
