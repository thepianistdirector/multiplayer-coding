/** File-fixture storage for the Gauntlet. Postgres lives in pg/gauntlet.ts. */
import type { GauntletSettings } from '@multiplayer/domain';
import { DomainError } from '@multiplayer/domain';
import type { MultiplayerApp } from './app.js';
import {
  isQuestOpen,
  isUnfinishedPull,
  questGauntletView,
  requireGauntletSettings,
  type GauntletPullRecord,
  type GauntletStore,
  type QuestGauntletView,
} from './gauntlet.js';
import { now } from './ids.js';
import { publicationEntry } from './task-publications.js';
import { requireNotSuperseded } from './task-supersession.js';

export function fileGauntletStore(app: MultiplayerApp): GauntletStore {
  const db = app.db;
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
        open: isQuestOpen(task),
        settings: db.questGauntletSettings.find((item) => item.taskId === task.id)?.settings ?? null,
        claim: claim ? { userId: claim.userId, holderName: holder?.displayName ?? 'Another contributor', holderProviderUserId: identity?.providerUserId ?? null } : null,
      };
    },
    async findPull(providerRepositoryId, pullNumber) {
      const found = db.gauntletPulls.find((item) => item.providerRepositoryId === providerRepositoryId && item.pullNumber === pullNumber);
      return found ? structuredClone(found) : null;
    },
    async findPullsByHead(providerRepositoryId, headSha) {
      return db.gauntletPulls.filter((item) => item.providerRepositoryId === providerRepositoryId && item.headSha === headSha).map((item) => structuredClone(item));
    },
    async savePull(record) {
      const index = db.gauntletPulls.findIndex((item) => item.provider === record.provider && item.providerRepositoryId === record.providerRepositoryId && item.pullNumber === record.pullNumber);
      const copy = structuredClone(record);
      if (index === -1) db.gauntletPulls.push(copy);
      else db.gauntletPulls[index] = { ...copy, id: db.gauntletPulls[index]!.id, createdAt: db.gauntletPulls[index]!.createdAt };
    },
    async unfinishedPulls(limit) {
      return db.gauntletPulls
        .filter(isUnfinishedPull)
        .sort((a, b) => a.updatedAt - b.updatedAt)
        .slice(0, limit)
        .map((item) => structuredClone(item));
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
