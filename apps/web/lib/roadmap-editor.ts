import { parseProjectRoadmap, type ProjectRoadmap } from '@multiplayer/server/project-roadmap';

export type RoadmapSaveResult =
  | { status: 'saved'; updatedAt: number }
  | { status: 'invalid' | 'conflict' | 'unavailable' | 'unknown' };

export const IMPORT_LIMIT = 512 * 1024;

/** A plain roadmap is portable. The project and its concurrency token stay with the original editor. */
export function roadmapFile(value: ProjectRoadmap): string {
  return JSON.stringify(value, null, 2) + '\n';
}

export function importRoadmap(raw: string): ProjectRoadmap {
  let data: unknown;
  try {
    data = JSON.parse(raw.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('Choose a valid roadmap.json file.');
  }
  return parseProjectRoadmap(data);
}
