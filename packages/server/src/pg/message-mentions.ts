import type { PoolClient } from './client.js';
import type { MessageMention } from '../message-mentions.js';

/** Bounded to the actual message projection, one query regardless of occurrence count. */
export async function loadMessageMentions(
  tx: PoolClient,
  ids: readonly string[],
): Promise<Map<string, MessageMention[]>> {
  const out = new Map<string, MessageMention[]>();
  if (!ids.length) return out;
  const result = await tx.query<{
    message_id: string;
    start_utf16: number;
    end_utf16: number;
    user_id: string;
    username: string;
  }>(
    'SELECT message_id,start_utf16,end_utf16,user_id,username FROM message_mentions WHERE message_id=ANY($1::text[]) ORDER BY message_id,start_utf16',
    [ids],
  );
  for (const row of result.rows) {
    const saved = out.get(row.message_id) ?? [];
    saved.push({
      start: row.start_utf16,
      end: row.end_utf16,
      userId: row.user_id,
      username: row.username,
    });
    out.set(row.message_id, saved);
  }
  return out;
}
