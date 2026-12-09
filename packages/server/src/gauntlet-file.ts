/** File-fixture storage for the Gauntlet. Postgres lives in pg/gauntlet.ts. */
import type { GauntletSettings } from '@multiplayer/domain';
import { DomainError } from '@multiplayer/domain';
import type { MultiplayerApp } from './app.js';
import {
  isQuestOpen,
  isUnfinishedPull,
  questGauntletView,
  requireGauntletSettings,
  rerunGauntletPull,
  type GauntletPullRecord,
  type GauntletStore,
  type ClaimedQuest,
  type ReviewQueueItem,
  waitsForReview,
  type PublicQuestRecord,
  type QuestGauntletView,
} from './gauntlet.js';
import { now } from './ids.js';
import { publicationEntry } from './task-publications.js';
import { requireNotSuperseded } from './task-supersession.js';
import { QUEST_DONE_FROM } from './models.js';
import { loadConfig } from '@multiplayer/config';

/**
 * The file fixture runs in one process, so leases live in memory beside the database and are not
 * persisted: a restart frees them, as an expired lease would.
 */
const leases = new WeakMap<object, Map<string, { holder: string; until: number }>>();

function leaseMap(db: object): Map<string, { holder: string; until: number }> {
  let map = leases.get(db);
  if (!map) leases.set(db, (map = new Map()));
  return map;
}

const pullKey = (providerRepositoryId: string, pullNumber: number) => `github:${providerRepositoryId}#${pullNumber}`;

export function fileGauntletStore(app: MultiplayerApp): GauntletStore {
  const db = app.db;
  const held = leaseMap(db);
  const row = (providerRepositoryId: string, pullNumber: number) =>
    db.gauntletPulls.find((item) => item.provider === 'github' && item.providerRepositoryId === providerRepositoryId && item.pullNumber === pullNumber);
  const read = (providerRepositoryId: string, pullNumber: number) => {
    const found = row(providerRepositoryId, pullNumber);
    return found ? { ...structuredClone(found), rerunSeq: found.rerunSeq ?? null } : null;
  };
  return {
    async connections(providerRepositoryId) {
      return db.repositories.filter((item) => item.provider === 'github' && item.providerRepositoryId === providerRepositoryId).map((item) => ({ ...item }));
    },
    async quest(taskId) {
      const task = db.tasks.find((item) => item.id === taskId);
      if (!task) return null;
      const project = db.projects.find((item) => item.id === task.projectId);
      if (!project) return null;
      const state = publicationEntry(db, task).state;
      const claim = task.claim ?? null;
      const identity = claim ? db.sourceControlIdentities.find((item) => item.userId === claim.userId && item.provider === 'github') : undefined;
      const holder = claim ? db.users.find((item) => item.id === claim.userId) : undefined;
      return {
        taskId: task.id,
        projectId: project.id,
        projectSlug: project.slug,
        repositoryId: task.fields.repositoryId,
        allowedPaths: [...task.fields.allowedPaths],
        prohibitedPaths: [...task.fields.prohibitedPaths],
        published: state === 'PUBLISHED' || state === 'LEGACY_UNREVIEWED',
        publishedReviewed: state === 'PUBLISHED',
        projectPublic: project.visibility === 'PUBLIC',
        open: isQuestOpen(task),
        settings: db.questGauntletSettings.find((item) => item.taskId === task.id)?.settings ?? null,
        claim: claim ? { userId: claim.userId, holderName: holder?.displayName ?? 'Another contributor', holderProviderUserId: identity?.providerUserId ?? null } : null,
      };
    },
    async findPull(providerRepositoryId, pullNumber) {
      return read(providerRepositoryId, pullNumber);
    },
    async findPullsByHead(providerRepositoryId, headSha) {
      return db.gauntletPulls.filter((item) => item.providerRepositoryId === providerRepositoryId && item.headSha === headSha).map((item) => structuredClone(item));
    },
    async linkedUser(providerUserId) {
      return db.sourceControlIdentities.find((item) => item.provider === 'github' && item.providerUserId === providerUserId)?.userId ?? null;
    },
    async savePull(record, { holder, clearRerunUpTo = null, questRecord = null } = {}) {
      if (holder !== undefined && held.get(pullKey(record.providerRepositoryId, record.pullNumber))?.holder !== holder) return false;
      // Append-only, one per pull request: a later pass never replaces the first record.
      if (
        questRecord &&
        !db.questRecords.some((item) => item.provider === questRecord.provider && item.providerRepositoryId === questRecord.providerRepositoryId && item.pullNumber === questRecord.pullNumber)
      ) {
        db.questRecords.push(structuredClone(questRecord));
        // The Record closes its quest (TD-306); a superseded or closed quest is never changed.
        const task = db.tasks.find((item) => item.id === questRecord.taskId && item.projectId === questRecord.projectId);
        if (task && !task.supersession && QUEST_DONE_FROM.has(task.status)) task.status = 'DONE';
      }
      const index = db.gauntletPulls.findIndex((item) => item.provider === record.provider && item.providerRepositoryId === record.providerRepositoryId && item.pullNumber === record.pullNumber);
      const copy = structuredClone(record);
      if (index === -1) {
        db.gauntletPulls.push({ ...copy, rerunSeq: null });
        return true;
      }
      const current = db.gauntletPulls[index]!;
      db.gauntletPulls[index] = {
        ...copy,
        id: current.id,
        createdAt: current.createdAt,
        // A request recorded while this result was computed must survive it.
        requestedAt: Math.max(current.requestedAt, copy.requestedAt),
        requestSeq: current.requestSeq,
        evaluatedSeq: Math.max(current.evaluatedSeq, copy.evaluatedSeq),
        rerunSeq:
          clearRerunUpTo !== null && current.rerunSeq !== null && current.rerunSeq !== undefined && current.rerunSeq <= clearRerunUpTo
            ? null
            : (current.rerunSeq ?? null),
      };
      return true;
    },
    async requestPull(stub, at, rerun) {
      const current = row(stub.providerRepositoryId, stub.pullNumber);
      if (!current) {
        db.gauntletPulls.push({ ...structuredClone(stub), requestedAt: at, requestSeq: 1, evaluatedSeq: 0, rerunAttemptSeq: null, rerunAttemptBase: null, updatedAt: Math.max(stub.updatedAt, at), rerunSeq: rerun ? 1 : null });
        return;
      }
      current.requestedAt = Math.max(current.requestedAt, at);
      current.requestSeq += 1;
      current.updatedAt = Math.max(current.updatedAt, at);
      if (rerun) current.rerunSeq = current.requestSeq;
    },
    async requestRerun(providerRepositoryId, pullNumber, at, notAfter) {
      // No await between the check and the write: one process, so this is atomic.
      const current = row(providerRepositoryId, pullNumber);
      if (!current || current.pullState !== 'open' || current.requestedAt > notAfter) return false;
      current.requestedAt = Math.max(current.requestedAt, at);
      current.requestSeq += 1;
      current.updatedAt = Math.max(current.updatedAt, at);
      current.rerunSeq = current.requestSeq;
      return true;
    },
    async acquirePull(providerRepositoryId, pullNumber, holder, at, leaseMs) {
      if (!row(providerRepositoryId, pullNumber)) return null;
      const key = pullKey(providerRepositoryId, pullNumber);
      const lease = held.get(key);
      if (lease && lease.until > at) return null;
      held.set(key, { holder, until: at + leaseMs });
      return read(providerRepositoryId, pullNumber);
    },
    async releasePull(providerRepositoryId, pullNumber, holder) {
      const key = pullKey(providerRepositoryId, pullNumber);
      if (held.get(key)?.holder === holder) held.delete(key);
      return read(providerRepositoryId, pullNumber);
    },
    async renewPull(providerRepositoryId, pullNumber, holder, at, leaseMs) {
      const key = pullKey(providerRepositoryId, pullNumber);
      if (held.get(key)?.holder !== holder) return false;
      held.set(key, { holder, until: at + leaseMs });
      return true;
    },
    async unfinishedPulls(limit, at) {
      return db.gauntletPulls
        .filter((item) => isUnfinishedPull(item) && !((held.get(pullKey(item.providerRepositoryId, item.pullNumber))?.until ?? 0) > at))
        .sort((a, b) => a.updatedAt - b.updatedAt)
        .slice(0, limit)
        .map((item) => ({ ...structuredClone(item), rerunSeq: item.rerunSeq ?? null }));
    },
  };
}

function pullsForTask(app: MultiplayerApp, taskId: string): GauntletPullRecord[] {
  return app.db.gauntletPulls.filter((item) => item.taskId === taskId);
}

export async function getQuestGauntlet(app: MultiplayerApp, projectSlug: string, taskId: string, viewerId: string | null): Promise<QuestGauntletView> {
  const { project, task } = await app.getScopedTask(projectSlug, taskId, viewerId);
  const canManage = viewerId !== null && (await app.capabilitiesFor(viewerId, project)).has('task.create');
  const settings = app.db.questGauntletSettings.find((item) => item.taskId === task.id)?.settings ?? null;
  return questGauntletView(task.id, settings, canManage, pullsForTask(app, task.id));
}

export async function setQuestGauntletSettings(
  app: MultiplayerApp,
  actorId: string,
  projectSlug: string,
  taskId: string,
  input: GauntletSettings | null,
): Promise<QuestGauntletView> {
  const settings = requireGauntletSettings(input);
  const { project, task } = await app.getScopedTask(projectSlug, taskId, actorId);
  if (!(await app.capabilitiesFor(actorId, project)).has('task.create')) {
    throw new DomainError('FORBIDDEN', 'Only maintainers can change the Gauntlet rules for a quest');
  }
  requireNotSuperseded(task);
  const index = app.db.questGauntletSettings.findIndex((item) => item.taskId === task.id);
  if (settings === null) {
    if (index !== -1) app.db.questGauntletSettings.splice(index, 1);
  } else {
    const record = { taskId: task.id, projectId: project.id, settings, updatedBy: actorId, updatedAt: now() };
    if (index === -1) app.db.questGauntletSettings.push(record);
    else app.db.questGauntletSettings[index] = record;
  }
  return questGauntletView(task.id, settings, true, pullsForTask(app, task.id));
}

/** Maintainers (task.create) re-check one of the quest's pull requests without a new push. */
export async function rerunQuestGauntlet(
  app: MultiplayerApp,
  actorId: string,
  projectSlug: string,
  taskId: string,
  pullNumber: number,
): Promise<QuestGauntletView> {
  const { project, task } = await app.getScopedTask(projectSlug, taskId, actorId);
  if (!(await app.capabilitiesFor(actorId, project)).has('task.create')) {
    throw new DomainError('FORBIDDEN', 'Only maintainers can re-run the Gauntlet for a quest');
  }
  const matches = pullsForTask(app, task.id).filter((record) => record.pullNumber === pullNumber);
  if (matches.length !== 1) throw new DomainError('NOT_FOUND', 'Pull request not found for this quest');
  const gate = app.adapters.pullRequestGate;
  if (!gate) throw new DomainError('INVALID_STATE', 'GitHub checks are not connected here.', { reason: 'gate-unavailable' });
  await rerunGauntletPull(fileGauntletStore(app), gate, matches[0]!.providerRepositoryId, pullNumber, loadConfig().appUrl);
  return getQuestGauntlet(app, projectSlug, taskId, actorId);
}

/** Rows of PUBLIC projects whose quest is PUBLISHED through review and not superseded, newest first. */
export async function reviewQueue(app: MultiplayerApp, actorId: string, projectSlug: string): Promise<ReviewQueueItem[]> {
  const project = app.db.projects.find((item) => item.slug === projectSlug);
  if (!project) throw new DomainError('NOT_FOUND', 'Project not found');
  if (!(await app.capabilitiesFor(actorId, project)).has('task.create')) {
    throw new DomainError('FORBIDDEN', 'Only maintainers see the review queue');
  }
  const rows: ReviewQueueItem[] = [];
  for (const pull of app.db.gauntletPulls) {
    if (pull.projectId !== project.id || !waitsForReview(pull)) continue;
    const task = app.db.tasks.find((item) => item.id === pull.taskId && item.projectId === project.id);
    if (!task) continue;
    rows.push({
      taskId: task.id, questTitle: task.title, pullNumber: pull.pullNumber, title: pull.title, htmlUrl: pull.htmlUrl,
      authorLogin: pull.authorLogin, changedLines: pull.changedLines, budget: pull.budget, passedAt: pull.evaluatedAt!,
    });
  }
  return rows.sort((a, b) => a.passedAt - b.passedAt || a.pullNumber - b.pullNumber).slice(0, 100);
}

const CLOSED_QUEST_STATUSES = ['DONE', 'CANCELLED'];

export async function claimedQuests(app: MultiplayerApp, userId: string): Promise<ClaimedQuest[]> {
  const rows: ClaimedQuest[] = [];
  for (const task of app.db.tasks) {
    if (task.claim?.userId !== userId || task.supersession) continue;
    const project = app.db.projects.find((item) => item.id === task.projectId);
    if (!project) continue;
    // The same read rule as the quest page: a quest the person can no longer read is not listed.
    if (!(await app.getScopedTask(project.slug, task.id, userId).then(() => true, () => false))) continue;
    rows.push({ taskId: task.id, title: task.title, status: task.status, claimedAt: task.claim.claimedAt, projectSlug: project.slug, projectName: project.name });
  }
  const closed = (row: ClaimedQuest) => (CLOSED_QUEST_STATUSES.includes(row.status) ? 1 : 0);
  return rows.sort((a, b) => closed(a) - closed(b) || b.claimedAt - a.claimedAt).slice(0, 50);
}

export async function publicQuestRecords(app: MultiplayerApp, username: string): Promise<PublicQuestRecord[]> {
  const db = app.db;
  const user = db.users.find((item) => item.username === username);
  if (!user) return [];
  const rows: PublicQuestRecord[] = [];
  for (const record of db.questRecords.filter((item) => item.userId === user.id)) {
    const task = db.tasks.find((item) => item.id === record.taskId && item.projectId === record.projectId);
    const project = db.projects.find((item) => item.id === record.projectId);
    if (!task || !project || project.visibility !== 'PUBLIC' || task.supersession) continue;
    if (publicationEntry(db, task).state !== 'PUBLISHED') continue;
    rows.push({
      taskId: task.id,
      questTitle: task.title,
      projectSlug: project.slug,
      projectName: project.name,
      pullNumber: record.pullNumber,
      htmlUrl: record.htmlUrl,
      mergedAt: record.mergedAt,
      recordedAt: record.recordedAt,
    });
  }
  return rows.sort((a, b) => b.recordedAt - a.recordedAt).slice(0, 50);
}
