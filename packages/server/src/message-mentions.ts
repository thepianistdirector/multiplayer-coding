import type { AppDatabase, Message, Notification } from './models.js';
import { createId } from './ids.js';
import { isLiveThreadMessage } from './message-threads.js';

/** Inclusive start/exclusive end in JavaScript UTF-16 code units of the saved body. */
export interface MessageMention {
  start: number;
  end: number;
  userId: string;
  username: string;
}
export interface SavedMessageMentions {
  messageId: string;
  projectId: string;
  channelId: string;
  body: string;
  occurrences: MessageMention[];
}
export interface MentionCandidate {
  start: number;
  end: number;
  username: string;
}

/** Literal text scanner, not a Markdown renderer. Code runs/fences and escaped @ are inert. */
export function mentionCandidates(body: string): MentionCandidate[] {
  const out: MentionCandidate[] = [];
  let i = 0;
  while (i < body.length) {
    // Fences are recognized at line start, after at most three spaces.
    if (i === 0 || body[i - 1] === '\n') {
      const open = /^( {0,3})(`{3,}|~{3,})[^\n]*(?:\n|$)/.exec(body.slice(i));
      if (open) {
        const run = open[2]!;
        i += open[0].length;
        while (i < body.length) {
          const end = body.indexOf('\n', i);
          const line = body.slice(i, end < 0 ? body.length : end).replace(/\r$/, '');
          i = end < 0 ? body.length : end + 1;
          const close = /^( {0,3})(`+|~+)[ \t]*$/.exec(line);
          if (close && close[2]![0] === run[0] && close[2]!.length >= run.length) break;
        }
        continue;
      }
    }
    if (body[i] === '\\') {
      i += Math.min(2, body.length - i);
      continue;
    }
    if (body[i] === '`') {
      const start = i;
      while (body[i] === '`') i++;
      const width = i - start;
      let p = i,
        closed = false;
      while (p < body.length) {
        if (body[p] !== '`') {
          p++;
          continue;
        }
        const at = p;
        while (body[p] === '`') p++;
        if (p - at === width) {
          i = p;
          closed = true;
          break;
        }
      }
      // An unclosed code run is literal; continue scanning its following text.
      if (closed) continue;
    }
    if (
      body[i] === '@' &&
      (i === 0 ||
        !/[\p{L}\p{N}_@/.:+-]/u.test(Array.from(body.slice(Math.max(0, i - 2), i)).at(-1)!))
    ) {
      const token = /^@([a-z][a-z0-9_]{2,23})(?![a-z0-9_])/i.exec(body.slice(i));
      if (
        token &&
        !/[\p{L}\p{N}_]/u.test(
          Array.from(body.slice(i + token[0].length, i + token[0].length + 2))[0] ?? '',
        )
      ) {
        out.push({ start: i, end: i + token[0].length, username: token[1]!.toLowerCase() });
        i += token[0].length;
        continue;
      }
    }
    i++;
  }
  return out;
}
export function resolveMessageMentions(db: AppDatabase, message: Message): SavedMessageMentions {
  const users = new Map(
    db.users.filter((u) => u.usernameClaimedAt != null).map((u) => [u.username.toLowerCase(), u]),
  );
  return {
    messageId: message.id,
    projectId: message.projectId,
    channelId: message.channelId,
    body: message.body,
    occurrences: mentionCandidates(message.body).flatMap((c) => {
      const user = users.get(c.username);
      return user ? [{ start: c.start, end: c.end, userId: user.id, username: user.username }] : [];
    }),
  };
}
export function mentionsForMessage(db: AppDatabase, message: Message): MessageMention[] {
  if (!isLiveThreadMessage(db, message)) return [];
  const saved = db.messageMentions.find(
    (m) =>
      m.messageId === message.id &&
      m.projectId === message.projectId &&
      m.channelId === message.channelId &&
      m.body === message.body,
  );
  return saved?.occurrences.map((m) => ({ ...m })) ?? [];
}
export function messageWithMentions(db: AppDatabase, message: Message): Message {
  return { ...message, mentions: mentionsForMessage(db, message) };
}
export function mentionNotifications(
  db: AppDatabase,
  message: Message,
  saved: SavedMessageMentions,
): Notification[] {
  const slug = db.projects.find((p) => p.id === message.projectId)!.slug;
  const root = message.threadRootId ?? message.id;
  const base = `/p/${encodeURIComponent(slug)}/threads/${encodeURIComponent(root)}`;
  const targetUrl = message.threadRootId
    ? `${base}?reply=${encodeURIComponent(message.id)}#message-${encodeURIComponent(message.id)}`
    : base;
  return [...new Set(saved.occurrences.map((m) => m.userId))]
    .filter(
      (id) =>
        id !== message.authorUserId &&
        db.projectMembers.some((m) => m.projectId === message.projectId && m.userId === id),
    )
    .map((userId) => ({
      id: createId('ntf'),
      userId,
      title: 'You were mentioned',
      body: 'Someone mentioned you in a conversation.',
      read: false,
      category: 'MENTION',
      mentionMessageId: message.id,
      targetUrl,
      readAt: null,
      archivedAt: null,
      createdAt: message.createdAt,
    }));
}
export function canReadMentionNotification(
  db: AppDatabase,
  notification: Notification,
  actor: string,
): boolean {
  if (!notification.mentionMessageId) return true;
  const message = db.messages.find((m) => m.id === notification.mentionMessageId);
  return Boolean(
    message &&
    isLiveThreadMessage(db, message) &&
    db.projectMembers.some((m) => m.projectId === message.projectId && m.userId === actor) &&
    mentionsForMessage(db, message).some((m) => m.userId === actor),
  );
}
