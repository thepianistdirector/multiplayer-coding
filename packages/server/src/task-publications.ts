import { canonicalize, DomainError, type TaskRevisionFields } from '@multiplayer/domain';

export const QUEST_STARTED = 'Claimed or started quests cannot be edited. Create a new quest instead.';
const PUBLISHED_TEXT_FIELDS = ['title', 'goal', 'body', 'acceptanceCriteria'] as const;

/** A published quest's edit may change only its text; repository, paths, commands and policies stay as reviewed. */
export const PUBLISHED_TEXT_ONLY =
  'A published quest can change only its title, goal, body and acceptance criteria. Create a new quest for other changes.';

export function requirePublishedTextOnly(current: TaskRevisionFields, next: TaskRevisionFields): void {
  const rest = (fields: TaskRevisionFields) => {
    const copy: Record<string, unknown> = { ...fields };
    for (const key of PUBLISHED_TEXT_FIELDS) delete copy[key];
    return canonicalize(copy);
  };
  if (rest(current) !== rest(next))
    throw new DomainError('INVALID_STATE', PUBLISHED_TEXT_ONLY);
}
