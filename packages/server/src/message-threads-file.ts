import {
  resolveMessageMentions,
  mentionNotifications,
  messageWithMentions,
  mentionsForMessage,
} from './message-mentions.js';
import { DomainError } from '@multiplayer/domain';
import type { MultiplayerApp } from './app.js';
import type { Message } from './models.js';
import { getScopedChannelMetadata } from './channel-history-file.js';
import {
  compareHistoryRows,
  historyNavigation,
  invalidHistoryInput,
  validateHistoryMessageId,
} from './channel-history.js';
import { appendChannelMessage } from './channel-history-file-state.js';
import { canReactFile, reactionStatesFile } from './message-reactions.js';
import {
  threadScopeKey,
  parseThreadQuery,
  threadSummariesFile,
  validateThreadReply,
  validateThreadNonce,
  type MessageThreadQuery,
  type MessageThreadPage,
} from './message-threads.js';
import {
  taskPublicationPersistence,
  withTaskPublicationWrite,
} from './task-publication-file-persistence.js';
import { createId, now } from './ids.js';
async function scope(app: MultiplayerApp, slug: string, rootId: string, viewer: string | null) {
  validateHistoryMessageId(rootId);
  const root = app.db.messages.find(
    (m) => m.id === rootId && !m.threadRootId && m.deletedAt === null,
  );
  if (!root) throw new DomainError('NOT_FOUND', 'Thread not found');
  const metadata = await getScopedChannelMetadata(app, slug, root.channelId, viewer);
  if (metadata.project.id !== root.projectId || root.deletedAt !== null)
    throw new DomainError('NOT_FOUND', 'Thread not found');
  return { root, metadata };
}
export async function readMessageThread(
  app: MultiplayerApp,
  slug: string,
  rootId: string,
  viewer: string | null,
  query: MessageThreadQuery = {},
): Promise<MessageThreadPage> {
  const { root, metadata } = await scope(app, slug, rootId, viewer);
  const key = threadScopeKey(root.projectId, root.channelId, root.id),
    parsed = parseThreadQuery(key, query);
  const positions = new Map(
    app.db.messageArrivalPositions
      .filter((p) => p.projectId === root.projectId)
      .map((p) => [p.messageId, p.position]),
  );
  const current =
    app.db.projectMessageCounters.find((p) => p.projectId === root.projectId)?.lastPosition ?? 0;
  const ceiling = parsed.anchor?.ceiling ?? current;
  const all = app.db.messages.filter(
    (m) =>
      m.projectId === root.projectId &&
      m.channelId === root.channelId &&
      m.threadRootId === root.id,
  );
  if (
    parsed.anchor &&
    (!all.some(
      (m) =>
        m.id === parsed.anchor!.id &&
        m.createdAt === parsed.anchor!.createdAt &&
        positions.get(m.id)! <= ceiling,
    ) ||
      ceiling > current)
  )
    invalidHistoryInput('Invalid thread cursor');
  const rows = all
    .filter((m) => m.deletedAt === null && positions.get(m.id)! <= ceiling)
    .sort(compareHistoryRows);
  const focused = query.focus ? rows.find((m) => m.id === query.focus) : undefined;
  if (query.focus && !focused) throw new DomainError('NOT_FOUND', 'Reply not found');
  const page = focused
    ? rows.filter((m) => compareHistoryRows(m, focused) >= 0).slice(0, parsed.limit)
    : parsed.direction === 'before'
      ? rows.filter((m) => compareHistoryRows(m, parsed.anchor!) < 0).slice(-parsed.limit)
      : parsed.direction === 'after'
        ? rows.filter((m) => compareHistoryRows(m, parsed.anchor!) > 0).slice(0, parsed.limit)
        : rows.slice(-parsed.limit);
  const first = page[0] ?? parsed.anchor,
    last = page.at(-1) ?? parsed.anchor;
  const map = (m: Message) => ({
    id: m.id,
    body: m.body,
    mentions: mentionsForMessage(app.db, m),
    createdAt: m.createdAt,
    authorType: m.authorType,
    authorDisplayName:
      app.db.users.find((u) => u.id === m.authorUserId)?.displayName ?? m.authorType,
    arrivalPosition: positions.get(m.id)!,
  });
  const viewerCanReact = canReactFile(app.db, metadata.project, viewer);
  return {
    ...metadata,
    root: map(root),
    replies: page.map(map),
    summary: threadSummariesFile(app.db, [root.id], viewer)[0]!,
    canReply:
      viewerCanReact && app.db.users.some((u) => u.id === viewer && u.usernameClaimedAt != null),
    canReact: viewerCanReact,
    canSubscribe: metadata.viewerMembershipRole !== null,
    reactionStates: reactionStatesFile(app.db, [root.id, ...page.map((m) => m.id)], viewer),
    arrivalCeiling: ceiling,
    ...historyNavigation(
      key,
      ceiling,
      page,
      parsed.anchor,
      Boolean(first && rows.some((m) => compareHistoryRows(m, first) < 0)),
      Boolean(last && rows.some((m) => compareHistoryRows(m, last) > 0)),
    ),
  };
}
export function setThreadSubscription(
  app: MultiplayerApp,
  actor: string,
  slug: string,
  rootId: string,
  active: boolean,
) {
  return withTaskPublicationWrite(app, async () => {
    const { root, metadata } = await scope(app, slug, rootId, actor);
    if (typeof active !== 'boolean') throw new DomainError('INVALID_INPUT', 'Invalid subscription');
    if (!metadata.viewerMembershipRole)
      throw new DomainError('FORBIDDEN', 'Current membership required');
    const matches = (s: { rootMessageId: string; userId: string }) =>
      s.rootMessageId === rootId && s.userId === actor;
    if (app.db.threadSubscriptions.some(matches) !== active) {
      const staged = {
        ...app.db,
        threadSubscriptions: [
          ...app.db.threadSubscriptions.filter((s) => !matches(s)),
          ...(active
            ? [
                {
                  rootMessageId: root.id,
                  projectId: root.projectId,
                  channelId: root.channelId,
                  userId: actor,
                },
              ]
            : []),
        ],
      };
      await taskPublicationPersistence(app)(staged, () => {
        app.db.threadSubscriptions = staged.threadSubscriptions;
      });
    }
    return threadSummariesFile(app.db, [root.id], actor)[0]!;
  });
}
export function postThreadReply(
  app: MultiplayerApp,
  actor: string,
  slug: string,
  rootId: string,
  body: string,
  nonce: string,
) {
  return withTaskPublicationWrite(app, async () => {
    const { root, metadata } = await scope(app, slug, rootId, actor);
    if (
      !canReactFile(app.db, metadata.project, actor) ||
      !app.db.users.some((u) => u.id === actor && u.usernameClaimedAt != null)
    )
      throw new DomainError(
        'FORBIDDEN',
        'Current membership with channel.write and claimed username required',
      );
    validateThreadNonce(nonce);
    const existing = app.db.messages.find(
      (m) => m.channelId === root.channelId && m.nonce === nonce,
    );
    if (existing) {
      if (existing.threadRootId !== root.id || existing.authorUserId !== actor)
        throw new DomainError('CONFLICT', 'Message nonce already used', {
          kind: 'THREAD_NONCE_SCOPE',
        });
      return messageWithMentions(app.db,existing);
    }
    validateThreadReply(body, nonce);
    const message: Message = {
      id: createId('msg'),
      projectId: root.projectId,
      channelId: root.channelId,
      threadRootId: root.id,
      authorUserId: actor,
      authorType: 'HUMAN',
      body,
      nonce,
      createdAt: now(),
      deletedAt: null,
    };
    const mentions = resolveMessageMentions(app.db,message);
    const mentioned = mentionNotifications(app.db,message,mentions);
    const recipients = app.db.threadSubscriptions.filter(
      (s) =>
        s.rootMessageId === root.id &&
        s.userId !== actor &&
        !mentioned.some(n=>n.userId===s.userId) &&
        app.db.projectMembers.some((m) => m.projectId === root.projectId && m.userId === s.userId),
    );
    const replyNotifications = recipients.map((s) => ({
      id: createId('ntf'),
      userId: s.userId,
      title: 'New thread reply',
      body: 'A thread you follow has a new reply.',
      read: false,
      category: 'REPLY' as const,
      replyMessageId: message.id,
      targetUrl: `/p/${encodeURIComponent(slug)}/threads/${encodeURIComponent(root.id)}?reply=${encodeURIComponent(message.id)}#message-${encodeURIComponent(message.id)}`,
      readAt: null,
      archivedAt: null,
      createdAt: message.createdAt,
    }));
    const staged = {
      ...app.db,
      messageMentions: [...app.db.messageMentions,mentions],
      messages: [...app.db.messages],
      projectMessageCounters: app.db.projectMessageCounters.map((c) => ({ ...c })),
      messageArrivalPositions: [...app.db.messageArrivalPositions],
      notifications: [...app.db.notifications, ...mentioned, ...replyNotifications],
    };
    appendChannelMessage(staged, message);
    await taskPublicationPersistence(app)(staged, () => {
      app.db.messageMentions = staged.messageMentions;
      app.db.messages = staged.messages;
      app.db.projectMessageCounters = staged.projectMessageCounters;
      app.db.messageArrivalPositions = staged.messageArrivalPositions;
      // Ordinary notification producers and inbox triage do not use this queue.
      // Commit only this reply's delta, preserving their concurrent additions and
      // changes. A queued ordinary save then captures the complete current array.
      for (const notification of [...mentioned,...replyNotifications]) app.db.notifications.push(notification);
    });
    void app.adapters.realtime.publish(
      `project:${root.projectId}`,
      'message.reply.created',
      messageWithMentions(app.db,message),
    );
    return messageWithMentions(app.db,message);
  });
}
