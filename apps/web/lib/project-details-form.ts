import { isDomainError } from '@multiplayer/domain';
import type { Project, ProjectIdentitySnapshot, UpdateProjectIdentityInput } from '@multiplayer/server';

/** The name-and-tagline form's state after a refused or unconfirmed save; a confirmed save redirects. */
export type ProjectDetailsState =
  | { status: 'idle' }
  | { status: 'rejected' | 'uncertain'; message: string; values: ProjectIdentitySnapshot };

export type ProjectDetailsAction = (previous: ProjectDetailsState, data: FormData) => Promise<ProjectDetailsState>;

/** The snapshot the form was rendered with, carried as one JSON field so any saved text round-trips. */
export function detailsExpectedField(project: Pick<Project, 'name' | 'tagline'>): string {
  return JSON.stringify({ name: project.name, tagline: project.tagline });
}

const text = (data: FormData, name: string) => {
  const value = data.get(name);
  return typeof value === 'string' ? value : '';
};

/** Read the submitted form: the typed values trimmed, and the rendered snapshot exactly as it was. */
export function readProjectDetails(data: FormData): { values: ProjectIdentitySnapshot; expected: ProjectIdentitySnapshot | null } {
  const values = { name: text(data, 'name').trim(), tagline: text(data, 'tagline').trim() };
  try {
    const parsed: unknown = JSON.parse(text(data, 'expected'));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const { name, tagline, ...rest } = parsed as Record<string, unknown>;
      if (typeof name === 'string' && typeof tagline === 'string' && Object.keys(rest).length === 0) return { values, expected: { name, tagline } };
    }
  } catch {
    // Not JSON: treated as a page that must be reloaded.
  }
  return { values, expected: null };
}

export interface ProjectDetailsDependencies {
  update(input: UpdateProjectIdentityInput): Promise<unknown>;
  persist(): Promise<void>;
  revalidate(): void;
}

/** Save through the same server path as tanduna.projects.update (identity). Returns null once the save is confirmed. */
export async function saveProjectDetails(data: FormData, dependencies: ProjectDetailsDependencies): Promise<ProjectDetailsState | null> {
  const { values, expected } = readProjectDetails(data);
  const rejected = (message: string): ProjectDetailsState => ({ status: 'rejected', message, values });
  if (!expected) return rejected('This page is out of date. Your entries are kept; reload the page before saving.');
  try {
    await dependencies.update({ expected, content: values });
  } catch (error) {
    if (!isDomainError(error)) throw error;
    if (error.code === 'CONFLICT') return rejected('Someone changed these details after you opened this page. Your entries are kept; reload to see the saved ones.');
    if (error.code === 'FORBIDDEN' || error.code === 'NOT_FOUND') return rejected('Only a project owner or admin can change its name and tagline.');
    if (error.code === 'INVALID_INPUT') return rejected(`${error.message} Your entries are kept.`);
    throw error;
  }
  await dependencies.persist();
  dependencies.revalidate();
  return null;
}
