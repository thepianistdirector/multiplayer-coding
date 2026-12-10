import type { TaskPublicationSummary } from '@multiplayer/server';

/** A plan freezes its quests. A quest published on its own stays editable until someone claims it. */
export function taskPublicationFrozen(publication?: TaskPublicationSummary, claimed = false): boolean {
  return Boolean(publication?.publicationId || publication?.state === 'SUBMITTED' || (publication?.state === 'PUBLISHED' && claimed));
}
