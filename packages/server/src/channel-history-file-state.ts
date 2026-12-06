import { DomainError } from '@multiplayer/domain';
import type { AppDatabase, Message, ProjectMember } from './models.js';
import { compareHistoryRows } from './channel-history.js';

export interface ProjectMessageCounter {
  projectId: string;
  lastPosition: number;
}
export interface MessageArrivalPosition {
  projectId: string;
  messageId: string;
  position: number;
}
export interface ProjectMemberReadBaseline {
  projectId: string;
  userId: string;
  joinPosition: number;
}
export interface SavedChannelReadState {
  projectId: string;
  userId: string;
  channelId: string;
  readThrough: number;
  updatedAt: number;
}

function counter(db: AppDatabase, projectId: string): ProjectMessageCounter {
  let found = db.projectMessageCounters.find((row) => row.projectId === projectId);
  if (!found) {
    found = { projectId, lastPosition: 0 };
    db.projectMessageCounters.push(found);
  }
  return found;
}
function increment(row: ProjectMessageCounter): number {
  if (
    !Number.isSafeInteger(row.lastPosition) ||
    row.lastPosition < 0 ||
    row.lastPosition >= Number.MAX_SAFE_INTEGER
  )
    throw new DomainError('INVALID_STATE', 'Channel history capacity reached');
  return ++row.lastPosition;
}
/** Synchronous commit section: no awaited work may separate position and row insertion. */
export function appendChannelMessage(db: AppDatabase, message: Message): void {
  const position = increment(counter(db, message.projectId));
  db.messageArrivalPositions.push({
    projectId: message.projectId,
    messageId: message.id,
    position,
  });
  db.messages.push(message);
}
/** Used by all file membership creation paths; a repeated join never resets state. */
export function insertChannelHistoryMember(db: AppDatabase, member: ProjectMember): ProjectMember {
  const existing = db.projectMembers.find(
    (row) => row.projectId === member.projectId && row.userId === member.userId,
  );
  if (existing) return existing;
  db.projectMemberReadBaselines.push({
    projectId: member.projectId,
    userId: member.userId,
    joinPosition: counter(db, member.projectId).lastPosition,
  });
  db.projectMembers.push(member);
  return member;
}
export function removeChannelHistoryMember(db: AppDatabase, index: number): void {
  const member = db.projectMembers[index];
  if (!member) return;
  db.projectMembers.splice(index, 1);
  db.threadSubscriptions = db.threadSubscriptions.filter(row=>row.projectId!==member.projectId || row.userId!==member.userId);
  db.projectMemberReadBaselines = db.projectMemberReadBaselines.filter(
    (row) => row.projectId !== member.projectId || row.userId !== member.userId,
  );
  db.channelReadStates = db.channelReadStates.filter(
    (row) => row.projectId !== member.projectId || row.userId !== member.userId,
  );
}
/** Legacy rollout occurs once at hydration, never as a side effect of a history read.
 * Existing positions/counters survive deletion. Missing legacy positions have a
 * deterministic display order; that ordering does not claim historical commit order. */
export function hydrateChannelHistory(db: AppDatabase): AppDatabase {
  db.messages = db.messages.map(row=>({...row,threadRootId:row.threadRootId??null}));
  db.messageMentions = (db.messageMentions ?? []).map(m => ({ ...m, occurrences: m.occurrences.map(o => ({ ...o })) }));
  db.threadSubscriptions = (db.threadSubscriptions??[]).filter(s=>db.projectMembers.some(m=>m.projectId===s.projectId&&m.userId===s.userId)).map(row=>({...row}));
  db.messageReactions = (db.messageReactions ?? []).map(row => ({...row}));
  db.messageReactionVersions = (db.messageReactionVersions ?? []).map(row => ({...row}));
  db.projectMessageCounters = (db.projectMessageCounters ?? []).map((row) => ({ ...row }));
  db.messageArrivalPositions = (db.messageArrivalPositions ?? []).map((row) => ({ ...row }));
  db.projectMemberReadBaselines = (db.projectMemberReadBaselines ?? []).map((row) => ({ ...row }));
  db.channelReadStates = (db.channelReadStates ?? []).map((row) => ({ ...row }));
  for (const project of db.projects) {
    const current = counter(db, project.id);
    for (const arrival of db.messageArrivalPositions)
      if (arrival.projectId === project.id)
        current.lastPosition = Math.max(current.lastPosition, arrival.position);
    const known = new Set(
      db.messageArrivalPositions
        .filter((row) => row.projectId === project.id)
        .map((row) => row.messageId),
    );
    for (const message of db.messages
      .filter((row) => row.projectId === project.id)
      .sort(compareHistoryRows)) {
      if (!known.has(message.id))
        db.messageArrivalPositions.push({
          projectId: project.id,
          messageId: message.id,
          position: increment(current),
        });
    }
    for (const member of db.projectMembers.filter((row) => row.projectId === project.id)) {
      if (
        !db.projectMemberReadBaselines.some(
          (row) => row.projectId === project.id && row.userId === member.userId,
        )
      )
        db.projectMemberReadBaselines.push({
          projectId: project.id,
          userId: member.userId,
          joinPosition: current.lastPosition,
        });
    }
  }
  const membership = new Set(
    db.projectMembers.map((row) => JSON.stringify([row.projectId, row.userId])),
  );
  db.projectMemberReadBaselines = db.projectMemberReadBaselines.filter((row) =>
    membership.has(JSON.stringify([row.projectId, row.userId])),
  );
  db.channelReadStates = db.channelReadStates.filter(
    (row) =>
      membership.has(JSON.stringify([row.projectId, row.userId])) &&
      db.channels.some(
        (channel) => channel.id === row.channelId && channel.projectId === row.projectId,
      ),
  );
  return db;
}
