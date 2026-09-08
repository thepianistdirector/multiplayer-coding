import { DomainError } from '@multiplayer/domain';
import {
  MESSAGE_REACTION_PRESETS,
  validateReactionInput,
  type MessageReactionKey,
  type MessageReactionState,
} from '../message-reactions.js';
import { withActor, type PgContext, type PoolClient } from './client.js';
import { loadVisibleProjectBySlug } from './authz.js';
function safeNumber(value: unknown): number {
  const result = Number(value);
  if (!Number.isSafeInteger(result) || result < 0)
    throw new DomainError('INVALID_STATE', 'Invalid message reaction state');
  return result;
}
export async function canReact(
  tx: PoolClient,
  projectId: string,
  viewer: string | null,
): Promise<boolean> {
  const result = await tx.query<{ allowed: boolean }>(
    `SELECT EXISTS(SELECT 1 FROM project_members WHERE project_id=$1 AND user_id=$2)
    AND (EXISTS(SELECT 1 FROM project_members WHERE project_id=$1 AND user_id=$2 AND role IN ('OWNER','ADMIN','MAINTAINER','REVIEWER','BUILDER','MEMBER'))
    OR EXISTS(SELECT 1 FROM org_members m JOIN projects p ON p.organization_id=m.organization_id WHERE p.id=$1 AND m.user_id=$2 AND m.role IN ('ORG_OWNER','ORG_ADMIN','ORG_MEMBER'))) AS allowed`,
    [projectId, viewer],
  );
  return result.rows[0]?.allowed ?? false;
}
/** One aggregate query for the bounded selected history page, in its existing snapshot. */
export async function reactionStates(
  tx: PoolClient,
  projectId: string,
  channelId: string,
  messageIds: string[],
  viewer: string | null,
): Promise<MessageReactionState[]> {
  if (messageIds.length > 100)
    throw new DomainError('INVALID_INPUT', 'Reaction page exceeds limit');
  if (!messageIds.length) return [];
  const result = await tx.query<{
    id: string;
    version: string;
    reaction_key: MessageReactionKey | null;
    count: string;
    mine: boolean | null;
  }>(
    `SELECT m.id,COALESCE(v.version,0) AS version,r.reaction_key,count(r.user_id) AS count,bool_or(r.user_id=$4) AS mine
    FROM messages m LEFT JOIN message_reaction_versions v ON v.message_id=m.id AND v.project_id=m.project_id AND v.channel_id=m.channel_id
    LEFT JOIN message_reactions r ON r.message_id=m.id AND r.project_id=m.project_id AND r.channel_id=m.channel_id
    WHERE m.project_id=$1 AND m.channel_id=$2 AND m.id=ANY($3::text[]) AND m.deleted_at IS NULL
    GROUP BY m.id,v.version,r.reaction_key`,
    [projectId, channelId, messageIds, viewer],
  );
  return messageIds.map((messageId) => {
    const rows = result.rows.filter((r) => r.id === messageId);
    if (!rows.length) throw new DomainError('NOT_FOUND', 'Message not found');
    return {
      messageId,
      version: safeNumber(rows[0]!.version),
      reactions: MESSAGE_REACTION_PRESETS.map(({ key }) => {
        const row = rows.find((r) => r.reaction_key === key);
        return { key, count: safeNumber(row?.count ?? 0), viewerReacted: row?.mine ?? false };
      }),
    };
  });
}
export async function setMessageReaction(
  ctx: PgContext,
  actor: string,
  slug: string,
  channelId: string,
  messageId: string,
  key: MessageReactionKey,
  active: boolean,
): Promise<MessageReactionState> {
  validateReactionInput(messageId, key, active);
  try {
    return await withActor(ctx.pool, actor, async (tx) => {
      const project = await loadVisibleProjectBySlug(tx, slug, actor);
      await tx.query('SELECT set_message_reaction($1,$2,$3,$4,$5)', [
        project.id,
        channelId,
        messageId,
        key,
        active,
      ]);
      return (await reactionStates(tx, project.id, channelId, [messageId], actor))[0]!;
    });
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code === 'P0002') throw new DomainError('NOT_FOUND', 'Message not found');
    if (code === '42501')
      throw new DomainError('FORBIDDEN', 'Current membership with channel.write required');
    if (code === '22023') throw new DomainError('INVALID_INPUT', 'Invalid message reaction');
    if (code === '23514' || code === '22003')
      throw new DomainError('INVALID_STATE', 'Message reaction capacity reached');
    throw error;
  }
}
