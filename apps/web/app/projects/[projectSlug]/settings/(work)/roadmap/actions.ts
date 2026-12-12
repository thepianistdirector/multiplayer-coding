'use server';

import { isDomainError } from '@multiplayer/domain';
import { parseUpdateProjectRoadmapInput } from '@multiplayer/server';
import { revalidatePath } from 'next/cache';
import { currentActor } from '../../../../../../lib/actor';
import { getApp, saveApp } from '../../../../../../lib/app-instance';
import type { RoadmapSaveResult } from '../../../../../../lib/roadmap-editor';

/** Use the version the editor opened. Reading a newer token here could overwrite a concurrent edit. */
export async function saveRoadmap(slug: string, expectedUpdatedAt: number | null, roadmap: unknown): Promise<RoadmapSaveResult> {
  try {
    const actor = await currentActor();
    if (!actor) return { status: 'unavailable' };
    const app = await getApp();
    const project = await app.getPublicProject(slug, actor.id);
    if (!(await app.capabilitiesFor(actor.id, project)).has('project.configure')) return { status: 'unavailable' };
    const input = parseUpdateProjectRoadmapInput({ expectedUpdatedAt, roadmap });
    // The existing writer also supports deletion. This editor only creates or edits.
    if (!input.roadmap) return { status: 'invalid' };
    const saved = await app.updateProjectRoadmap(actor.id, project.slug, input);
    if (!saved.roadmap || !saved.updatedAt) return { status: 'unknown' };
    await saveApp(app);
    revalidatePath(`/projects/${project.slug}`);
    revalidatePath(`/projects/${project.slug}/settings/roadmap`);
    return { status: 'saved', updatedAt: saved.updatedAt };
  } catch (error) {
    if (isDomainError(error)) {
      if (error.code === 'CONFLICT') return { status: 'conflict' };
      if (error.code === 'INVALID_INPUT') return { status: 'invalid' };
      if (['FORBIDDEN', 'UNAUTHORIZED', 'NOT_FOUND', 'PRIVATE_PROJECT'].includes(error.code)) return { status: 'unavailable' };
    }
    return { status: 'unknown' };
  }
}
