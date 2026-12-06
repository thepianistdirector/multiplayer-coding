/**
 * Shared Postgres authorization primitives for PgApp area modules.
 *
 * Other modules (governance / execution / economy) should import from here
 * instead of duplicating membership, visibility, entitlement, or capability SQL.
 *
 * `capabilitiesForPg` unions project-role caps, org-role caps, platform-admin
 * (all CAPABILITIES), and jam-host (`jam.host`) — covering treasury.manage,
 * jam.host, and plan.apply. `projectOrgCapabilitiesPg` matches in-memory
 * `MultiplayerApp.capabilitiesFor` exactly (project + org roles only).
 * `requireCapPg` uses `projectOrgCapabilitiesPg` so a platform admin cannot
 * mutate a project they do not have a project/org cap on (in-memory parity).
 */
import {
  assertCanViewProject,
  assertCapability,
  canViewProject,
  CAPABILITIES,
  capabilitiesForOrgRole,
  capabilitiesForProjectRole,
  DomainError,
  grantFromPlan,
  resolveEffectiveEntitlements,
  unionCapabilities,
  type Capability,
  type EffectiveEntitlements,
  type EntitlementGrant,
  type GrantSource,
  type OrgRole,
  type PlanKey,
  type ProjectAccessInput,
  type ProjectRole,
} from '@multiplayer/domain';
import { createId, now } from '../ids.js';
import type { Organization, Project, ProjectInvite, ProjectMember, User } from '../models.js';
import type { ViewerContext } from '../contract.js';
import type { PoolClient } from './client.js';

export class UnsupportedError extends Error {
  readonly code = 'UNSUPPORTED' as const;

  constructor(method: string) {
    super(
      `UNSUPPORTED: PgApp.${method} is not implemented. Postgres is the source of truth; use AppContract query methods.`,
    );
    this.name = 'UnsupportedError';
  }
}

const ACTIVE_BUILDER_ROLES: readonly ProjectRole[] = [
  'OWNER',
  'ADMIN',
  'MAINTAINER',
  'BUILDER',
  'REVIEWER',
];

const GRANT_SOURCES: readonly GrantSource[] = [
  'personal_plan',
  'project_plan',
  'organization',
  'build_jam',
  'promotional',
  'capacity_pass',
];

const PLAN_KEYS: readonly PlanKey[] = [
  'personal_free',
  'builder_plus',
  'project_free',
  'project_boost',
  'project_scale',
  'capacity_pass',
];

const ORG_ROLES: readonly OrgRole[] = [
  'ORG_OWNER',
  'ORG_ADMIN',
  'ORG_BILLING_ADMIN',
  'ORG_MEMBER',
  'ORG_GUEST',
];

const PROJECT_ROLES: readonly ProjectRole[] = [
  'OWNER',
  'ADMIN',
  'MAINTAINER',
  'REVIEWER',
  'BUILDER',
  'MEMBER',
  'OBSERVER',
  'SPONSOR',
];

export function asEpoch(value: unknown): number {
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  throw new DomainError('INVALID_STATE', 'Invalid epoch value');
}

export function asEpochOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  return asEpoch(value);
}

function asBoolean(value: unknown): boolean {
  return value === true;
}

function asText(value: unknown, field: string): string {
  if (typeof value === 'string') return value;
  throw new DomainError('INVALID_STATE', `Invalid ${field}`);
}

function asTextOrNull(value: unknown, field: string): string | null {
  if (value === null || value === undefined) return null;
  return asText(value, field);
}

function asVisibility(value: string): Project['visibility'] {
  if (value === 'PUBLIC' || value === 'UNLISTED' || value === 'PRIVATE') return value;
  throw new DomainError('INVALID_STATE', 'Invalid project visibility');
}

function asKind(value: string): Project['kind'] {
  if (value === 'OPEN_SOURCE' || value === 'COMMUNITY_JAM' || value === 'PRIVATE_COMMERCIAL') {
    return value;
  }
  throw new DomainError('INVALID_STATE', 'Invalid project kind');
}

function asStatus(value: string): Project['status'] {
  if (value === 'DRAFT' || value === 'ACTIVE' || value === 'PAUSED' || value === 'ARCHIVED') {
    return value;
  }
  throw new DomainError('INVALID_STATE', 'Invalid project status');
}

function asProjectRole(value: string): ProjectRole {
  if ((PROJECT_ROLES as readonly string[]).includes(value)) return value as ProjectRole;
  throw new DomainError('INVALID_STATE', 'Invalid project role');
}

function asOrgRole(value: string): OrgRole {
  if ((ORG_ROLES as readonly string[]).includes(value)) return value as OrgRole;
  throw new DomainError('INVALID_STATE', 'Invalid organization role');
}

function asGrantSource(value: string): GrantSource {
  if ((GRANT_SOURCES as readonly string[]).includes(value)) return value as GrantSource;
  throw new DomainError('INVALID_STATE', 'Invalid grant source');
}

function asPlanKey(value: string): PlanKey {
  if ((PLAN_KEYS as readonly string[]).includes(value)) return value as PlanKey;
  throw new DomainError('INVALID_STATE', 'Invalid plan key');
}

function asSubjectType(value: string): EntitlementGrant['subjectType'] {
  if (value === 'user' || value === 'project' || value === 'organization') return value;
  throw new DomainError('INVALID_STATE', 'Invalid grant subject type');
}

function asGrantValue(value: unknown): number | boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  throw new DomainError('INVALID_STATE', 'Invalid entitlement value');
}

/** Safe application projection returned by self/service user helpers. */
export const USER_PROFILE_COLUMNS =
  'id, email, username, display_name, bio, locale, is_platform_admin, is_jam_host, created_at, username_claimed_at, email_verified_at';

export function mapUser(row: Record<string, unknown>): User {
  const locale = asText(row.locale, 'locale');
  return {
    id: asText(row.id, 'id'),
    email: asText(row.email, 'email'),
    username: asText(row.username, 'username'),
    displayName: asText(row.display_name, 'displayName'),
    bio: asText(row.bio, 'bio'),
    locale: locale === 'es' ? 'es' : 'en',
    isPlatformAdmin: asBoolean(row.is_platform_admin),
    isJamHost: asBoolean(row.is_jam_host),
    createdAt: asEpoch(row.created_at),
    // The onboarding gate reads this through sessionUser(); dropping it here
    // made every Postgres user look unclaimed (spec §3.3).
    usernameClaimedAt: asEpochOrNull(row.username_claimed_at),
    emailVerifiedAt: asEpochOrNull(row.email_verified_at),
  };
}

export function mapProject(row: Record<string, unknown>): Project {
  return {
    betaFree: row.beta_free === true,
    id: asText(row.id, 'id'),
    organizationId: asTextOrNull(row.organization_id, 'organizationId'),
    ownerUserId: asText(row.owner_user_id, 'ownerUserId'),
    slug: asText(row.slug, 'slug'),
    name: asText(row.name, 'name'),
    tagline: asText(row.tagline, 'tagline'),
    descriptionMarkdown: asText(row.description_markdown, 'descriptionMarkdown'),
    visibility: asVisibility(asText(row.visibility, 'visibility')),
    kind: asKind(asText(row.kind, 'kind')),
    status: asStatus(asText(row.status, 'status')),
    licenseSpdx: asTextOrNull(row.license_spdx, 'licenseSpdx'),
    coverObjectKey: asTextOrNull(row.cover_object_key, 'coverObjectKey'),
    category: asText(row.category, 'category'),
    createdAt: asEpoch(row.created_at),
    archivedAt: asEpochOrNull(row.archived_at),
  };
}

export function mapOrganization(row: Record<string, unknown>): Organization {
  return {
    id: asText(row.id, 'id'),
    slug: asText(row.slug, 'slug'),
    name: asText(row.name, 'name'),
    description: row.description == null ? '' : asText(row.description, 'description'),
    websiteUrl: row.website_url == null ? null : asText(row.website_url, 'websiteUrl'),
    billingAccountId: asText(row.billing_account_id, 'billingAccountId'),
    createdAt: asEpoch(row.created_at),
  };
}

export function mapProjectMember(row: Record<string, unknown>): ProjectMember {
  return {
    projectId: asText(row.project_id, 'projectId'),
    userId: asText(row.user_id, 'userId'),
    role: asProjectRole(asText(row.role, 'role')),
    sponsored: asBoolean(row.sponsored),
    createdAt: asEpoch(row.created_at),
  };
}

export function mapInvite(row: Record<string, unknown>): Omit<ProjectInvite, 'token'> {
  return {
    id: asText(row.id, 'id'),
    projectId: asText(row.project_id, 'projectId'),
    email: asText(row.email, 'email'),
    role: asProjectRole(asText(row.role, 'role')),
    createdAt: asEpoch(row.created_at),
  };
}

export function mapGrant(row: Record<string, unknown>): EntitlementGrant {
  return {
    id: asText(row.id, 'id'),
    source: asGrantSource(asText(row.source, 'source')),
    planKey: asPlanKey(asText(row.plan_key, 'planKey')),
    key: asText(row.key, 'key'),
    value: asGrantValue(row.value),
    subjectType: asSubjectType(asText(row.subject_type, 'subjectType')),
    subjectId: asText(row.subject_id, 'subjectId'),
    startsAt: asEpoch(row.starts_at),
    expiresAt: asEpochOrNull(row.expires_at),
    priority: asEpoch(row.priority),
  };
}

export function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code: unknown }).code === '23505'
  );
}

export async function setActor(tx: PoolClient, userId: string | null): Promise<void> {
  await tx.query('SELECT set_config($1, $2, true)', ['app.user_id', userId ?? '']);
}

export async function findUser(tx: PoolClient, userId: string): Promise<User | null> {
  const result = await tx.query('SELECT * FROM lookup_user_for_actor($1, false)', [userId]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  return row ? mapUser(row) : null;
}

export async function loadUser(
  tx: PoolClient,
  userId: string,
  options?: { forUpdate?: boolean },
): Promise<User> {
  const result = await tx.query('SELECT * FROM lookup_user_for_actor($1, $2)', [
    userId,
    options?.forUpdate === true,
  ]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  if (!row) throw new DomainError('NOT_FOUND', 'User not found');
  return mapUser(row);
}

/** Only columns returned by the existing public profile lookup are used for member links. */
export async function loadPublicProfileSummaries(
  tx: PoolClient,
  ids: string[],
): Promise<Map<string, { displayName: string; username: string | null }>> {
  const profiles = new Map<string, { displayName: string; username: string | null }>();
  if (ids.length === 0) return profiles;
  const result = await tx.query<{ id: string; display_name: string; username: string | null }>(
    'SELECT id, username, display_name FROM lookup_public_profiles($1::text[])',
    [ids],
  );
  for (const row of result.rows) {
    profiles.set(row.id, { displayName: row.display_name, username: row.username || null });
  }
  return profiles;
}

export async function loadPublicProfiles(
  tx: PoolClient,
  ids: string[],
): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  if (ids.length === 0) return names;
  const result = await tx.query<{ id: string; display_name: string }>(
    'SELECT id, display_name FROM lookup_public_profiles($1::text[])',
    [ids],
  );
  for (const row of result.rows) names.set(row.id, row.display_name);
  return names;
}

export async function lookupUserByEmail(tx: PoolClient, email: string): Promise<User | null> {
  const result = await tx.query('SELECT * FROM lookup_user_by_email($1)', [email]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  return row ? mapUser(row) : null;
}

/** Login-only DEFINER. Raises if `app.user_id` is set; used by signIn. */
export async function lookupPasswordHashForLogin(
  tx: PoolClient,
  email: string,
): Promise<string | null> {
  const result = await tx.query<{ lookup_password_hash_for_login: string | null }>(
    'SELECT lookup_password_hash_for_login($1)',
    [email],
  );
  const hash = result.rows[0]?.lookup_password_hash_for_login;
  return typeof hash === 'string' ? hash : null;
}

/**
 * Locks the user row and reports whether the hash still matches.
 *
 * Paired with lookupPasswordHashForLogin: verify against the unlocked read, then call
 * this before issuing, so a claim transfer that commits during verification is refused
 * rather than overtaken. Returns a boolean rather than the hash on purpose — see 0021.
 */
export async function lockUserLogin(
  tx: PoolClient,
  userId: string,
  expectedHash: string | null,
): Promise<boolean> {
  const result = await tx.query<{ lock_user_login: boolean }>(
    'SELECT lock_user_login($1, $2) AS lock_user_login',
    [userId, expectedHash],
  );
  return result.rows[0]?.lock_user_login === true;
}

export async function lookupSessionUser(
  tx: PoolClient,
  token: string,
  at = now(),
): Promise<User | null> {
  const result = await tx.query('SELECT * FROM lookup_session_user($1, $2)', [token, at]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  return row ? mapUser(row) : null;
}

/** Hidden-but-existing DEFINER row: id + visibility/status, private columns NULL. */
export function isVisibilityStub(row: Record<string, unknown>): boolean {
  return row.name == null || row.owner_user_id == null;
}

export function mapProjectOrStub(row: Record<string, unknown>): Project {
  if (!isVisibilityStub(row)) return mapProject(row);
  return {
    id: asText(row.id, 'id'),
    organizationId: null,
    ownerUserId: '',
    slug: typeof row.slug === 'string' ? row.slug : '',
    name: '',
    tagline: '',
    descriptionMarkdown: '',
    visibility: asVisibility(asText(row.visibility, 'visibility')),
    kind: 'OPEN_SOURCE',
    status: asStatus(typeof row.status === 'string' ? row.status : 'ACTIVE'),
    licenseSpdx: null,
    coverObjectKey: null,
    category: 'tools',
    createdAt: 0,
    archivedAt: null,
  };
}

export async function currentActorId(tx: PoolClient): Promise<string | null> {
  const result = await tx.query<{ current_app_user: string | null }>('SELECT current_app_user()');
  return result.rows[0]?.current_app_user ?? null;
}

export async function assertChildVisibleByGuc(tx: PoolClient, projectId: string): Promise<void> {
  const project = await loadProjectById(tx, projectId);
  await requireViewPg(tx, await currentActorId(tx), project);
}

export async function loadProjectById(tx: PoolClient, projectId: string): Promise<Project> {
  const result = await tx.query('SELECT * FROM lookup_project_by_id($1)', [projectId]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  if (!row) throw new DomainError('NOT_FOUND', 'Project not found');
  return mapProjectOrStub(row);
}

export async function loadProjectBySlug(tx: PoolClient, slug: string): Promise<Project> {
  const result = await tx.query('SELECT * FROM lookup_project_by_slug($1)', [slug]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  if (!row) throw new DomainError('NOT_FOUND', 'Project not found');
  return mapProjectOrStub(row);
}

export async function findOrganizationById(
  tx: PoolClient,
  orgId: string,
): Promise<Organization | null> {
  const result = await tx.query('SELECT * FROM lookup_organization_by_id($1)', [orgId]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  return row ? mapOrganization(row) : null;
}

export async function findOrganizationBySlug(
  tx: PoolClient,
  slug: string,
): Promise<Organization | null> {
  const result = await tx.query('SELECT * FROM lookup_organization_by_slug($1)', [slug]);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  return row ? mapOrganization(row) : null;
}

export async function viewerPg(tx: PoolClient, userId: string | null): Promise<ViewerContext> {
  const user = userId ? await findUser(tx, userId) : null;
  return { userId, isPlatformAdmin: user?.isPlatformAdmin === true };
}

export async function projectAccessFor(
  tx: PoolClient,
  project: Project,
): Promise<ProjectAccessInput> {
  const members = await tx.query<{ user_id: string }>(
    'SELECT user_id FROM project_members WHERE project_id = $1',
    [project.id],
  );
  // The DEFINER helper performs the email match without exposing invite or user
  // mailbox columns to the caller.
  const inviteeUserIds = new Set<string>();
  const actorId = await currentActorId(tx);
  if (actorId) {
    const matching = await tx.query<{ has_matching_project_invite: boolean }>(
      'SELECT has_matching_project_invite($1, $2)',
      [project.id, 'MEMBER'],
    );
    if (matching.rows[0]?.has_matching_project_invite === true) inviteeUserIds.add(actorId);
  }
  return {
    visibility: project.visibility,
    status: project.status,
    ownerUserId: project.ownerUserId,
    organizationId: project.organizationId,
    memberUserIds: new Set(members.rows.map((row) => row.user_id)),
    inviteeUserIds,
  };
}

export async function requireViewPg(
  tx: PoolClient,
  userId: string | null,
  project: Project,
): Promise<void> {
  assertCanViewProject(await projectAccessFor(tx, project), await viewerPg(tx, userId));
}

export async function loadVisibleProjectById(
  tx: PoolClient,
  projectId: string,
  userId: string | null,
): Promise<Project> {
  const project = await loadProjectById(tx, projectId);
  await requireViewPg(tx, userId, project);
  return project;
}

export async function loadVisibleProjectBySlug(
  tx: PoolClient,
  slug: string,
  userId: string | null,
): Promise<Project> {
  const project = await loadProjectBySlug(tx, slug);
  await requireViewPg(tx, userId, project);
  return project;
}

export async function findProjectMember(
  tx: PoolClient,
  projectId: string,
  userId: string,
): Promise<ProjectMember | null> {
  const result = await tx.query(
    'SELECT * FROM project_members WHERE project_id = $1 AND user_id = $2',
    [projectId, userId],
  );
  const row = result.rows[0] as Record<string, unknown> | undefined;
  return row ? mapProjectMember(row) : null;
}

export async function findOrgMemberRole(
  tx: PoolClient,
  organizationId: string,
  userId: string,
): Promise<OrgRole | null> {
  const result = await tx.query<{ role: string }>(
    'SELECT role FROM org_members WHERE organization_id = $1 AND user_id = $2',
    [organizationId, userId],
  );
  const role = result.rows[0]?.role;
  return role ? asOrgRole(role) : null;
}

/** Exact parity with in-memory `MultiplayerApp.capabilitiesFor`. */
export async function projectOrgCapabilitiesPg(
  tx: PoolClient,
  userId: string,
  project: Project,
): Promise<Set<Capability>> {
  const sets: Array<ReadonlySet<Capability>> = [];
  const member = await findProjectMember(tx, project.id, userId);
  if (member) sets.push(capabilitiesForProjectRole(member.role));
  if (project.organizationId) {
    const orgRole = await findOrgMemberRole(tx, project.organizationId, userId);
    if (orgRole) sets.push(capabilitiesForOrgRole(orgRole));
  }
  return unionCapabilities(...sets);
}

export async function platformCapabilitiesPg(
  tx: PoolClient,
  userId: string,
): Promise<Set<Capability>> {
  const user = await loadUser(tx, userId);
  const caps = new Set<Capability>();
  if (user.isPlatformAdmin) {
    for (const capability of CAPABILITIES) caps.add(capability);
  }
  if (user.isJamHost) {
    caps.add('jam.host');
  }
  return caps;
}

/**
 * Project + org role caps, plus isPlatformAdmin (all caps) and isJamHost (jam.host).
 * Includes treasury.manage / plan.apply / jam.host from those sources.
 */
export async function capabilitiesForPg(
  tx: PoolClient,
  userId: string,
  project: Project,
): Promise<Set<Capability>> {
  return unionCapabilities(
    await projectOrgCapabilitiesPg(tx, userId, project),
    await platformCapabilitiesPg(tx, userId),
  );
}

/**
 * Project mutations: project + org caps only — matches in-memory
 * `MultiplayerApp.requireCap(userId, project, cap)`. Platform-admin
 * caps belong on the no-project `requireCap` / `platformCapabilitiesPg` path.
 */
export async function requireCapPg(
  tx: PoolClient,
  userId: string,
  projectId: string,
  cap: Capability,
): Promise<void> {
  const project = await loadProjectById(tx, projectId);
  await requireViewPg(tx, userId, project);
  assertCapability(await projectOrgCapabilitiesPg(tx, userId, project), cap);
}

export async function loadEntitlementGrants(
  tx: PoolClient,
  subjectType: EntitlementGrant['subjectType'],
  subjectId: string,
): Promise<EntitlementGrant[]> {
  const result = await tx.query('SELECT * FROM load_entitlement_grants($1, $2)', [
    subjectType,
    subjectId,
  ]);
  return (result.rows as Record<string, unknown>[]).map(mapGrant);
}

export async function userEntitlementsPg(
  tx: PoolClient,
  userId: string,
  at = now(),
): Promise<EffectiveEntitlements> {
  return resolveEffectiveEntitlements(await loadEntitlementGrants(tx, 'user', userId), at);
}

export async function projectEntitlementsPg(
  tx: PoolClient,
  projectId: string,
  at = now(),
): Promise<EffectiveEntitlements> {
  const project = await loadProjectById(tx, projectId);
  const projectGrants = await loadEntitlementGrants(tx, 'project', projectId);
  const orgGrants = project.organizationId
    ? await loadEntitlementGrants(tx, 'organization', project.organizationId)
    : [];
  const liveJam = await hasLiveJam(tx, projectId, at);
  const grants = [...projectGrants, ...orgGrants].filter((grant) => {
    if (grant.source === 'build_jam' && !liveJam) return false;
    return true;
  });
  return resolveEffectiveEntitlements(grants, at);
}

async function hasLiveJam(tx: PoolClient, projectId: string, at: number): Promise<boolean> {
  const result = await tx.query(
    `SELECT 1
     FROM jam_teams t
     JOIN jams j ON j.id = t.jam_id
     WHERE t.project_id = $1
       AND j.starts_at <= $2
       AND j.ends_at >= $2
     LIMIT 1`,
    [projectId, at],
  );
  return (result.rowCount ?? 0) > 0;
}

export async function canViewOrganizationPg(
  tx: PoolClient,
  orgId: string,
  userId: string | null,
): Promise<boolean> {
  const viewer = await viewerPg(tx, userId);
  if (viewer.isPlatformAdmin) return true;
  if (userId) {
    const orgRole = await findOrgMemberRole(tx, orgId, userId);
    if (orgRole) return true;
  }
  const projects = await tx.query('SELECT * FROM projects WHERE organization_id = $1', [orgId]);
  for (const raw of projects.rows as Record<string, unknown>[]) {
    const project = mapProject(raw);
    if (canViewProject(await projectAccessFor(tx, project), viewer)) return true;
  }
  return false;
}

export async function countOwnedActiveProjects(tx: PoolClient, userId: string): Promise<number> {
  const result = await tx.query<{ count_owned_active_projects: number | string }>(
    'SELECT count_owned_active_projects($1)',
    [userId],
  );
  return asEpoch(result.rows[0]?.count_owned_active_projects ?? 0);
}

export async function externalUnsponsoredBuilderCountPg(
  tx: PoolClient,
  _userId: string,
): Promise<number> {
  const result = await tx.query<{ external_unsponsored_builder_count_self: number | string }>(
    'SELECT external_unsponsored_builder_count_self()',
  );
  return asEpoch(result.rows[0]?.external_unsponsored_builder_count_self ?? 0);
}

export async function countSponsoredBuilders(tx: PoolClient, projectId: string): Promise<number> {
  const result = await tx.query<{ n: number | string }>(
    `SELECT count(*)::int AS n
     FROM project_members
     WHERE project_id = $1
       AND sponsored = true
       AND role = ANY($2::text[])`,
    [projectId, ACTIVE_BUILDER_ROLES],
  );
  return asEpoch(result.rows[0]?.n ?? 0);
}

/** Plain INSERT — caller must be app_service (withService). */
export async function insertGrantsFromPlan(
  tx: PoolClient,
  input: {
    source: GrantSource;
    planKey: PlanKey;
    subjectType: EntitlementGrant['subjectType'];
    subjectId: string;
    startsAt?: number;
    expiresAt?: number | null;
  },
): Promise<void> {
  const grants = grantFromPlan({
    id: createId('grn'),
    source: input.source,
    planKey: input.planKey,
    subjectType: input.subjectType,
    subjectId: input.subjectId,
    startsAt: input.startsAt ?? 0,
    expiresAt: input.expiresAt ?? null,
  });
  for (const grant of grants) {
    await tx.query(
      `INSERT INTO entitlement_grants (
         id, source, plan_key, key, value, subject_type, subject_id, starts_at, expires_at, priority
       ) SELECT $1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10
       WHERE NOT EXISTS (
         SELECT 1 FROM entitlement_grants
          WHERE source = $2 AND plan_key = $3 AND key = $4
            AND subject_type = $6 AND subject_id = $7
            AND starts_at = $8 AND expires_at IS NOT DISTINCT FROM $9
       )`,
      [
        createId('grn'),
        grant.source,
        grant.planKey,
        grant.key,
        JSON.stringify(grant.value),
        grant.subjectType,
        grant.subjectId,
        grant.startsAt,
        grant.expiresAt,
        grant.priority,
      ],
    );
  }
}

export async function writeAudit(
  tx: PoolClient,
  actorUserId: string | null,
  action: string,
  entityType: string,
  entityId: string,
): Promise<void> {
  await tx.query(
    'SELECT append_audit_log($1, $2, $3, $4, $5)',
    [createId('aud'), actorUserId, action, entityType, entityId],
  );
}

export async function userNumericEntitlementPg(
  tx: PoolClient,
  _userId: string,
  key: string,
  _at = now(),
): Promise<number | null> {
  const result = await tx.query<{ user_numeric_entitlement_self: string | number | null }>(
    'SELECT user_numeric_entitlement_self($1)',
    [key],
  );
  const value = result.rows[0]?.user_numeric_entitlement_self;
  if (value === null || value === undefined) return null;
  return asEpoch(value);
}

export async function writeNotification(
  tx: PoolClient,
  userId: string,
  title: string,
  body: string,
): Promise<void> {
  if (!userId) return;
  await tx.query('SELECT insert_user_notification($1, $2, $3, $4, $5)', [
    createId('ntf'),
    userId,
    title,
    body,
    0,
  ]);
}

export async function requestBuilderAccessPg(
  tx: PoolClient,
  userId: string,
  projectId: string,
): Promise<void> {
  await tx.query('SELECT request_project_builder($1, $2)', [projectId, userId]);
}

export async function notifyPledgeOfferPg(tx: PoolClient, pledgeId: string): Promise<void> {
  await tx.query('SELECT notify_pledge_offer($1)', [pledgeId]);
}
