import type { AppContract } from '@multiplayer/server';
import { isFrameworkControlError } from './conversation-form';

export interface ProgressBaselineDisplay {
  taskCount: number;
  waveCount: number;
  confirmedAt: number;
}

export type ProgressBaselineState =
  | { status: 'idle' }
  | { status: 'saved' | 'existing'; projectSlug: string; baseline: ProgressBaselineDisplay }
  | { status: 'error'; projectSlug: string; message: string };

export type ProgressBaselineAction = (state: ProgressBaselineState, formData: FormData) => Promise<ProgressBaselineState>;

export function progressBaselineDisplay(value: ProgressBaselineDisplay): ProgressBaselineDisplay {
  return { taskCount: value.taskCount, waveCount: value.waveCount, confirmedAt: value.confirmedAt };
}

/** The route binds the project; neither previous client state nor form fields select the actor or project. */
export async function confirmProgressBaseline(
  projectSlug: string,
  _previous: ProgressBaselineState,
  formData: FormData,
  dependencies: {
    actorId(): Promise<string>;
    app(): Promise<AppContract>;
    persist(app: AppContract): Promise<void>;
    revalidate(slug: string): void;
  },
): Promise<ProgressBaselineState> {
  if (formData.get('confirmBaseline') !== 'yes') {
    return { status: 'error', projectSlug, message: 'Confirm that the current published scope should become the fixed original plan.' };
  }
  try {
    const actorId = await dependencies.actorId();
    const app = await dependencies.app();
    const result = await app.confirmProjectProgressBaseline(actorId, projectSlug);
    await dependencies.persist(app);
    const readback = await app.getProjectProgress(projectSlug, actorId);
    const baseline = readback.originalBaseline;
    if (!baseline || readback.project.slug !== projectSlug || readback.project.id !== baseline.projectId || baseline.projectId !== result.baseline.projectId || baseline.taskCount !== result.baseline.taskCount || baseline.waveCount !== result.baseline.waveCount || baseline.confirmedAt !== result.baseline.confirmedAt) {
      throw new Error('Original plan readback did not match');
    }
    dependencies.revalidate(readback.project.slug);
    return { status: result.created ? 'saved' : 'existing', projectSlug: readback.project.slug, baseline: progressBaselineDisplay(baseline) };
  } catch (error) {
    if (isFrameworkControlError(error)) throw error;
    return { status: 'error', projectSlug, message: 'The server did not confirm the original plan. Reload to check the saved reference, or try again.' };
  }
}
