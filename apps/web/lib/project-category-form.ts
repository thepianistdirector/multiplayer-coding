import { isDomainError } from '@multiplayer/domain';
import type { UpdateProjectCategoryInput } from '@multiplayer/server';

/** The category form's state after a refused or unconfirmed save; a confirmed save redirects. */
export type ProjectCategoryState =
  | { status: 'idle' }
  | { status: 'rejected' | 'uncertain'; message: string; value: string };

export type ProjectCategoryAction = (previous: ProjectCategoryState, data: FormData) => Promise<ProjectCategoryState>;

/** The saved category the page was rendered with: a JSON string, decoded exactly and never trimmed. */
function savedCategory(field: FormDataEntryValue | null): string | null {
  if (typeof field !== 'string') return null;
  try {
    const parsed: unknown = JSON.parse(field);
    return typeof parsed === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

export interface ProjectCategoryDependencies {
  update(input: UpdateProjectCategoryInput): Promise<unknown>;
  persist(): Promise<void>;
  revalidate(): void;
}

/**
 * Save through the same server path as tanduna.projects.update (category). The typed value is trimmed, like at
 * creation; the saved value the page was rendered with travels JSON-encoded in `expected`. Returns null once saved.
 */
export async function saveProjectCategory(data: FormData, dependencies: ProjectCategoryDependencies): Promise<ProjectCategoryState | null> {
  const raw = data.get('category');
  const value = typeof raw === 'string' ? raw.trim() : '';
  const rejected = (message: string): ProjectCategoryState => ({ status: 'rejected', message, value });
  const expected = savedCategory(data.get('expected'));
  if (expected === null) return rejected('This page is out of date. Your entry is kept; reload the page before saving.');
  try {
    await dependencies.update({ expected, content: value });
  } catch (error) {
    if (!isDomainError(error)) throw error;
    if (error.code === 'CONFLICT') return rejected('Someone changed the category after you opened this page. Your entry is kept; reload to see the saved one.');
    if (error.code === 'FORBIDDEN' || error.code === 'NOT_FOUND') return rejected('Only a project owner or admin can change its category.');
    if (error.code === 'INVALID_INPUT') return rejected(`${error.message} Your entry is kept.`);
    throw error;
  }
  await dependencies.persist();
  dependencies.revalidate();
  return null;
}
