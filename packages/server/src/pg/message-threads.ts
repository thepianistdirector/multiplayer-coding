import { loadMessageMentions } from './message-mentions.js';
import { DomainError } from '@multiplayer/domain';
import type { Message } from '../models.js';
import {
  historyNavigation,
  invalidHistoryInput,
  validateHistoryMessageId,
} from '../channel-history.js';
import {
  parseThreadQuery,
  threadScopeKey,
  validateThreadNonce,
  type MessageThreadQuery,
  type MessageThreadPage,
  type MessageThreadSummary,
} from '../message-threads.js';
import { snapshot, metadata } from './channel-history.js';
import { canReact, reactionStates } from './message-reactions.js';
import { withActor, type PgContext, type PoolClient } from './client.js';
import { loadPublicProfiles, loadVisibleProjectBySlug } from './authz.js';
import { mapMessage } from './governance.js';
import { createId, now } from '../ids.js';
export async function threadSummaries(
  tx: PoolClient,
  projectId: string,
  channelId: string,
  roots: string[],
  viewer: string | null,
): Promise<MessageThreadSummary[]> {
  if (roots.length > 100)
    throw new DomainError('INVALID_INPUT', 'Thread summary page exceeds limit');
  if (!roots.length) return [];
  const result = await tx.query<{
    id: string;
    reply_count: string;
    last_reply_at: string | null;
    subscribed: boolean;
  }>(
    `SELECT root.id,count(reply.id) AS reply_count,max(reply.created_at) AS last_reply_at,
  EXISTS(SELECT 1 FROM thread_subscriptions s WHERE s.root_message_id=root.id AND s.user_id=$4) AS subscribed
  FROM messages root LEFT JOIN messages reply ON reply.thread_root_id=root.id AND reply.project_id=root.project_id AND reply.channel_id=root.channel_id AND reply.deleted_at IS NULL
  WHERE root.project_id=$1 AND root.channel_id=$2 AND root.id=ANY($3::text[]) AND root.thread_root_id IS NULL AND root.deleted_at IS NULL GROUP BY root.id`,
    [projectId, channelId, roots, viewer],
  );
  return roots.map((rootMessageId) => {
    const r = result.rows.find((r) => r.id === rootMessageId);
    if (!r) throw new DomainError('NOT_FOUND', 'Thread not found');
    return {
      rootMessageId,
      replyCount: Number(r.reply_count),
      lastReplyAt: r.last_reply_at === null ? null : Number(r.last_reply_at),
      viewerSubscribed: r.subscribed,
    };
  });
}
async function scope(tx: PoolClient, slug: string, rootId: string, viewer: string | null) {
  validateHistoryMessageId(rootId);
  const project = await loadVisibleProjectBySlug(tx, slug, viewer);
  const result = await tx.query(
    'SELECT * FROM messages WHERE project_id=$1 AND id=$2 AND thread_root_id IS NULL AND deleted_at IS NULL',
    [project.id, rootId],
  );
  if (!result.rows[0]) throw new DomainError('NOT_FOUND', 'Thread not found');
  const root = mapMessage(result.rows[0]);
  return {
    root,
    rootArrival: Number(result.rows[0].arrival_position),
    scoped: await metadata(tx, slug, root.channelId, viewer),
  };
}
export function readMessageThread(
  ctx: PgContext,
  slug: string,
  rootId: string,
  viewer: string | null,
  query: MessageThreadQuery = {},
): Promise<MessageThreadPage> {
  return snapshot(ctx, viewer, async (tx) => {
    const { root, rootArrival, scoped } = await scope(tx, slug, rootId, viewer);
    const key = threadScopeKey(root.projectId, root.channelId, root.id),
      parsed = parseThreadQuery(key, query);
    const current = Number(
      (
        await tx.query('SELECT last_position FROM project_message_counters WHERE project_id=$1', [
          root.projectId,
        ])
      ).rows[0]?.last_position ?? 0,
    );
    const ceiling = parsed.anchor?.ceiling ?? current;
    let anchor = parsed.anchor;
    if (query.focus) {
      const focused = await tx.query(
        'SELECT id,created_at FROM messages WHERE project_id=$1 AND channel_id=$2 AND thread_root_id=$3 AND id=$4 AND deleted_at IS NULL',
        [root.projectId, root.channelId, root.id, query.focus],
      );
      if (!focused.rows[0]) throw new DomainError('NOT_FOUND', 'Reply not found');
      anchor = { id: focused.rows[0].id, createdAt: Number(focused.rows[0].created_at), ceiling };
    }
    if (parsed.anchor) {
      const saved = await tx.query(
        'SELECT arrival_position FROM messages WHERE project_id=$1 AND channel_id=$2 AND thread_root_id=$3 AND id=$4 AND created_at=$5',
        [root.projectId, root.channelId, root.id, parsed.anchor.id, parsed.anchor.createdAt],
      );
      if (!saved.rows[0] || ceiling > current || Number(saved.rows[0].arrival_position) > ceiling)
        invalidHistoryInput('Invalid thread cursor');
    }
    const ascending = parsed.direction === 'after' || Boolean(query.focus);
    const op = query.focus ? '>=' : parsed.direction === 'before' ? '<' : '>';
    const params: unknown[] = [root.projectId, root.channelId, root.id, ceiling];
    let predicate = '';
    if (anchor) {
      params.push(anchor.createdAt, anchor.id);
      predicate = `AND (created_at,id COLLATE "C")${op}($5::bigint,$6::text COLLATE "C")`;
    }
    params.push(parsed.limit);
    const result = await tx.query(
      `SELECT * FROM messages WHERE project_id=$1 AND channel_id=$2 AND thread_root_id=$3 AND deleted_at IS NULL AND arrival_position<=$4 ${predicate} ORDER BY created_at ${ascending ? 'ASC' : 'DESC'},id COLLATE "C" ${ascending ? 'ASC' : 'DESC'} LIMIT $${params.length}`,
      params,
    );
    if (!ascending) result.rows.reverse();
    const page = result.rows.map((r) => ({
      ...mapMessage(r),
      arrivalPosition: Number(r.arrival_position),
    }));
    const first = page[0] ?? anchor,
      last = page.at(-1) ?? anchor;
    const sides =
      first && last
        ? (
            await tx.query<{ older: boolean; newer: boolean }>(
              `SELECT EXISTS(SELECT 1 FROM messages WHERE project_id=$1 AND channel_id=$2 AND thread_root_id=$3 AND deleted_at IS NULL AND arrival_position<=$4 AND (created_at,id COLLATE "C")<($5::bigint,$6::text COLLATE "C")) AS older,
    EXISTS(SELECT 1 FROM messages WHERE project_id=$1 AND channel_id=$2 AND thread_root_id=$3 AND deleted_at IS NULL AND arrival_position<=$4 AND (created_at,id COLLATE "C")>($7::bigint,$8::text COLLATE "C")) AS newer`,
              [
                root.projectId,
                root.channelId,
                root.id,
                ceiling,
                first.createdAt,
                first.id,
                last.createdAt,
                last.id,
              ],
            )
          ).rows[0]
        : undefined;
    const names = await loadPublicProfiles(
      tx,
      [root, ...page].flatMap((r) => (r.authorUserId ? [r.authorUserId] : [])),
    );
    const mentions = await loadMessageMentions(tx,[root.id,...page.map(m=>m.id)]);
    const map = (m: Message, arrivalPosition: number) => ({
      id: m.id,
      body: m.body,
      mentions: mentions.get(m.id) ?? [],
      createdAt: m.createdAt,
      authorType: m.authorType,
      authorDisplayName: m.authorUserId
        ? (names.get(m.authorUserId) ?? m.authorType)
        : m.authorType,
      arrivalPosition,
    });
    const claimed = await tx.query(
      'SELECT username_claimed_at FROM lookup_user_for_actor($1,false)',
      [viewer],
    );
    const viewerCanReact = await canReact(tx, root.projectId, viewer);
    return {
      ...scoped,
      root: map(root, rootArrival),
      replies: page.map((m) => map(m, m.arrivalPosition)),
      summary: (await threadSummaries(tx, root.projectId, root.channelId, [root.id], viewer))[0]!,
      canReply: viewerCanReact && claimed.rows[0]?.username_claimed_at != null,
      canReact: viewerCanReact,
      canSubscribe: scoped.viewerMembershipRole !== null,
      reactionStates: [
        ...(await reactionStates(tx, root.projectId, root.channelId, [root.id], viewer)),
        ...(await reactionStates(
          tx,
          root.projectId,
          root.channelId,
          page.map((m) => m.id),
          viewer,
        )),
      ],
      arrivalCeiling: ceiling,
      ...historyNavigation(
        key,
        ceiling,
        page,
        anchor,
        sides?.older ?? false,
        sides?.newer ?? false,
      ),
    };
  });
}
function mapped(error: unknown): never {
  const e = error as { code?: string; detail?: string };
  if (e.code === 'P0002') throw new DomainError('NOT_FOUND', 'Thread not found');
  if (e.code === '42501')
    throw new DomainError('FORBIDDEN', 'Current membership and permitted capability required');
  if (e.code === '22023') throw new DomainError('INVALID_INPUT', 'Invalid thread input');
  if (e.code === '23505' && e.detail === 'THREAD_NONCE_SCOPE')
    throw new DomainError('CONFLICT', 'Message nonce already used', { kind: 'THREAD_NONCE_SCOPE' });
  throw error;
}
export async function postThreadReply(
  ctx: PgContext,
  actor: string,
  slug: string,
  rootId: string,
  body: string,
  nonce: string,
): Promise<Message> {
  validateThreadNonce(nonce);
  validateHistoryMessageId(rootId);
  try {
    const id = createId('msg');
    // Invalid new bodies become NULL so the guarded writer can still return a
    // confirmed same-context nonce before applying new-message validation.
    const candidateBody =
      typeof body === 'string' && body.trim() && body.length <= 10000 && !body.includes('\0')
        ? body
        : null;
    const message = await withActor(ctx.pool, actor, async (tx) => {
      const project = await loadVisibleProjectBySlug(tx, slug, actor);
      const result = await tx.query('SELECT * FROM post_thread_reply($1,$2,$3,$4,$5,$6)', [
        project.id,
        rootId,
        id,
        candidateBody,
        nonce,
        now(),
      ]);
      const saved=mapMessage(result.rows[0]);
      return {...saved,mentions:(await loadMessageMentions(tx,[saved.id])).get(saved.id)??[]};
    });
    if (message.id === id)
      void ctx.adapters.realtime.publish(
        `project:${message.projectId}`,
        'message.reply.created',
        message,
      );
    return message;
  } catch (error) {
    mapped(error);
  }
}
export async function setThreadSubscription(
  ctx: PgContext,
  actor: string,
  slug: string,
  rootId: string,
  active: boolean,
): Promise<MessageThreadSummary> {
  if (typeof active !== 'boolean') throw new DomainError('INVALID_INPUT', 'Invalid subscription');
  try {
    return await withActor(ctx.pool, actor, async (tx) => {
      const { root } = await scope(tx, slug, rootId, actor);
      await tx.query('SELECT set_thread_subscription($1,$2,$3)', [root.projectId, root.id, active]);
      return (await threadSummaries(tx, root.projectId, root.channelId, [root.id], actor))[0]!;
    });
  } catch (error) {
    mapped(error);
  }
}
