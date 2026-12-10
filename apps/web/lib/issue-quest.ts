import { isDomainError } from '@multiplayer/domain';
import type { AppContract, RepositoryIssue } from '@multiplayer/server';
import { emptyTaskCreateValues, TASK_CREATE_LIMITS, type TaskCreateValues } from './task-create-form';

/** "7", "#7" or the issue's own address in `repository`; null for anything else. */
export function parseIssueReference(value: string, repository: string): number | null {
  const text = value.trim();
  const address = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/issues\/(\d{1,9})(?:[/?#].*)?$/i.exec(text);
  if (address && address[1]!.toLowerCase() !== repository.toLowerCase()) return null;
  const number = Number((address ? address[2] : /^#?(\d{1,9})$/.exec(text)?.[1]) ?? 0);
  return number > 0 ? number : null;
}

/**
 * The new-quest form filled from an issue: its title, its text and a link back. The goal and the
 * acceptance criteria stay empty, so nothing can be saved until the maintainer has written them.
 */
export function questFromIssue(issue: RepositoryIssue): TaskCreateValues {
  const link = `From GitHub issue #${issue.number}: ${issue.url}`;
  const text = issue.body.replace(/\r\n?/g, '\n').trim().slice(0, TASK_CREATE_LIMITS.body - link.length - 2).trimEnd();
  return {
    ...emptyTaskCreateValues(),
    title: issue.title.slice(0, TASK_CREATE_LIMITS.title),
    body: text ? `${text}\n\n${link}` : link,
  };
}

/** What the new-quest page shows: the form (blank or filled from an issue), or the issues to pick from. */
export type QuestStart =
  | { step: 'write'; issue: RepositoryIssue | null }
  | { step: 'pick'; issues: RepositoryIssue[] | null; problem: string | null };

export async function questStart(
  app: Pick<AppContract, 'listRepositoryIssues' | 'getRepositoryIssue'>,
  actorId: string,
  projectSlug: string,
  repository: string,
  search: { from?: string | string[]; issue?: string | string[] },
): Promise<QuestStart> {
  let problem: string | null = null;
  if (typeof search.issue === 'string') {
    const number = parseIssueReference(search.issue, repository);
    if (number === null) problem = `Enter the number or link of an issue in ${repository}.`;
    else {
      try {
        return { step: 'write', issue: await app.getRepositoryIssue(actorId, projectSlug, number) };
      } catch (error) {
        problem = explain(error);
      }
    }
  } else if (search.from !== 'issues') return { step: 'write', issue: null };
  try {
    return { step: 'pick', issues: await app.listRepositoryIssues(actorId, projectSlug), problem };
  } catch (error) {
    return { step: 'pick', issues: null, problem: problem ?? explain(error) };
  }
}

function explain(error: unknown): string {
  if (isDomainError(error)) return error.message;
  throw error;
}
