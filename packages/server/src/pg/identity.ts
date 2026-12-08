import { parseOrganizationDetailsPatch, parseExpectedOrganizationFields, type OrganizationDetailsPatch } from '../organization-details.js';
import { parseProfileDetailsPatch, parseExpectedProfileFields, requireExpectedProfileFields, type ProfileDetailsPatch } from '../profile-details.js';
import {
  assertCapability,
  canEnumerateInSearch,
  DomainError,
  isReservedUsername,
  isValidUsername,
  normalizeUsername,
  type Capability,
  type ProjectAccessInput,
  type EffectiveEntitlements,
} from '@multiplayer/domain';
import { hashPassword } from '../app.js';
import { isPlaceholderEmail, isTransportSafeEmail, normalizeEmail } from '../auth/constants.js';
import type { ViewerContext } from '../contract.js';
import type { CreateProjectFields } from '../project-create.js';
import { createId, now } from '../ids.js';
import { publicUser, type ProfileSkill, type ProfileLink, type Organization, type Project, type StoredUser, type User } from '../models.js';
import type {
  CreateLocalUserInput,
  SeedUserInput,
  OrganizationMembersView,
  ProjectWorkspaceView,
  PublicProfileView,
} from '../query-types.js';
import {
  canViewOrganizationPg,
  findOrganizationBySlug,
  findUser,
  mapOrganization,
  insertGrantsFromPlan,
  isUniqueViolation,
  loadProjectBySlug,
  loadPublicProfiles,
  loadPublicProfileSummaries,
  loadVisibleProjectBySlug,
  mapProject,
  mapProjectMember,
  platformCapabilitiesPg,
  projectAccessFor,
  projectEntitlementsPg,
  projectOrgCapabilitiesPg,
  requireViewPg,
  userEntitlementsPg,
  viewerPg,
} from './authz.js';
import type { PgContext, PoolClient } from './client.js';
import { withActor, withService } from './client.js';
import { grantPersonalFree } from './personal-plan.js';
import { defaultBio } from '../default-bio.js';

function ownedProjectQuota(error: unknown): { used: number; max: number } | null {
  if (!error || typeof error !== 'object' || (error as { code?: unknown }).code !== 'P0001') {
    return null;
  }
  const detail = (error as { detail?: unknown }).detail;
  if (typeof detail !== 'string') return null;
  const match = /^used=(\d+),max=(\d+(?:\.\d+)?)$/.exec(detail);
  if (!match) return null;
  const used = Number(match[1]);
  const max = Number(match[2]);
  return Number.isFinite(used) && Number.isFinite(max) ? { used, max } : null;
}

function isPrivilegeDenied(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === '42501'
  );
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
    try {
      const result = await tx.query<Record<string, unknown>>(
        `SELECT * FROM create_organization_guarded($1, $2, $3, $4, $5, $6, $7)`,
        [
          createId('org'),
          input.slug,
          input.name,
          createId('bill'),
          createId('cred'),
          createId('aud'),
          userId,
        ],
      );
      const row = result.rows[0];
      if (!row) throw new DomainError('FORBIDDEN', 'Organization creation denied');
      return mapOrganization(row);
    } catch (error) {
      if (isUniqueViolation(error)) throw new DomainError('CONFLICT', 'Organization slug taken');
      throw error;
    }
  });
}

export async function createProjectInTransaction(
  tx: PoolClient,
  userId: string,
  input: CreateProjectFields,
): Promise<Project> {
  try {
      const result = await tx.query<Record<string, unknown>>(
        `SELECT * FROM create_project_guarded(
          $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::text[],$14
        )`,
        [
          createId('prj'),
          input.organizationId ?? null,
          input.slug,
          input.name,
          input.tagline,
          input.descriptionMarkdown,
          input.visibility,
          input.kind,
          input.licenseSpdx === undefined
            ? (input.kind === 'OPEN_SOURCE' ? 'MIT' : null)
            : input.licenseSpdx,
          input.category ?? 'tools',
          userId,
          createId('cred'),
          [createId('chn'), createId('chn'), createId('chn'), createId('chn')],
          createId('aud'),
        ],
      );
      const row = result.rows[0];
      if (!row) throw new DomainError('FORBIDDEN', 'Project creation denied');
      const project = mapProject(row);
      await insertGrantsFromPlan(tx, {
        source: 'project_plan',
        planKey: 'project_free',
        subjectType: 'project',
        subjectId: project.id,
      });
      return project;
  } catch (error) {
    if (isUniqueViolation(error)) throw new DomainError('CONFLICT', 'Project slug taken');
    const quota = ownedProjectQuota(error);
    if (quota) {
      throw new DomainError('QUOTA_EXCEEDED', 'Active owned project limit reached', {
        used: quota.used,
        max: quota.max,
      });
    }
    if (isPrivilegeDenied(error)) {
      throw new DomainError('FORBIDDEN', 'Project creation denied');
    }
    throw error;
  }
}

export async function createSeedProject(
  ctx: PgContext,
  userId: string,
  input: CreateProjectFields,
): Promise<Project> {
  return withService(ctx.servicePool, userId, (tx) => createProjectInTransaction(tx, userId, input));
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
      // Public projects are enumerable on visibility and status alone (canEnumerateInSearch), so
      // skip their member and invite reads: one round trip per project made discovery pages slow.
      const access: ProjectAccessInput = project.visibility === 'PUBLIC'
        ? { ...project, memberUserIds: new Set<string>() }
        : await projectAccessFor(tx, project);
      if (!canEnumerateInSearch(access, viewer)) continue;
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

export async function createLocalUser(ctx: PgContext, input: CreateLocalUserInput): Promise<User> {
  if (!isValidUsername(input.username) || isReservedUsername(input.username)) {
    throw new DomainError('INVALID_STATE', 'Invalid username');
  }
  // Wave-2 auth matches emails case-insensitively, so the stored form must be
  // canonical: otherwise Alice@x and alice@x are two accounts sharing one
  // mailbox and a later OAuth/magic-link sign-in binds to whichever sorts first.
  const email = normalizeEmail(input.email);
  // Synthetic provider addresses are never user-registrable (see
  // isPlaceholderEmail): squatting one wedges the victim's provider sign-in.
  // Control characters are refused before any SQL so the caller gets a domain
  // error instead of a raw driver error naming the encoding failure.
  if (isPlaceholderEmail(email) || !isTransportSafeEmail(email)) {
    throw new DomainError('INVALID_STATE', 'Invalid email');
  }
  const id = input.id ?? createId('usr');
  const createdAt = now();
  const user: StoredUser = {
    id,
    email,
    username: normalizeUsername(input.username),
    displayName: input.displayName,
    passwordHash: hashPassword(input.password),
    bio: input.bio ?? defaultBio(input.displayName),
    locale: 'en',
    // Never from the caller. 0019 forces both to false for app_user writes, so
    // asking would silently not work anyway; createSeedUser sets them through a
    // trusted call afterwards.
    isPlatformAdmin: false,
    isJamHost: false,
    createdAt,
    usernameClaimedAt: createdAt,
    // Explicitly null, matching in-memory. Round 9 normalised the two other
    // construction sites and missed this one, so signup returned an absent field on
    // Postgres and a null one in memory — for a field the auth model branches on.
    emailVerifiedAt: null,
  };
  await withActor(ctx.pool, id, async (tx) => {
    // Signup queues on the address key like every other writer of an address.
    //
    // adopt_user_email and insert_unclaimed_user both take it; this insert did not, so
    // signup was the one path that could interleave with an OAuth adoption rather than
    // wait for it. A reviewer's interleaving: the adoption reads "still a placeholder",
    // signup commits the same address, and the adoption then finds it taken and leaves
    // the GitHub account stranded on its synthetic address forever. Serializing does not
    // decide the winner — whoever commits first keeps the address and the other gets an
    // ordinary CONFLICT or a false from the adoption — but it does mean the outcome is
    // one of those two rather than a torn read.
    await tx.query('SELECT lock_email_key($1)', [user.email]);
    try {
      await tx.query(
        `INSERT INTO users (
           id, email, username, display_name, password_hash, bio, locale,
           is_platform_admin, is_jam_host, created_at, username_claimed_at
         ) VALUES ($1, $2, $3, $4, $5, $6, 'en', $7, $8, $9, $9)`,
        [
          user.id,
          user.email,
          user.username,
          user.displayName,
          user.passwordHash,
          user.bio,
          user.isPlatformAdmin,
          user.isJamHost,
          user.createdAt,
        ],
      );
    } catch (error) {
      if (isUniqueViolation(error)) throw new DomainError('CONFLICT', 'User exists');
      throw error;
    }
  });
  try {
    await grantPersonalFree(ctx, id);
  } catch {
    // The account insert is already committed. Returning an error would make
    // signup appear to have failed; password sign-in retries this idempotently.
  }
  return publicUser(user);
}

/**
 * See AppContract.createSeedUser. Fixtures and local seeding only.
 */
export async function createSeedUser(ctx: PgContext, input: SeedUserInput): Promise<User> {
  const user = await createLocalUser(ctx, input);
  const isPlatformAdmin = input.isPlatformAdmin === true;
  const isJamHost = input.isJamHost === true;
  if (!isPlatformAdmin && !isJamHost) return user;
  // Trusted call, because the insert above runs as app_user and the 0019 trigger
  // strips privilege flags from anything that role writes.
  await withService(ctx.servicePool, user.id, (tx) =>
    tx.query('SELECT set_user_platform_flags($1, $2, $3)', [user.id, isPlatformAdmin, isJamHost]),
  );
  return { ...user, isPlatformAdmin, isJamHost };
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

export async function listActorOrganizations(ctx: PgContext, userId: string): Promise<Array<Pick<Organization, 'id' | 'slug' | 'name'>>> {
  return withActor(ctx.pool, userId, async (tx) => {
    const result = await tx.query<Pick<Organization, 'id' | 'slug' | 'name'>>(
      `SELECT o.id, o.slug, o.name FROM organizations o
       INNER JOIN org_members m ON m.organization_id = o.id
       WHERE m.user_id = $1`,
      [userId],
    );
    return result.rows.sort((a, b) => a.name.localeCompare(b.name) || a.slug.localeCompare(b.slug));
  });
}

export async function getPublicProfile(
  ctx: PgContext,
  username: string,
  expectedUserId?: string,
): Promise<PublicProfileView> {
  return withActor(ctx.pool, null, (tx) => publicProfile(tx, username, expectedUserId));
}

async function publicProfile(
  tx: PoolClient,
  username: string,
  expectedUserId?: string,
): Promise<PublicProfileView> {
  const result = await tx.query<{
    id: string;
    username: string;
    display_name: string;
    bio: string;
    skills: ProfileSkill[];
    links: ProfileLink[];
  }>(
    `SELECT p.id, p.username, p.display_name, p.bio,
       COALESCE(d.skills, '[]'::jsonb) AS skills, COALESCE(d.links, '[]'::jsonb) AS links
     FROM lookup_public_profile($1) p LEFT JOIN profile_details d ON d.user_id = p.id`,
    [username],
  );
  const row = result.rows[0];
  if (!row || (expectedUserId !== undefined && row.id !== expectedUserId)) {
    throw new DomainError('NOT_FOUND', 'User not found');
  }
  const supplied = parseProfileDetailsPatch({ skills: row.skills, links: row.links });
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
    skills: supplied.skills!,
    links: supplied.links!,
    projects,
  };
}

export async function updateProfile(
  ctx: PgContext,
  actorId: string,
  input: ProfileDetailsPatch,
  expectedFields?: ProfileDetailsPatch,
): Promise<PublicProfileView> {
  const patch = parseProfileDetailsPatch(input);
  const expected = parseExpectedProfileFields(patch, expectedFields);
  return withActor(ctx.pool, actorId, async (tx) => {
    // Serialize partial updates to this profile, including the first details-row insert.
    const user = await tx.query<{ username: string; display_name: string; bio: string }>(
      'SELECT username, display_name, bio FROM users WHERE id = $1 FOR UPDATE',
      [actorId],
    );
    if (!user.rows[0]) throw new DomainError('UNAUTHORIZED', 'Sign in to edit your profile');
    if (expected !== undefined) {
      const current = await tx.query<{ skills: ProfileSkill[]; links: ProfileLink[] }>(
        'SELECT skills, links FROM profile_details WHERE user_id = $1',
        [actorId],
      );
      requireExpectedProfileFields(
        {
          displayName: user.rows[0].display_name,
          bio: user.rows[0].bio,
          skills: current.rows[0]?.skills ?? [],
          links: current.rows[0]?.links ?? [],
        },
        expected,
      );
    }

    if (Object.keys(patch).length) {
      await tx.query(
        'UPDATE users SET display_name = COALESCE($2, display_name), bio = COALESCE($3, bio) WHERE id = $1',
        [actorId, patch.displayName ?? null, patch.bio ?? null],
      );
      await tx.query(
        `INSERT INTO profile_details (user_id, skills, links)
        VALUES ($1, COALESCE($2::jsonb, '[]'::jsonb), COALESCE($3::jsonb, '[]'::jsonb))
        ON CONFLICT (user_id) DO UPDATE SET
          skills = COALESCE($2::jsonb, profile_details.skills), links = COALESCE($3::jsonb, profile_details.links)`,
        [
          actorId,
          patch.skills === undefined ? null : JSON.stringify(patch.skills),
          patch.links === undefined ? null : JSON.stringify(patch.links),
        ],
      );
    }
    return publicProfile(tx, user.rows[0].username);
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
    // Apply canEnumerateInSearch before the bound, in addition to the existing RLS.
    // Public drafts never enumerate, even for their owner/admin. Private/unlisted
    // projects still require the domain's owner, member, invite or admin access;
    // organization-only RLS visibility does not grant domain enumeration.
    const railRows = await tx.query(
      `SELECT p.* FROM projects p
       WHERE (p.visibility = 'PUBLIC' AND p.status <> 'DRAFT')
          OR (p.visibility IN ('PRIVATE', 'UNLISTED') AND $1::text IS NOT NULL AND (
            $2::boolean OR p.owner_user_id = $1
            OR EXISTS (SELECT 1 FROM project_members m WHERE m.project_id = p.id AND m.user_id = $1)
            OR has_matching_project_invite(p.id, 'MEMBER')
          ))
       ORDER BY p.created_at ASC, p.id ASC LIMIT 8`,
      [viewerId, viewer.isPlatformAdmin === true],
    );
    const rail = (railRows.rows as Record<string, unknown>[]).map(mapProject);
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
    const profiles = await loadPublicProfileSummaries(
      tx,
      memberRows.rows.map((row) => row.user_id),
    );
    return {
      org,
      members: memberRows.rows.map((row) => ({
        userId: row.user_id,
        role: row.role,
        displayName: profiles.get(row.user_id)?.displayName ?? row.user_id,
        username: profiles.get(row.user_id)?.username ?? null,
      })),
    };
  });
}

export async function updateOrganizationDetails(ctx: PgContext, actorId: string, slug: string, input: OrganizationDetailsPatch, expectedInput?: OrganizationDetailsPatch): Promise<Organization> {
  const patch = parseOrganizationDetailsPatch(input), expected = parseExpectedOrganizationFields(patch, expectedInput);
  return withActor(ctx.pool, actorId, async tx => {
    if (!(await findUser(tx, actorId))) throw new DomainError('UNAUTHORIZED', 'Sign in to edit organization details');
    try {
      const result = await tx.query('SELECT * FROM update_organization_details_guarded($1,$2::jsonb,$3::jsonb)', [slug, JSON.stringify(patch), expected === undefined ? null : JSON.stringify(expected)]);
      if (!result.rows[0]) throw new DomainError('NOT_FOUND', 'Organization not found');
      return mapOrganization(result.rows[0]);
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === 'P0002') throw new DomainError('NOT_FOUND', 'Organization not found');
      if (code === '42501') throw new DomainError('FORBIDDEN', 'Only the organization owner can edit these details');
      if (code === '22023') throw new DomainError('INVALID_INPUT', 'Invalid organization metadata');
      if (code === '40001') throw new DomainError('CONFLICT', 'Organization details changed. Reload before retrying these fields.');
      throw error;
    }
  });
}
