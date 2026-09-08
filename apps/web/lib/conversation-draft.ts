/** Drafts stay in this tab's memory while navigating. Nothing is written to browser storage. */
export interface ConversationDraft {
  body: string;
  nonce: string;
}

const drafts = new Map<string, ConversationDraft>();
let currentActor: string | null = null;

function actorScope(actorId: string): void {
  if (currentActor !== actorId) {
    drafts.clear();
    currentActor = actorId;
  }
}

export function readConversationDraft(
  actorId: string,
  destination: string,
): ConversationDraft | null {
  actorScope(actorId);
  const value = drafts.get(destination);
  return value ? { ...value } : null;
}

export function keepConversationDraft(
  actorId: string,
  destination: string,
  value: ConversationDraft,
): void {
  actorScope(actorId);
  drafts.delete(destination);
  // Bound memory without retaining old pages indefinitely.
  if (drafts.size >= 20) drafts.delete(drafts.keys().next().value!);
  drafts.set(destination, { ...value });
}
