import {
  assertCapability,
  assertOwnedProjectQuota,
  canEnumerateInSearch,
  DomainError,
  type Capability,
  type EffectiveEntitlements,
} from '@multiplayer/domain';
import { hashPassword, verifyPassword } from '../app.js';
import type { ViewerContext } from '../contract.js';
import { createId, now } from '../ids.js';
import type { AppDatabase, Organization, Project, User } from '../models.js';
import type {
  CreateLocalUserInput,
  OrganizationMembersView,
  ProjectWorkspaceView,
  PublicProfileView,
} from '../query-types.js';
import {
  canViewOrganizationPg,
  countOwnedActiveProjects,
  findOrganizationBySlug,
  insertGrantsFromPlan,
  isUniqueViolation,
  loadProjectBySlug,
  loadPublicProfiles,
  loadUser,
  loadVisibleProjectBySlug,
  lookupPasswordHashForLogin,
  lookupSessionUser,
  lookupUserByEmail,
  mapProject,
  mapProjectMember,
  platformCapabilitiesPg,
  projectAccessFor,
  projectEntitlementsPg,
  projectOrgCapabilitiesPg,
  requireViewPg,
  setActor,
  UnsupportedError,
  userEntitlementsPg,
  viewerPg,
  writeAudit,
} from './authz.js';
import type { PgContext } from './client.js';
import { withActor, withService } from './client.js';

const UNKNOWN_USER_PASSWORD_HASH = hashPassword('__multiplayer_unknown_user__');

const DEFAULT_CHANNELS = ['general', 'current-build', 'proposals', 'releases'] as const;

/**
 * PgApp does not dump the database. `snapshot()` throws `UnsupportedError`
 * (`code: 'UNSUPPORTED'`). Query via AppContract methods instead.
 */
export async function snapshot(_ctx: PgContext): Promise<AppDatabase> {
  throw new UnsupportedError('snapshot');
}

export async function viewer(ctx: PgContext, userId: string | null): Promise<ViewerContext> {
  return withActor(ctx.pool, userId, (tx) => viewerPg(tx, userId));
}

export async function capabilitiesFor(
  ctx: PgContext,
  userId: string,
  project: Project,
): Promise<Set<Capability>> {
  return withActor(ctx.pool, userId, (tx) => projectOrgCapabilitiesPg(tx, userId, project));
}

export async function requireView(
  ctx: PgContext,
  userId: string | null,
  project: Project,
): Promise<void> {
  await withActor(ctx.pool, userId, (tx) => requireViewPg(tx, userId, project));
}

export async function requireCap(
  ctx: PgContext,
  userId: string,
  projectOrCap: Project | Capability,
  cap?: Capability,
): Promise<void> {
  await withActor(ctx.pool, userId, async (tx) => {
    if (typeof projectOrCap === 'string') {
      assertCapability(await platformCapabilitiesPg(tx, userId), projectOrCap);
      return;
    }
    await requireViewPg(tx, userId, projectOrCap);
    assertCapability(await projectOrgCapabilitiesPg(tx, userId, projectOrCap), cap as Capability);
  });
}

export async function userEntitlements(
  ctx: PgContext,
  userId: string,
  at?: number,
): Promise<EffectiveEntitlements> {
  return withActor(ctx.pool, userId, (tx) => userEntitlementsPg(tx, userId, at));
}

export async function projectEntitlements(
  ctx: PgContext,
  projectId: string,
  at?: number,
): Promise<EffectiveEntitlements> {
  return withService(ctx.servicePool, null, (tx) => projectEntitlementsPg(tx, projectId, at));
}

export async function canViewOrganization(
  ctx: PgContext,
  orgId: string,
  userId: string | null,
): Promise<boolean> {
  return withActor(ctx.pool, userId, (tx) => canViewOrganizationPg(tx, orgId, userId));
}

export async function getOrganization(
  ctx: PgContext,
  slug: string,
  userId: string | null,
): Promise<Organization> {
  return withActor(ctx.pool, userId, async (tx) => {
    const org = await findOrganizationBySlug(tx, slug);
    if (!org || !(await canViewOrganizationPg(tx, org.id, userId))) {
      throw new DomainError('NOT_FOUND', 'Organization not found');
    }
    return org;
  });
}

export async function listOrganizationProjects(
  ctx: PgContext,
  orgId: string,
  userId: string | null,
): Promise<Project[]> {
  return withActor(ctx.pool, userId, async (tx) => {
    const viewer = await viewerPg(tx, userId);
    const result = await tx.query(
      'SELECT * FROM projects WHERE organization_id = $1 ORDER BY created_at ASC, id ASC',
      [orgId],
    );
    const visible: Project[] = [];
    for (const raw of result.rows as Record<string, unknown>[]) {
      const project = mapProject(raw);
      if (canEnumerateInSearch(await projectAccessFor(tx, project), viewer)) {
        visible.push(project);
      }
    }
    return visible;
  });
}

export async function createOrganization(
  ctx: PgContext,
  userId: string,
  input: { name: string; slug: string },
): Promise<Organization> {
  return withActor(ctx.pool, userId, async (tx) => {
    await loadUser(tx, userId);
    const taken = await findOrganizationBySlug(tx, input.slug);
    if (taken) throw new DomainError('CONFLICT', 'Organization slug taken');
    const org: Organization = {
      id: createId('org'),
      slug: input.slug,
      name: input.name,
      billingAccountId: createId('bill'),
      createdAt: now(),
    };
    try {
      await tx.query(
        `INSERT INTO organizations (id, slug, name, billing_account_id, created_at)
         VALUES ($1, $2, $3, $4, $5)`,
        [org.id, org.slug, org.name, org.billingAccountId, org.createdAt],
      );
    } catch (error) {
      if (isUniqueViolation(error)) throw new DomainError('CONFLICT', 'Organization slug taken');
      throw error;
    }
    await tx.query(
      `INSERT INTO org_members (organization_id, user_id, role) VALUES ($1, $2, 'ORG_OWNER')`,
      [org.id, userId],
    );
    await tx.query(
      `INSERT INTO credit_accounts (id, owner_type, owner_id, balance_micro)
       VALUES ($1, 'organization', $2, 0)`,
      [createId('cred'), org.id],
    );
    await writeAudit(tx, userId, 'organization.create', 'organization', org.id);
    return org;
  });
}

export async function createProject(
  ctx: PgContext,
  userId: string,
  input: {
    name: string;
    slug: string;
    tagline: string;
    descriptionMarkdown: string;
    visibility: Project['visibility'];
    kind: Project['kind'];
    licenseSpdx?: string | null;
    organizationId?: string | null;
    category?: string;
  },
): Promise<Project> {
  const project = await withActor(ctx.pool, userId, async (tx) => {
    await loadUser(tx, userId, { forUpdate: true });
    const slugTaken = await tx.query('SELECT 1 FROM lookup_project_by_slug($1)', [input.slug]);
    if ((slugTaken.rowCount ?? 0) > 0) {
      throw new DomainError('CONFLICT', 'Project slug taken');
    }
    const ownedActive = await countOwnedActiveProjects(tx, userId);
    assertOwnedProjectQuota(ownedActive, await userEntitlementsPg(tx, userId));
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
      licenseSpdx: input.licenseSpdx ?? (input.kind === 'OPEN_SOURCE' ? 'MIT' : null),
      coverObjectKey: null,
      category: input.category ?? 'tools',
      createdAt,
      archivedAt: null,
    };
    try {
      await tx.query(
        `INSERT INTO projects (
           id, organization_id, owner_user_id, slug, name, tagline, description_markdown,
           visibility, kind, status, license_spdx, cover_object_key, category, created_at, archived_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
        [
          project.id,
          project.organizationId,
          project.ownerUserId,
          project.slug,
          project.name,
          project.tagline,
          project.descriptionMarkdown,
          project.visibility,
          project.kind,
          project.status,
          project.licenseSpdx,
          project.coverObjectKey,
          project.category,
          project.createdAt,
          project.archivedAt,
        ],
      );
    } catch (error) {
      if (isUniqueViolation(error)) throw new DomainError('CONFLICT', 'Project slug taken');
      throw error;
    }
    await tx.query(
      `INSERT INTO project_members (project_id, user_id, role, sponsored, created_at)
       VALUES ($1, $2, 'OWNER', false, $3)`,
      [project.id, userId, createdAt],
    );
    await tx.query(
      `INSERT INTO credit_accounts (id, owner_type, owner_id, balance_micro)
       VALUES ($1, 'project', $2, 0)`,
      [createId('cred'), project.id],
    );
    for (const name of DEFAULT_CHANNELS) {
      await tx.query(
        `INSERT INTO channels (id, project_id, name, topic, kind)
         VALUES ($1, $2, $3, $3, $4)`,
        [createId('chn'), project.id, name, name === 'releases' ? 'announcement' : 'text'],
      );
    }
    await writeAudit(tx, userId, 'project.create', 'project', project.id);
    return project;
  });
  await withService(ctx.servicePool, userId, (tx) =>
    insertGrantsFromPlan(tx, {
      source: 'project_plan',
      planKey: 'project_free',
      subjectType: 'project',
      subjectId: project.id,
    }),
  );
  return project;
}

export async function getProjectBySlug(
  ctx: PgContext,
  slug: string,
  userId: string | null,
): Promise<Project> {
  return getPublicProject(ctx, slug, userId);
}

export async function getPublicProject(
  ctx: PgContext,
  slug: string,
  userId: string | null,
): Promise<Project> {
  return withActor(ctx.pool, userId, async (tx) => {
    const project = await loadProjectBySlug(tx, slug);
    await requireViewPg(tx, userId, project);
    return project;
  });
}

export async function searchProjects(
  ctx: PgContext,
  userId: string | null,
  query = '',
): Promise<Project[]> {
  return withActor(ctx.pool, userId, async (tx) => {
    const q = query.trim().toLowerCase();
    const viewer = await viewerPg(tx, userId);
    const result = await tx.query('SELECT * FROM projects ORDER BY created_at ASC, id ASC');
    const matches: Project[] = [];
    for (const raw of result.rows as Record<string, unknown>[]) {
      const project = mapProject(raw);
      if (!canEnumerateInSearch(await projectAccessFor(tx, project), viewer)) continue;
      if (!q) {
        matches.push(project);
        continue;
      }
      const haystack = `${project.name} ${project.tagline} ${project.slug}`.toLowerCase();
      if (haystack.includes(q)) matches.push(project);
    }
    return matches;
  });
}

export async function signIn(
  ctx: PgContext,
  email: string,
  password: string,
): Promise<{ token: string; user: User }> {
  return withActor(ctx.pool, null, async (tx) => {
    const passwordHash = await lookupPasswordHashForLogin(tx, email);
    const user = await lookupUserByEmail(tx, email);
    const ok = verifyPassword(password, passwordHash ?? UNKNOWN_USER_PASSWORD_HASH);
    if (!user || !ok) {
      throw new DomainError('UNAUTHORIZED', 'Invalid credentials');
    }
    await setActor(tx, user.id);
    const token = createId('sess');
    const createdAt = now();
    await tx.query(
      `INSERT INTO sessions (id, user_id, token, created_at, expires_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [token, user.id, token, createdAt, createdAt + 7 * 24 * 3600_000],
    );
    return { token, user: { ...user, passwordHash: passwordHash ?? user.passwordHash } };
  });
}

export async function sessionUser(ctx: PgContext, token: string | null): Promise<User | null> {
  if (!token) return null;
  return withActor(ctx.pool, null, (tx) => lookupSessionUser(tx, token));
}

export async function createLocalUser(ctx: PgContext, input: CreateLocalUserInput): Promise<User> {
  const id = input.id ?? createId('usr');
  const createdAt = now();
  const user: User = {
    id,
    email: input.email,
    username: input.username,
    displayName: input.displayName,
    passwordHash: hashPassword(input.password),
    bio: input.bio ?? `${input.displayName} on MULTIPLAYER`,
    locale: 'en',
    isPlatformAdmin: input.isPlatformAdmin === true,
    isJamHost: input.isJamHost === true,
    createdAt,
  };
  await withActor(ctx.pool, id, async (tx) => {
    try {
      await tx.query(
        `INSERT INTO users (
           id, email, username, display_name, password_hash, bio, locale,
           is_platform_admin, is_jam_host, created_at
         ) VALUES ($1, $2, $3, $4, $5, $6, 'en', $7, $8, $9)`,
        [
          user.id,
          user.email,
          user.username,
          user.displayName,
          user.passwordHash,
          user.bio,
          user.isPlatformAdmin,
          user.isJamHost === true,
          user.createdAt,
        ],
      );
    } catch (error) {
      if (isUniqueViolation(error)) throw new DomainError('CONFLICT', 'User exists');
      throw error;
    }
  });
  await withService(ctx.servicePool, id, (tx) =>
    insertGrantsFromPlan(tx, {
      source: 'personal_plan',
      planKey: 'personal_free',
      subjectType: 'user',
      subjectId: id,
    }),
  );
  return user;
}

export async function listActorProjects(ctx: PgContext, userId: string): Promise<Project[]> {
  const visible = await searchProjects(ctx, userId);
  return withActor(ctx.pool, userId, async (tx) => {
    const result = await tx.query<{ project_id: string }>(
      'SELECT project_id FROM project_members WHERE user_id = $1',
      [userId],
    );
    const memberIds = new Set(result.rows.map((row) => row.project_id));
    return visible.filter((project) => memberIds.has(project.id));
  });
}

export async function getPublicProfile(ctx: PgContext, username: string): Promise<PublicProfileView> {
  return withActor(ctx.pool, null, async (tx) => {
    const result = await tx.query<{
      id: string;
      username: string;
      display_name: string;
      bio: string;
    }>('SELECT id, username, display_name, bio FROM lookup_public_profile($1)', [username]);
    const row = result.rows[0];
    if (!row) throw new DomainError('NOT_FOUND', 'User not found');
    const viewer = await viewerPg(tx, null);
    const owned = await tx.query(
      'SELECT * FROM projects WHERE owner_user_id = $1 ORDER BY created_at ASC, id ASC',
      [row.id],
    );
    const projects: Project[] = [];
    for (const raw of owned.rows as Record<string, unknown>[]) {
      const project = mapProject(raw);
      if (canEnumerateInSearch(await projectAccessFor(tx, project), viewer)) projects.push(project);
    }
    return {
      username: row.username,
      displayName: row.display_name,
      bio: row.bio,
      projects,
    };
  });
}

export async function loadProjectWorkspace(
  ctx: PgContext,
  projectSlug: string,
  viewerId: string | null,
): Promise<ProjectWorkspaceView> {
  return withActor(ctx.pool, viewerId, async (tx) => {
    const project = await loadVisibleProjectBySlug(tx, projectSlug, viewerId);
    const channelRows = await tx.query<{ id: string; name: string }>(
      'SELECT id, name FROM channels WHERE project_id = $1 ORDER BY name ASC, id ASC',
      [project.id],
    );
    const memberRows = await tx.query('SELECT * FROM project_members WHERE project_id = $1', [
      project.id,
    ]);
    const members = memberRows.rows.map((raw) => mapProjectMember(raw as Record<string, unknown>));
    const names = await loadPublicProfiles(
      tx,
      members.map((member) => member.userId),
    );
    const viewer = await viewerPg(tx, viewerId);
    const allProjects = await tx.query('SELECT * FROM projects ORDER BY created_at ASC, id ASC');
    const rail: Project[] = [];
    for (const raw of allProjects.rows as Record<string, unknown>[]) {
      const item = mapProject(raw);
      if (canEnumerateInSearch(await projectAccessFor(tx, item), viewer)) rail.push(item);
      if (rail.length >= 8) break;
    }
    return {
      project,
      channels: channelRows.rows.map((channel) => ({ id: channel.id, name: channel.name })),
      members: members.map((member) => ({
        userId: member.userId,
        role: member.role,
        sponsored: member.sponsored,
        displayName: names.get(member.userId) ?? member.userId,
      })),
      rail,
    };
  });
}

export async function listProjectMembers(
  ctx: PgContext,
  projectSlug: string,
  viewerId: string | null,
): Promise<ProjectWorkspaceView> {
  return loadProjectWorkspace(ctx, projectSlug, viewerId);
}

export async function listOrganizationMembers(
  ctx: PgContext,
  orgSlug: string,
  viewerId: string | null,
): Promise<OrganizationMembersView> {
  return withActor(ctx.pool, viewerId, async (tx) => {
    const org = await findOrganizationBySlug(tx, orgSlug);
    if (!org || !(await canViewOrganizationPg(tx, org.id, viewerId))) {
      throw new DomainError('NOT_FOUND', 'Organization not found');
    }
    const memberRows = await tx.query<{ user_id: string; role: string }>(
      'SELECT user_id, role FROM org_members WHERE organization_id = $1',
      [org.id],
    );
    const names = await loadPublicProfiles(
      tx,
      memberRows.rows.map((row) => row.user_id),
    );
    return {
      org,
      members: memberRows.rows.map((row) => ({
        userId: row.user_id,
        role: row.role,
        displayName: names.get(row.user_id) ?? row.user_id,
      })),
    };
  });
}
