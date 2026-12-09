import type { CloseQuestInput, Task } from '@multiplayer/server';

type Publication = { state: string; publicationId: string | null } | null | undefined;

/**
 * Closing takes an open quest off the board without a replacement. These are the
 * server's own conditions (`closeQuest`), so the quest page offers the action only
 * where it can succeed; the server still checks runs, slots and manifests.
 */
export function questCanBeClosed(
  task: Pick<Task, 'supersession' | 'claim' | 'status'>,
  publication: Publication,
  pledgeCount: number,
): boolean {
  // Any pledge, whatever its status, is history the server refuses to close over.
  if (task.supersession || task.claim || pledgeCount > 0 || (task.status !== 'BACKLOG' && task.status !== 'READY')) return false;
  if (!publication) return false;
  return (
    (publication.state === 'PUBLISHED' && publication.publicationId !== null) ||
    (publication.state === 'LEGACY_UNREVIEWED' && publication.publicationId === null)
  );
}

export const CLOSE_REASON_MAX = 2000;
export type CloseQuestState = { status: 'idle' } | { status: 'rejected' | 'uncertain'; message: string };
export type CloseQuestAction = (state: CloseQuestState, data: FormData) => Promise<CloseQuestState>;

/** What the maintainer saw, sent back so a quest that changed since is refused, not closed. */
export function closeExpectedFields(task: Pick<Task, 'revisionId' | 'revisionHash' | 'status' | 'modelRequirement'>) {
  return {
    revisionId: task.revisionId,
    revisionHash: task.revisionHash,
    status: task.status,
    modelRequirement: JSON.stringify(task.modelRequirement ?? null),
  };
}

const field = (data: FormData, name: string) => {
  const value = data.get(name);
  return typeof value === 'string' ? value : '';
};

export type CloseRead = { ok: true; input: CloseQuestInput } | { ok: false; message: string };

export function readCloseInput(taskId: string, data: FormData): CloseRead {
  const reason = field(data, 'reason').replace(/\r\n?/g, '\n').trim();
  if (!reason) return { ok: false, message: 'Say why the quest closes, for example "Already built in #131".' };
  if (Array.from(reason).length > CLOSE_REASON_MAX) return { ok: false, message: `Keep the reason to ${CLOSE_REASON_MAX} characters.` };
  const status = field(data, 'status');
  let modelRequirement: unknown;
  try {
    modelRequirement = JSON.parse(field(data, 'modelRequirement'));
  } catch {
    return { ok: false, message: 'Reload the quest before closing it.' };
  }
  if (status !== 'BACKLOG' && status !== 'READY') return { ok: false, message: 'Only an open quest can be closed.' };
  return {
    ok: true,
    input: {
      taskId,
      expected: {
        revisionId: field(data, 'revisionId'),
        revisionHash: field(data, 'revisionHash'),
        status,
        modelRequirement: modelRequirement as CloseQuestInput['expected']['modelRequirement'],
      },
      reason,
    },
  };
}
