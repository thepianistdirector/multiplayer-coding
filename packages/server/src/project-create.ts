import { insertChannelHistoryMember } from './channel-history-file-state.js';
import {
  assertOwnedProjectQuota,
  getProjectPricingPhase,
  type ProjectPricingPhase,
  DomainError,
  grantFromPlan,
  type EffectiveEntitlements,
} from '@multiplayer/domain';
import type { MultiplayerApp } from './app.js';
import { createId, now } from './ids.js';
import type { Project } from './models.js';

export interface CreateProjectFields {
  name: string;
  slug: string;
  tagline: string;
  descriptionMarkdown: string;
  visibility: Project['visibility'];
  kind: Project['kind'];
  licenseSpdx?: string | null;
  organizationId?: string | null;
  category?: string;
}

export interface PreparedFileProjectCreation {
  entitlements: EffectiveEntitlements | null;
  phase: ProjectPricingPhase;
}

function requireOrganizationAffiliation(
  app: MultiplayerApp,
  userId: string,
  input: CreateProjectFields,
): void {
  if (input.organizationId) {
    const organization = app.db.organizations.find((item) => item.id === input.organizationId);
    const affiliated = app.db.organizationMembers.some(
      (member) => member.organizationId === input.organizationId && member.userId === userId,
    );
    if (!organization || !affiliated) {
      throw new DomainError('FORBIDDEN', 'Project organization denied');
    }
  }
}

/** Complete every awaited authorization/quota read before the file fixture starts mutating. */
export async function prepareFileProjectCreation(
  app: MultiplayerApp,
  userId: string,
  input: CreateProjectFields,
): Promise<PreparedFileProjectCreation> {
  if (!app.db.users.some((user) => user.id === userId)) {
    throw new DomainError('NOT_FOUND', 'User not found');
  }
  if (app.db.projects.some((project) => project.slug === input.slug)) {
    throw new DomainError('CONFLICT', 'Project slug taken');
  }
  requireOrganizationAffiliation(app, userId, input);
  const phase = getProjectPricingPhase();
  if (phase === 'BETA' || input.visibility === 'PUBLIC') return { entitlements: null, phase };
  const entitlements = await app.userEntitlements(userId);
  const ownedActive = app.db.projects.filter(
    (project) =>
      project.ownerUserId === userId && project.status === 'ACTIVE' && !project.archivedAt,
  ).length;
  assertOwnedProjectQuota(ownedActive, entitlements);
  return { entitlements, phase };
}

/** Synchronous mutation primitive used only after every fallible awaited read has completed. */
export function applyFileProjectCreation(
  app: MultiplayerApp,
  userId: string,
  input: CreateProjectFields,
  prepared: PreparedFileProjectCreation,
): Project {
  if (prepared.phase !== getProjectPricingPhase()) {
    throw new DomainError('CONFLICT', 'Project pricing phase changed; retry creation');
  }
  // Preparation may await quota data; current affiliation must still hold before mutation.
  requireOrganizationAffiliation(app, userId, input);
  if (app.db.projects.some((project) => project.slug === input.slug)) {
    throw new DomainError('CONFLICT', 'Project slug taken');
  }
  if (input.visibility !== 'PUBLIC' && prepared.entitlements) {
    const ownedActive = app.db.projects.filter(
      (project) =>
        project.ownerUserId === userId && project.status === 'ACTIVE' && !project.archivedAt,
    ).length;
    assertOwnedProjectQuota(ownedActive, prepared.entitlements);
  }
  const createdAt = now();
  const project: Project = {
    id: createId('prj'),
    organizationId: input.organizationId ?? null,
    ownerUserId: userId,
    slug: input.slug,
    name: input.name,
    tagline: input.tagline,
    descriptionMarkdown: input.descriptionMarkdown,
    visibility: input.visibility,
    kind: input.kind,
    status: 'ACTIVE',
    licenseSpdx:
      input.licenseSpdx === undefined
        ? input.kind === 'OPEN_SOURCE'
          ? 'MIT'
          : null
        : input.licenseSpdx,
    betaFree: input.visibility === 'PUBLIC' && prepared.phase === 'BETA',
    coverObjectKey: null,
    category: input.category ?? 'tools',
    createdAt,
    archivedAt: null,
  };
  app.db.projects.push(project);
  insertChannelHistoryMember(app.db, {
    projectId: project.id,
    userId,
    role: 'OWNER',
    sponsored: false,
    createdAt,
  });
  app.db.grants.push(
    ...grantFromPlan({
      id: createId('grn'),
      source: 'project_plan',
      planKey: 'project_free',
      subjectType: 'project',
      subjectId: project.id,
      startsAt: 0,
      expiresAt: null,
    }),
  );
  app.db.creditAccounts.push({
    id: createId('cred'),
    ownerType: 'project',
    ownerId: project.id,
    balanceMicro: 0,
  });
  for (const name of ['general', 'current-build', 'proposals', 'releases']) {
    app.db.channels.push({
      id: createId('chn'),
      projectId: project.id,
      name,
      topic: name,
      kind: name === 'releases' ? 'announcement' : 'text',
    });
  }
  app.db.audit.push({
    id: createId('aud'),
    actorUserId: userId,
    action: 'project.create',
    entityType: 'project',
    entityId: project.id,
    createdAt,
  });
  return { ...project };
}
