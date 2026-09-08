import { loadMessageMentions } from './message-mentions.js';
import { DomainError } from '@multiplayer/domain';
import { conversationCursor, invalidConversationCursor, parseConversationQuery, type ChannelConversationPage, type ChannelConversationQuery } from '../channel-conversation.js';
import { loadPublicProfiles, loadVisibleProjectBySlug } from './authz.js';
import { withActor, type PgContext } from './client.js';

export async function readChannelConversation(
  ctx: PgContext, projectSlug: string, channelId: string, viewerId: string | null,
  query: ChannelConversationQuery = {},
): Promise<ChannelConversationPage> {
  return withActor(ctx.pool, viewerId, async tx => {
    const project = await loadVisibleProjectBySlug(tx, projectSlug, viewerId);
    const scoped = await tx.query<{ id: string; name: string }>('SELECT id, name FROM channels WHERE id=$1 AND project_id=$2', [channelId, project.id]);
    const channel = scoped.rows[0];
    if (!channel) throw new DomainError('NOT_FOUND', 'Channel not found');
    const { limit, anchor, since } = parseConversationQuery(channelId, query);
    if (anchor) {
      const existing = await tx.query('SELECT id FROM messages WHERE project_id=$1 AND channel_id=$2 AND id=$3 AND created_at=$4 AND thread_root_id IS NULL', [project.id, channelId, anchor.id, anchor.createdAt]);
      if (!existing.rowCount) invalidConversationCursor();
    }
    const result = await tx.query<{ id: string; body: string; created_at: string; author_type: string; author_user_id: string | null }>(
      `SELECT id, body, created_at, author_type, author_user_id FROM messages
       WHERE project_id=$1 AND channel_id=$2 AND thread_root_id IS NULL AND deleted_at IS NULL
         AND ($6::bigint IS NULL OR created_at >= $6)
         AND ($3::bigint IS NULL OR created_at > $3 OR (created_at=$3 AND id COLLATE "C" > $4::text COLLATE "C"))
       ORDER BY created_at, id COLLATE "C" LIMIT $5`,
      [project.id, channelId, anchor?.createdAt ?? null, anchor?.id ?? null, limit + 1, since ?? null],
    );
    const page = result.rows.slice(0, limit);
    const names = await loadPublicProfiles(tx, page.flatMap(row => row.author_user_id ? [row.author_user_id] : []));
    const last = page.at(-1);
    const mentions = await loadMessageMentions(tx,page.map(m=>m.id));
    return {
      project: { id: project.id, slug: project.slug, name: project.name }, channel,
      order: 'oldest_first', revisitSince: last ? Number(last.created_at) : anchor?.createdAt ?? since ?? null, hasMore: result.rows.length > limit,
      nextCursor: last ? conversationCursor(channelId, { id: last.id, createdAt: Number(last.created_at) }) : query.after ?? null,
      messages: page.map(row => ({ id: row.id, body: row.body, mentions: mentions.get(row.id) ?? [], createdAt: Number(row.created_at), authorType: row.author_type,
        authorDisplayName: row.author_user_id ? names.get(row.author_user_id) ?? row.author_type : row.author_type })),
    };
  });
}
