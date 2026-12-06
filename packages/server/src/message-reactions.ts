import { isLiveThreadMessage } from './message-threads.js';
import {
  DomainError,
  capabilitiesForProjectRole,
  capabilitiesForOrgRole,
} from '@multiplayer/domain';
import type { AppDatabase, Project } from './models.js';
import { validateHistoryMessageId } from './channel-history.js';
export const MESSAGE_REACTION_PRESETS = [
  { key: 'like', symbol: '👍', label: 'Like' },
  { key: 'heart', symbol: '❤️', label: 'Love' },
  { key: 'celebrate', symbol: '🎉', label: 'Celebrate' },
  { key: 'rocket', symbol: '🚀', label: 'Rocket' },
  { key: 'eyes', symbol: '👀', label: 'Eyes' },
  { key: 'idea', symbol: '💡', label: 'Idea' },
] as const;
export type MessageReactionKey = (typeof MESSAGE_REACTION_PRESETS)[number]['key'];
export interface MessageReactionState {
  messageId: string;
  version: number;
  reactions: Array<{ key: MessageReactionKey; count: number; viewerReacted: boolean }>;
}
export interface SavedMessageReaction {
  messageId: string;
  userId: string;
  key: MessageReactionKey;
}
export interface SavedMessageReactionVersion {
  messageId: string;
  version: number;
}
export function validateReactionInput(
  messageId: string,
  key: MessageReactionKey,
  active: boolean,
): void {
  validateHistoryMessageId(messageId);
  if (!MESSAGE_REACTION_PRESETS.some((p) => p.key === key) || typeof active !== 'boolean')
    throw new DomainError('INVALID_INPUT', 'Invalid message reaction');
}
export function canReactFile(db: AppDatabase, project: Project, actor: string | null): boolean {
  const member = db.projectMembers.find((m) => m.projectId === project.id && m.userId === actor);
  if (!member) return false;
  const org = db.organizationMembers.find(
    (m) => m.organizationId === project.organizationId && m.userId === actor,
  );
  return (
    capabilitiesForProjectRole(member.role).has('channel.write') ||
    Boolean(org && capabilitiesForOrgRole(org.role).has('channel.write'))
  );
}
export function reactionStatesFile(
  db: AppDatabase,
  messageIds: string[],
  viewer: string | null,
): MessageReactionState[] {
  if(messageIds.some(id=>!db.messages.some(m=>m.id===id && isLiveThreadMessage(db,m)))) throw new DomainError('NOT_FOUND','Message not found');
  const selected = new Set(messageIds);
  const rows = db.messageReactions.filter((r) => selected.has(r.messageId));
  return messageIds.map((messageId) => ({
    messageId,
    version: db.messageReactionVersions.find((r) => r.messageId === messageId)?.version ?? 0,
    reactions: MESSAGE_REACTION_PRESETS.map(({ key }) => ({
      key,
      count: rows.filter((r) => r.messageId === messageId && r.key === key).length,
      viewerReacted: rows.some(
        (r) => r.messageId === messageId && r.key === key && r.userId === viewer,
      ),
    })),
  }));
}
