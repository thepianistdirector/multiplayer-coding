import { isLiveThreadMessage } from './message-threads.js';
import { DomainError } from '@multiplayer/domain';
import type { MultiplayerApp } from './app.js';
import { getScopedChannelMetadata } from './channel-history-file.js';
import {
  canReactFile,
  reactionStatesFile,
  validateReactionInput,
  type MessageReactionKey,
} from './message-reactions.js';
import {
  withTaskPublicationWrite,
  taskPublicationPersistence,
} from './task-publication-file-persistence.js';
export function setMessageReaction(
  app: MultiplayerApp,
  actor: string,
  slug: string,
  channelId: string,
  messageId: string,
  key: MessageReactionKey,
  active: boolean,
) {
  return withTaskPublicationWrite(app, async () => {
    const scoped = await getScopedChannelMetadata(app, slug, channelId, actor);
    validateReactionInput(messageId, key, active);
    if (!canReactFile(app.db, scoped.project, actor))
      throw new DomainError('FORBIDDEN', 'Current membership with channel.write required');
    if (
      !app.db.messages.some(
        (m) =>
          m.id === messageId &&
          m.projectId === scoped.project.id &&
          m.channelId === channelId &&
          isLiveThreadMessage(app.db,m),
      )
    )
      throw new DomainError('NOT_FOUND', 'Message not found');
    const matches = (r: { messageId: string; userId: string; key: MessageReactionKey }) =>
      r.messageId === messageId && r.userId === actor && r.key === key;
    if (app.db.messageReactions.some(matches) === active)
      return reactionStatesFile(app.db, [messageId], actor)[0]!;
    const version =
      app.db.messageReactionVersions.find((r) => r.messageId === messageId)?.version ?? 0;
    if (!Number.isSafeInteger(version) || version < 0 || version >= Number.MAX_SAFE_INTEGER)
      throw new DomainError('INVALID_STATE', 'Message reaction capacity reached');
    const staged = {
      ...app.db,
      messageReactions: [
        ...app.db.messageReactions.filter((r) => !matches(r)),
        ...(active ? [{ messageId, userId: actor, key }] : []),
      ],
      messageReactionVersions: [
        ...app.db.messageReactionVersions.filter((r) => r.messageId !== messageId),
        { messageId, version: version + 1 },
      ],
    };
    await taskPublicationPersistence(app)(staged, () => {
      app.db.messageReactions = staged.messageReactions;
      app.db.messageReactionVersions = staged.messageReactionVersions;
    });
    return reactionStatesFile(app.db, [messageId], actor)[0]!;
  });
}
