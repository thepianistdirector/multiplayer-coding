import { mentionsForMessage } from './message-mentions.js';
import { threadSummariesFile } from './message-threads.js';
import { canReactFile, reactionStatesFile } from './message-reactions.js';
import { DomainError } from '@multiplayer/domain';
import type { MultiplayerApp } from './app.js';
import type { Message, Project } from './models.js';
import { now } from './ids.js';
import {
  taskPublicationPersistence,
  withTaskPublicationWrite,
} from './task-publication-file-persistence.js';
import {
  compareHistoryRows,
  historyNavigation,
  invalidHistoryInput,
  parseChannelHistoryQuery,
  validateHistoryMessageId,
  type ChannelHistoryPage,
  type ChannelHistoryQuery,
  type ChannelReadState,
  type ChannelUnreadList,
  type ScopedChannelMetadata,
} from './channel-history.js';

async function projectScope(
  app: MultiplayerApp,
  slug: string,
  viewer: string | null,
): Promise<Project> {
  const project = await app.getPublicProject(slug, viewer);
  if (
    (project.visibility !== 'PUBLIC' || project.status === 'DRAFT') &&
    !app.db.projectMembers.some((row) => row.projectId === project.id && row.userId === viewer)
  )
    throw new DomainError('NOT_FOUND', 'Channel not found');
  return project;
}
export async function getScopedChannelMetadata(
  app: MultiplayerApp,
  slug: string,
  channelId: string,
  viewer: string | null,
): Promise<ScopedChannelMetadata> {
  const project = await projectScope(app, slug, viewer);
  const channel = app.db.channels.find(
    (row) => row.projectId === project.id && row.id === channelId,
  );
  if (!channel) throw new DomainError('NOT_FOUND', 'Channel not found');
  return {
    project: { ...project },
    channel: { id: channel.id, name: channel.name },
    viewerMembershipRole:
      app.db.projectMembers.find((row) => row.projectId === project.id && row.userId === viewer)
        ?.role ?? null,
  };
}
function positions(app: MultiplayerApp, projectId: string): Map<string, number> {
  return new Map(
    app.db.messageArrivalPositions
      .filter((row) => row.projectId === projectId)
      .map((row) => [row.messageId, row.position]),
  );
}
function position(map: Map<string, number>, message: Message): number {
  const value = map.get(message.id);
  if (value === undefined)
    throw new DomainError('INVALID_STATE', 'Message arrival position is missing');
  return value;
}
function readState(
  app: MultiplayerApp,
  projectId: string,
  channelId: string,
  viewer: string | null,
  map: Map<string, number>,
): ChannelReadState | null {
  if (
    !viewer ||
    !app.db.projectMembers.some((row) => row.projectId === projectId && row.userId === viewer)
  )
    return null;
  const baseline = app.db.projectMemberReadBaselines.find(
    (row) => row.projectId === projectId && row.userId === viewer,
  );
  if (!baseline) throw new DomainError('INVALID_STATE', 'Membership read baseline is missing');
  const saved = app.db.channelReadStates.find(
    (row) => row.projectId === projectId && row.userId === viewer && row.channelId === channelId,
  );
  const readThrough = Math.max(baseline.joinPosition, saved?.readThrough ?? 0);
  const unread = app.db.messages.filter(
    (row) =>
      row.projectId === projectId &&
      row.channelId === channelId &&
      row.deletedAt === null &&
      !row.threadRootId &&
      row.authorUserId !== viewer &&
      position(map, row) > readThrough,
  );
  unread.sort(compareHistoryRows);
  return {
    observedArrivalCeiling:
      app.db.projectMessageCounters.find((row) => row.projectId === projectId)?.lastPosition ?? 0,
    readThrough,
    unreadCount: unread.length,
    firstUnreadMessageId: unread[0]?.id ?? null,
  };
}
export async function readChannelHistory(
  app: MultiplayerApp,
  slug: string,
  channelId: string,
  viewer: string | null,
  query: ChannelHistoryQuery = {},
): Promise<ChannelHistoryPage> {
  const metadata = await getScopedChannelMetadata(app, slug, channelId, viewer);
  // No await after scope: the file snapshot below is one synchronous observation.
  const parsed = parseChannelHistoryQuery(channelId, query),
    map = positions(app, metadata.project.id);
  const currentCeiling =
    app.db.projectMessageCounters.find((row) => row.projectId === metadata.project.id)
      ?.lastPosition ?? 0;
  const all = app.db.messages.filter(
    (row) => row.projectId === metadata.project.id && row.channelId === channelId && !row.threadRootId,
  );
  if (parsed.anchor) {
    const saved = all.find(
      (row) => row.id === parsed.anchor!.id && row.createdAt === parsed.anchor!.createdAt,
    );
    if (
      !saved ||
      parsed.anchor.ceiling > currentCeiling ||
      position(map, saved) > parsed.anchor.ceiling
    )
      invalidHistoryInput('Invalid history cursor');
  }
  const ceiling = parsed.anchor?.ceiling ?? currentCeiling;
  const rows = all
    .filter((row) => row.deletedAt === null && position(map, row) <= ceiling)
    .sort(compareHistoryRows);
  const state = readState(app, metadata.project.id, channelId, viewer, map);
  let page: Message[];
  if (parsed.direction === 'before')
    page = rows.filter((row) => compareHistoryRows(row, parsed.anchor!) < 0).slice(-parsed.limit);
  else if (parsed.direction === 'after')
    page = rows.filter((row) => compareHistoryRows(row, parsed.anchor!) > 0).slice(0, parsed.limit);
  else if (parsed.direction === 'unread' && state?.firstUnreadMessageId) {
    const first = rows.findIndex((row) => row.id === state.firstUnreadMessageId);
    page = first >= 0 ? rows.slice(first, first + parsed.limit) : rows.slice(-parsed.limit);
  } else page = rows.slice(-parsed.limit);
  const first = page[0] ?? parsed.anchor,
    last = page.at(-1) ?? parsed.anchor;
  return {
    ...metadata,
    order: 'oldest_first',
    threadSummaries: threadSummariesFile(app.db,page.map(row=>row.id),viewer),
    arrivalCeiling: ceiling,
    readState: state,
    reactionStates: reactionStatesFile(app.db, page.map(row => row.id), viewer),
    canReact: canReactFile(app.db, metadata.project, viewer),
    ...historyNavigation(
      channelId,
      ceiling,
      page,
      parsed.anchor,
      Boolean(first && rows.some((row) => compareHistoryRows(row, first) < 0)),
      Boolean(last && rows.some((row) => compareHistoryRows(row, last) > 0)),
    ),
    messages: page.map((row) => ({
      id: row.id,
      body: row.body,
      mentions: mentionsForMessage(app.db,row),
      createdAt: row.createdAt,
      authorType: row.authorType,
      authorDisplayName:
        app.db.users.find((user) => user.id === row.authorUserId)?.displayName ?? row.authorType,
      arrivalPosition: position(map, row),
    })),
  };
}
export async function advanceChannelRead(
  app: MultiplayerApp,
  actor: string,
  slug: string,
  channelId: string,
  throughMessageId: string,
): Promise<ChannelReadState> {
  return withTaskPublicationWrite(app, async () => {
    const metadata = await getScopedChannelMetadata(app, slug, channelId, actor);
    if (!metadata.viewerMembershipRole)
      throw new DomainError('FORBIDDEN', 'Current membership required');
    validateHistoryMessageId(throughMessageId);
    const message = app.db.messages.find(
      (row) =>
        row.projectId === metadata.project.id &&
        row.channelId === channelId &&
        row.id === throughMessageId &&
        !row.threadRootId &&
        row.deletedAt === null,
    );
    if (!message) throw new DomainError('NOT_FOUND', 'Message not found');
    const map = positions(app, metadata.project.id),
      current = readState(app, metadata.project.id, channelId, actor, map)!;
    const target = position(map, message);
    if (target <= current.readThrough) return current;
    const next = {
      projectId: metadata.project.id,
      userId: actor,
      channelId,
      readThrough: target,
      updatedAt: now(),
    };
    const staged = {
      ...app.db,
      channelReadStates: [
        ...app.db.channelReadStates.filter(
          (row) => row.channelId !== channelId || row.userId !== actor,
        ),
        next,
      ],
    };
    await taskPublicationPersistence(app)(staged, () => {
      app.db.channelReadStates = staged.channelReadStates;
    });
    return readState(
      app,
      metadata.project.id,
      channelId,
      actor,
      positions(app, metadata.project.id),
    )!;
  });
}
export async function listChannelUnread(
  app: MultiplayerApp,
  slug: string,
  viewer: string | null,
): Promise<ChannelUnreadList> {
  const project = await projectScope(app, slug, viewer),
    map = positions(app, project.id);
  const role =
    app.db.projectMembers.find((row) => row.projectId === project.id && row.userId === viewer)
      ?.role ?? null;
  return {
    project: { ...project },
    viewerMembershipRole: role,
    channels: app.db.channels
      .filter((row) => row.projectId === project.id)
      .sort((a, b) => Buffer.compare(Buffer.from(a.id), Buffer.from(b.id)))
      .map((row) => ({
        channel: { id: row.id, name: row.name },
        readState: readState(app, project.id, row.id, viewer, map),
      })),
  };
}
