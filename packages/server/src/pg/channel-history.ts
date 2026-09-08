import { loadMessageMentions } from './message-mentions.js';
import { threadSummaries } from './message-threads.js';
import { reactionStates, canReact } from './message-reactions.js';
import { DomainError, type ProjectRole } from '@multiplayer/domain';
import {
  historyNavigation,
  invalidHistoryInput,
  parseChannelHistoryQuery,
  validateHistoryMessageId,
  type ChannelHistoryPage,
  type ChannelHistoryQuery,
  type ChannelReadState,
  type ChannelUnreadList,
  type ScopedChannelMetadata,
  type HistoryAnchor,
} from '../channel-history.js';
import { loadPublicProfiles, loadVisibleProjectBySlug } from './authz.js';
import { withActor, type PgContext, type PoolClient } from './client.js';

export async function snapshot<T>(
  ctx: PgContext,
  viewer: string | null,
  operation: (tx: PoolClient) => Promise<T>,
): Promise<T> {
  const tx = await ctx.pool.connect();
  try {
    await tx.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await tx.query('SELECT set_config($1,$2,true)', ['app.user_id', viewer ?? '']);
    const value = await operation(tx);
    await tx.query('COMMIT');
    return value;
  } catch (error) {
    await tx.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    tx.release();
  }
}
function safeNumber(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0)
    throw new DomainError('INVALID_STATE', 'Invalid channel history position');
  return parsed;
}
export async function metadata(
  tx: PoolClient,
  slug: string,
  channelId: string,
  viewer: string | null,
): Promise<ScopedChannelMetadata> {
  const project = await loadVisibleProjectBySlug(tx, slug, viewer);
  const result = await tx.query<{ id: string; name: string; role: ProjectRole | null }>(
    'SELECT c.id,c.name,pm.role FROM channels c LEFT JOIN project_members pm ON pm.project_id=c.project_id AND pm.user_id=$3 WHERE c.id=$1 AND c.project_id=$2',
    [channelId, project.id, viewer],
  );
  const channel = result.rows[0];
  if (!channel) throw new DomainError('NOT_FOUND', 'Channel not found');
  return {
    project,
    channel: { id: channel.id, name: channel.name },
    viewerMembershipRole: channel.role,
  };
}
export function getScopedChannelMetadata(
  ctx: PgContext,
  slug: string,
  channelId: string,
  viewer: string | null,
): Promise<ScopedChannelMetadata> {
  return snapshot(ctx, viewer, (tx) => metadata(tx, slug, channelId, viewer));
}
interface UnreadRow {
  observed_ceiling: string;
  id: string;
  name: string;
  role: ProjectRole | null;
  read_through: string | null;
  unread_count: string;
  first_id: string | null;
  first_time: string | null;
}
/** One scoped statement for all channel counters, without loading message bodies. */
async function unreadRows(
  tx: PoolClient,
  projectId: string,
  viewer: string | null,
  channelId: string | null = null,
): Promise<UnreadRow[]> {
  const result = await tx.query<UnreadRow>(
    `SELECT c.id,c.name,pm.role,counter.last_position AS observed_ceiling,
    CASE WHEN pm.user_id IS NOT NULL THEN GREATEST(pm.message_join_position,COALESCE(s.read_through,0)) END AS read_through,
    tally.unread_count,first_message.id AS first_id,first_message.created_at AS first_time
    FROM channels c
    JOIN project_message_counters counter ON counter.project_id=c.project_id
    LEFT JOIN project_members pm ON pm.project_id=c.project_id AND pm.user_id=$2
    LEFT JOIN channel_read_states s ON s.project_id=c.project_id AND s.channel_id=c.id AND s.user_id=pm.user_id
    CROSS JOIN LATERAL (
      SELECT count(*) AS unread_count FROM messages m
      WHERE pm.user_id IS NOT NULL AND m.project_id=c.project_id AND m.channel_id=c.id AND m.thread_root_id IS NULL AND m.deleted_at IS NULL
       AND m.arrival_position>GREATEST(pm.message_join_position,COALESCE(s.read_through,0))
       AND m.author_user_id IS DISTINCT FROM $2::text
    ) tally
    LEFT JOIN LATERAL (
      SELECT m.id,m.created_at FROM messages m
      WHERE pm.user_id IS NOT NULL AND m.project_id=c.project_id AND m.channel_id=c.id AND m.thread_root_id IS NULL AND m.deleted_at IS NULL
       AND m.arrival_position>GREATEST(pm.message_join_position,COALESCE(s.read_through,0))
       AND m.author_user_id IS DISTINCT FROM $2::text
      ORDER BY m.created_at,m.id COLLATE "C" LIMIT 1
    ) first_message ON true
    WHERE c.project_id=$1 AND ($3::text IS NULL OR c.id=$3) ORDER BY c.id COLLATE "C"`,
    [projectId, viewer, channelId],
  );
  return result.rows;
}
function state(row: UnreadRow): ChannelReadState | null {
  return row.role === null
    ? null
    : {
        observedArrivalCeiling: safeNumber(row.observed_ceiling),
        readThrough: safeNumber(row.read_through),
        unreadCount: safeNumber(row.unread_count),
        firstUnreadMessageId: row.first_id,
      };
}
interface HistoryRow {
  id: string;
  body: string;
  created_at: string;
  author_type: string;
  author_user_id: string | null;
  arrival_position: string;
}
export function readChannelHistory(
  ctx: PgContext,
  slug: string,
  channelId: string,
  viewer: string | null,
  query: ChannelHistoryQuery = {},
): Promise<ChannelHistoryPage> {
  return snapshot(ctx, viewer, async (tx) => {
    const scoped = await metadata(tx, slug, channelId, viewer),
      parsed = parseChannelHistoryQuery(channelId, query);
    const counter = await tx.query<{ last_position: string }>(
      'SELECT last_position FROM project_message_counters WHERE project_id=$1',
      [scoped.project.id],
    );
    const currentCeiling = safeNumber(counter.rows[0]?.last_position ?? 0),
      ceiling = parsed.anchor?.ceiling ?? currentCeiling;
    if (parsed.anchor) {
      const saved = await tx.query<{ arrival_position: string }>(
        'SELECT arrival_position FROM messages WHERE id=$1 AND project_id=$2 AND channel_id=$3 AND created_at=$4 AND thread_root_id IS NULL',
        [parsed.anchor.id, scoped.project.id, channelId, parsed.anchor.createdAt],
      );
      if (
        !saved.rows[0] ||
        ceiling > currentCeiling ||
        safeNumber(saved.rows[0].arrival_position) > ceiling
      )
        invalidHistoryInput('Invalid history cursor');
    }
    const unread = (await unreadRows(tx, scoped.project.id, viewer, channelId))[0]!;
    let anchor: HistoryAnchor | null = parsed.anchor;
    let direction = parsed.direction;
    if (direction === 'unread') {
      if (unread.first_id && unread.first_time !== null)
        anchor = { id: unread.first_id, createdAt: safeNumber(unread.first_time), ceiling };
      else direction = 'latest';
    }
    const ascending = direction === 'after' || direction === 'unread';
    const predicate =
      direction === 'latest'
        ? ''
        : direction === 'before'
          ? 'AND (created_at,id COLLATE "C")<($4::bigint,$5::text COLLATE "C")'
          : direction === 'after'
            ? 'AND (created_at,id COLLATE "C")>($4::bigint,$5::text COLLATE "C")'
            : 'AND (created_at,id COLLATE "C")>=($4::bigint,$5::text COLLATE "C")';
    const params: unknown[] = [scoped.project.id, channelId, ceiling];
    if (direction !== 'latest') params.push(anchor!.createdAt, anchor!.id);
    params.push(parsed.limit + 1);
    const result = await tx.query<HistoryRow>(
      `SELECT id,body,created_at,author_type,author_user_id,arrival_position FROM messages
      WHERE project_id=$1 AND channel_id=$2 AND thread_root_id IS NULL AND deleted_at IS NULL AND arrival_position<=$3
       ${predicate} ORDER BY created_at ${ascending ? 'ASC' : 'DESC'},id COLLATE "C" ${ascending ? 'ASC' : 'DESC'} LIMIT $${params.length}`,
      params,
    );
    const selected = result.rows.slice(0, parsed.limit);
    if (!ascending) selected.reverse();
    const page = selected.map((row) => ({ ...row, createdAt: safeNumber(row.created_at) }));
    const first = page[0] ?? parsed.anchor,
      last = page.at(-1) ?? parsed.anchor;
    const sides =
      first && last
        ? await tx.query<{ older: boolean; newer: boolean }>(
            `SELECT
      EXISTS(SELECT 1 FROM messages WHERE project_id=$1 AND channel_id=$2 AND thread_root_id IS NULL AND deleted_at IS NULL AND arrival_position<=$3
       AND (created_at,id COLLATE "C")<($4::bigint,$5::text COLLATE "C")) AS older,
      EXISTS(SELECT 1 FROM messages WHERE project_id=$1 AND channel_id=$2 AND thread_root_id IS NULL AND deleted_at IS NULL AND arrival_position<=$3
       AND (created_at,id COLLATE "C")>($6::bigint,$7::text COLLATE "C")) AS newer`,
            [
              scoped.project.id,
              channelId,
              ceiling,
              first.createdAt,
              first.id,
              last.createdAt,
              last.id,
            ],
          )
        : null;
    const names = await loadPublicProfiles(
      tx,
      page.flatMap((row) => (row.author_user_id ? [row.author_user_id] : [])),
    );
    const mentions = await loadMessageMentions(tx,page.map(m=>m.id));
    return {
      ...scoped,
      order: 'oldest_first',
      threadSummaries: await threadSummaries(tx,scoped.project.id,channelId,page.map(row=>row.id),viewer),
      arrivalCeiling: ceiling,
      readState: state(unread),
      reactionStates: await reactionStates(tx, scoped.project.id, channelId, page.map(row => row.id), viewer),
      canReact: await canReact(tx, scoped.project.id, viewer),
      ...historyNavigation(
        channelId,
        ceiling,
        page,
        parsed.anchor,
        sides?.rows[0]?.older ?? false,
        sides?.rows[0]?.newer ?? false,
      ),
      messages: page.map((row) => ({
        id: row.id,
        body: row.body,
        mentions: mentions.get(row.id) ?? [],
        createdAt: row.createdAt,
        authorType: row.author_type,
        authorDisplayName: row.author_user_id
          ? (names.get(row.author_user_id) ?? row.author_type)
          : row.author_type,
        arrivalPosition: safeNumber(row.arrival_position),
      })),
    };
  });
}
export async function advanceChannelRead(
  ctx: PgContext,
  actor: string,
  slug: string,
  channelId: string,
  throughMessageId: string,
): Promise<ChannelReadState> {
  try {
    return await withActor(ctx.pool, actor, async (tx) => {
      const scoped = await metadata(tx, slug, channelId, actor);
      validateHistoryMessageId(throughMessageId);
      await tx.query('SELECT advance_channel_read($1,$2,$3)', [
        scoped.project.id,
        channelId,
        throughMessageId,
      ]);
      const result = state((await unreadRows(tx, scoped.project.id, actor, channelId))[0]!);
      if (!result) throw new DomainError('FORBIDDEN', 'Current membership required');
      return result;
    });
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code === 'P0002') throw new DomainError('NOT_FOUND', 'Message not found');
    if (code === '42501') throw new DomainError('FORBIDDEN', 'Current membership required');
    throw error;
  }
}
export function listChannelUnread(
  ctx: PgContext,
  slug: string,
  viewer: string | null,
): Promise<ChannelUnreadList> {
  return snapshot(ctx, viewer, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, slug, viewer);
    const allowed = await tx.query<{ allowed: boolean }>(
      'SELECT can_read_project_content($1) AS allowed',
      [project.id],
    );
    if (!allowed.rows[0]?.allowed) throw new DomainError('NOT_FOUND', 'Channel not found');
    const rows = await unreadRows(tx, project.id, viewer);
    return {
      project,
      viewerMembershipRole: rows[0]?.role ?? null,
      channels: rows.map((row) => ({
        channel: { id: row.id, name: row.name },
        readState: state(row),
      })),
    };
  });
}
