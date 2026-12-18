import { DomainError } from '@multiplayer/domain';
import type { GitHubIssue, GitHubRepositoryFacts } from '@multiplayer/github';
import { hashToken, randomToken } from '../auth/tokens.js';
import { createId, now } from '../ids.js';
import type {
  GitHubRepositoryCandidateRecord,
  ProjectRepositoryConnection,
  SourceControlIdentityRecord,
} from '../models.js';
import {
  GITHUB_CONNECTION_TTL_MS,
  GITHUB_REPOSITORY_CANDIDATE_TTL_MS,
  exchangeGitHubConnection,
  requireLiveGitHubConnectionAdapter,
  isPersonallyOwnedRepository,
  REPOSITORY_NOT_ADMINISTERED,
  requireRepositoryAdmin,
  assertRepositoryVisibilityCompatible,
  normalizeRepositoryFirstCreationIntent,
  sameRepositoryFirstCreationIntent,
  latestGitHubRepositoryCandidates,
  type GitHubConnectionCompletion,
  type GitHubConnectionPurpose,
  type RepositoryIssue,
} from '../source-control.js';
import type { CreateProjectFields } from '../project-create.js';
import { createProjectInTransaction } from './identity.js';
import { attachProjectMedia } from './project-media.js';
import {
  asEpoch,
  loadProjectById,
  loadProjectBySlug,
  requireCapPg,
  requireViewPg,
} from './authz.js';
import type { PgContext, PoolClient } from './client.js';
import { withActor, withService } from './client.js';

function requiredText(value: unknown, field: string): string {
  if (typeof value !== 'string' || value === '') {
    throw new DomainError('INVALID_STATE', `Invalid ${field}`);
  }
  return value;
}

function positiveInteger(value: unknown, field: string): number {
  const parsed = typeof value === 'bigint' ? Number(value) : Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new DomainError('INVALID_STATE', `Invalid ${field}`);
  }
  return parsed;
}

function permissions(value: unknown): GitHubRepositoryCandidateRecord['permissions'] {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new DomainError('INVALID_STATE', 'Invalid repository permissions');
  }
  const result: NonNullable<GitHubRepositoryCandidateRecord['permissions']> = {};
  for (const key of ['admin', 'maintain', 'push', 'pull'] as const) {
    const permission = (value as Record<string, unknown>)[key];
    if (permission === undefined) continue;
    if (typeof permission !== 'boolean') {
      throw new DomainError('INVALID_STATE', 'Invalid repository permissions');
    }
    result[key] = permission;
  }
  return result;
}

function identityRow(row: Record<string, unknown>): SourceControlIdentityRecord {
  return {
    id: requiredText(row.id, 'source control identity id'),
    userId: requiredText(row.user_id, 'source control identity user'),
    provider: 'github',
    providerUserId: requiredText(row.provider_user_id, 'source control provider user'),
    providerNodeId: requiredText(row.provider_node_id, 'source control provider node'),
    login: requiredText(row.login, 'source control login'),
    createdAt: asEpoch(row.created_at),
    refreshedAt: asEpoch(row.refreshed_at),
  };
}

function candidateRow(row: Record<string, unknown>): GitHubRepositoryCandidateRecord {
  return {
    id: requiredText(row.id, 'candidate id'),
    connectionId: requiredText(row.connection_id, 'connection id'),
    userId: requiredText(row.user_id, 'candidate user'),
    projectId: row.project_id === null ? null : requiredText(row.project_id, 'candidate project'),
    installationId: positiveInteger(row.installation_id, 'installation id'),
    installationAccountId: positiveInteger(
      row.installation_account_id,
      'installation account id',
    ),
    installationAccountNodeId: requiredText(
      row.installation_account_node_id,
      'installation account node id',
    ),
    installationAccountLogin: requiredText(
      row.installation_account_login,
      'installation account login',
    ),
    repositoryId: positiveInteger(row.repository_id, 'repository id'),
    repositoryNodeId: requiredText(row.repository_node_id, 'repository node id'),
    name: requiredText(row.name, 'repository name'),
    fullName: requiredText(row.full_name, 'repository full name'),
    ownerId: positiveInteger(row.owner_id, 'repository owner id'),
    ownerNodeId: requiredText(row.owner_node_id, 'repository owner node id'),
    ownerLogin: requiredText(row.owner_login, 'repository owner login'),
    htmlUrl: requiredText(row.html_url, 'repository URL'),
    defaultBranch: requiredText(row.default_branch, 'repository default branch'),
    visibility:
      row.visibility === 'PUBLIC' || row.visibility === 'PRIVATE'
        ? row.visibility
        : (() => { throw new DomainError('INVALID_STATE', 'Invalid repository visibility'); })(),
    permissions: permissions(row.permissions),
    expiresAt: asEpoch(row.expires_at),
    createdProjectId: nullableText(row.created_project_id, 'created project id'),
    creationInput:
      row.creation_input === null || row.creation_input === undefined
        ? null
        : typeof row.creation_input === 'object' && !Array.isArray(row.creation_input)
          ? structuredClone(row.creation_input) as NonNullable<GitHubRepositoryCandidateRecord['creationInput']>
          : (() => { throw new DomainError('INVALID_STATE', 'Invalid repository creation input'); })(),
  };
}

function nullableText(value: unknown, field: string): string | null {
  if (value === null || value === undefined) return null;
  return requiredText(value, field);
}

export function connectionRow(row: Record<string, unknown>): ProjectRepositoryConnection {
  if (row.provider !== 'github' || (row.visibility !== 'PUBLIC' && row.visibility !== 'PRIVATE')) {
    throw new DomainError('INVALID_STATE', 'Invalid project repository connection');
  }
  return {
    id: requiredText(row.id, 'repository connection id'),
    projectId: requiredText(row.project_id, 'repository project'),
    provider: 'github',
    installationId: positiveInteger(row.installation_id, 'installation id'),
    providerRepositoryId: requiredText(row.provider_repository_id, 'provider repository id'),
    repositoryNodeId: requiredText(row.repository_node_id, 'repository node id'),
    ownerProviderId: requiredText(row.owner_provider_id, 'repository owner id'),
    ownerNodeId: requiredText(row.owner_node_id, 'repository owner node id'),
    ownerLogin: requiredText(row.owner_login, 'repository owner login'),
    name: requiredText(row.name, 'repository name'),
    fullName: requiredText(row.full_name, 'repository full name'),
    htmlUrl: requiredText(row.html_url, 'repository URL'),
    defaultBranch: requiredText(row.default_branch, 'repository default branch'),
    visibility: row.visibility,
    licenseKey: nullableText(row.license_key, 'license key'),
    licenseName: nullableText(row.license_name, 'license name'),
    licenseSpdx: nullableText(row.license_spdx, 'license SPDX'),
    licenseHtmlUrl: nullableText(row.license_html_url, 'license URL'),
    licensePath: nullableText(row.license_path, 'license path'),
    connectedByUserId: requiredText(row.connected_by_user_id, 'connecting user'),
    createdAt: asEpoch(row.created_at),
    refreshedAt: asEpoch(row.refreshed_at),
  };
}

async function requireUser(tx: PoolClient, actorId: string): Promise<void> {
  const result = await tx.query('SELECT id FROM lookup_user_for_actor($1, false)', [actorId]);
  if ((result.rowCount ?? 0) === 0) throw new DomainError('UNAUTHORIZED', 'Sign in required');
}

function assertStableCandidate(
  candidate: GitHubRepositoryCandidateRecord,
  facts: GitHubRepositoryFacts,
): void {
  const repository = facts.repository;
  if (
    repository.id !== candidate.repositoryId ||
    repository.nodeId !== candidate.repositoryNodeId ||
    repository.fullName !== candidate.fullName ||
    repository.owner.id !== candidate.ownerId ||
    repository.owner.nodeId !== candidate.ownerNodeId
  ) {
    throw new DomainError('CONFLICT', 'GitHub repository identity changed');
  }
}

/** The GitHub account that passed the admin check must still be the linked one when the result is used. */
function assertSameIdentity(identity: SourceControlIdentityRecord | null, verifiedUserId: string): void {
  if (identity?.providerUserId !== verifiedUserId) {
    throw new DomainError('INVALID_INPUT', REPOSITORY_NOT_ADMINISTERED);
  }
}

async function insertRepositoryConnection(
  tx: PoolClient,
  actorId: string,
  projectId: string,
  candidate: GitHubRepositoryCandidateRecord,
  facts: GitHubRepositoryFacts,
  existing?: Record<string, unknown>,
): Promise<ProjectRepositoryConnection> {
  const at = now();
  const id = existing?.id ? String(existing.id) : createId('repo');
  const visibility = facts.repository.private ? 'PRIVATE' : 'PUBLIC';
  // The role can be revoked while GitHub answers, so the guarded save is the check that holds.
  const result = await tx.query(
    `SELECT * FROM public.save_repository_connection_guarded($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)`,
    [
      id,
      projectId,
      facts.repository.name,
      String(facts.repository.id),
      candidate.installationId,
      facts.repository.nodeId,
      String(facts.repository.owner.id),
      facts.repository.owner.nodeId,
      facts.repository.owner.login,
      facts.repository.fullName,
      facts.repository.htmlUrl,
      facts.repository.defaultBranch,
      visibility,
      facts.license?.key ?? null,
      facts.license?.name ?? null,
      facts.license?.spdxId ?? null,
      facts.license?.htmlUrl ?? null,
      facts.license?.path ?? null,
      actorId,
      existing?.created_at ? asEpoch(existing.created_at) : at,
      at,
    ],
  ).catch((error: unknown) => {
    if ((error as { code?: unknown }).code === '42501') {
      throw new DomainError('FORBIDDEN', 'You can no longer connect a repository to this project');
    }
    throw error;
  });
  return connectionRow(result.rows[0] as Record<string, unknown>);
}

async function completedProjectCreation(
  tx: PoolClient,
  actorId: string,
  candidate: GitHubRepositoryCandidateRecord,
  intent: NonNullable<GitHubRepositoryCandidateRecord['creationInput']>,
): Promise<{ project: import('../models.js').Project; repository: ProjectRepositoryConnection } | null> {
  if (!candidate.createdProjectId) return null;
  if (!sameRepositoryFirstCreationIntent(candidate.creationInput, intent)) {
    throw new DomainError('CONFLICT', 'This repository choice was already used for a different project');
  }
  const project = await loadProjectById(tx, candidate.createdProjectId);
  if (project.ownerUserId !== actorId) {
    throw new DomainError('INVALID_STATE', 'The previously created project could not be recovered');
  }
  const repositoryResult = await tx.query(
    `SELECT * FROM public.lookup_repository_connection_guarded($1)`,
    [project.id],
  );
  const row = repositoryResult.rows[0] as Record<string, unknown> | undefined;
  if (!row) throw new DomainError('INVALID_STATE', 'The previously created project could not be recovered');
  return { project, repository: connectionRow(row) };
}

export async function beginGitHubRepositoryConnection(
  ctx: PgContext,
  actorId: string,
  projectSlug?: string | null,
  explicitPurpose?: GitHubConnectionPurpose,
): Promise<{ authorizationUrl: string; expiresAt: number }> {
  const adapter = requireLiveGitHubConnectionAdapter(ctx.adapters.githubConnection);
  const purpose = explicitPurpose ?? (projectSlug ? 'project_connection' : 'identity');
  if (purpose === 'project_connection' && !projectSlug) {
    throw new DomainError('INVALID_INPUT', 'Project connection requires a project');
  }
  if (purpose !== 'project_connection' && projectSlug) {
    throw new DomainError('INVALID_INPUT', 'This GitHub connection purpose cannot target a project');
  }
  const project = await withActor(ctx.pool, actorId, async (tx) => {
    await requireUser(tx, actorId);
    if (!projectSlug) return null;
    const selected = await loadProjectBySlug(tx, projectSlug);
    await requireViewPg(tx, actorId, selected);
    return selected;
  });
  const state = randomToken('ghc');
  const createdAt = now();
  const expiresAt = createdAt + GITHUB_CONNECTION_TTL_MS;
  await withService(ctx.servicePool, actorId, async (tx) => {
    await tx.query(
      `DELETE FROM github_connection_states state
       WHERE state.expires_at <= $1
         AND NOT EXISTS (
           SELECT 1 FROM github_repository_candidates candidate
           WHERE candidate.connection_id = state.id AND candidate.created_project_id IS NOT NULL
         )`,
      [createdAt],
    );
    await tx.query(
      `INSERT INTO github_connection_states
         (id, state_hash, user_id, project_id, purpose, created_at, expires_at, consumed_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NULL)`,
      [createId('ghc'), hashToken(state), actorId, project?.id ?? null, purpose, createdAt, expiresAt],
    );
  });
  return { authorizationUrl: adapter.userClient.authorizationUrl(state), expiresAt };
}

export async function completeGitHubRepositoryConnection(
  ctx: PgContext,
  actorId: string,
  input: { state: string; code: string; signal?: AbortSignal },
): Promise<GitHubConnectionCompletion> {
  const adapter = requireLiveGitHubConnectionAdapter(ctx.adapters.githubConnection);
  const state = await withService(ctx.servicePool, actorId, async (tx) => {
    const result = await tx.query(
      `SELECT * FROM github_connection_states
       WHERE state_hash = $1 AND user_id = $2 AND consumed_at IS NULL AND expires_at > $3`,
      [hashToken(input.state), actorId, now()],
    );
    return result.rows[0] as Record<string, unknown> | undefined;
  });
  if (!state) throw new DomainError('INVALID_INPUT', 'GitHub connection state is invalid or expired');
  const projectId = state.project_id === null ? null : requiredText(state.project_id, 'connection project');
  const purpose = requiredText(state.purpose, 'connection purpose') as GitHubConnectionPurpose;
  const project = projectId
    ? await withActor(ctx.pool, actorId, async (tx) => {
        const selected = await loadProjectById(tx, projectId);
        await requireViewPg(tx, actorId, selected);
        return selected;
      })
    : null;
  const { githubUser, accessible } = await exchangeGitHubConnection(
    adapter,
    input.code,
    purpose !== 'identity',
    input.signal,
  );
  const completedAt = now();
  const expiresAt = completedAt + GITHUB_REPOSITORY_CANDIDATE_TTL_MS;
  const connectionId = requiredText(state.id, 'connection id');
  const identity = await withService(ctx.servicePool, actorId, async (tx) => {
    const consumed = await tx.query(
      `UPDATE github_connection_states SET consumed_at = $1, expires_at = $4
       WHERE id = $2 AND user_id = $3 AND consumed_at IS NULL AND expires_at > $1
       RETURNING id`,
      [completedAt, connectionId, actorId, expiresAt],
    );
    if ((consumed.rowCount ?? 0) !== 1) {
      throw new DomainError('INVALID_INPUT', 'GitHub connection state is invalid or expired');
    }
    const identities = await tx.query(
      `SELECT * FROM source_control_identities
       WHERE provider = 'github' AND (provider_user_id = $1 OR user_id = $2)
       FOR UPDATE`,
      [String(githubUser.id), actorId],
    );
    const claimed = identities.rows.find(
      (row) => String(row.provider_user_id) === String(githubUser.id),
    ) as Record<string, unknown> | undefined;
    if (claimed && requiredText(claimed.user_id, 'identity user') !== actorId) {
      throw new DomainError('CONFLICT', 'GitHub account is already linked');
    }
    const existing = identities.rows.find(
      (row) => String(row.user_id) === actorId,
    ) as Record<string, unknown> | undefined;
    if (existing && requiredText(existing.provider_user_id, 'provider user') !== String(githubUser.id)) {
      throw new DomainError('CONFLICT', 'A different GitHub account is already linked');
    }
    let linked: Record<string, unknown>;
    if (existing) {
      const result = await tx.query(
        `UPDATE source_control_identities
         SET provider_node_id = $1, login = $2, refreshed_at = $3
         WHERE id = $4 RETURNING *`,
        [githubUser.nodeId, githubUser.login, completedAt, existing.id],
      );
      linked = result.rows[0] as Record<string, unknown>;
    } else {
      const result = await tx.query(
        `INSERT INTO source_control_identities
           (id, user_id, provider, provider_user_id, provider_node_id, login, created_at, refreshed_at)
         VALUES ($1, $2, 'github', $3, $4, $5, $6, $6)
         RETURNING *`,
        [
          createId('sci'),
          actorId,
          String(githubUser.id),
          githubUser.nodeId,
          githubUser.login,
          completedAt,
        ],
      );
      linked = result.rows[0] as Record<string, unknown>;
    }
    await tx.query('DELETE FROM github_repository_candidates WHERE connection_id = $1', [
      connectionId,
    ]);
    const seen = new Set<string>();
    for (const item of accessible) {
      const administers = isPersonallyOwnedRepository(item.repository, String(githubUser.id))
        || item.repository.permissions?.admin === true;
      if (!administers || (project?.visibility === 'PUBLIC' && item.repository.private)) continue;
      const key = `${item.installationId}:${item.repository.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      await tx.query(
        `INSERT INTO github_repository_candidates (
           id, connection_id, user_id, project_id, installation_id,
           installation_account_id, installation_account_node_id, installation_account_login,
           repository_id, repository_node_id, name, full_name, owner_id, owner_node_id,
           owner_login, html_url, default_branch, visibility, permissions, expires_at,
           created_project_id, creation_input
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
           $15, $16, $17, $18, $19::jsonb, $20, NULL, NULL
         )`,
        [
          createId('ghr'),
          connectionId,
          actorId,
          project?.id ?? null,
          item.installationId,
          item.installationAccount.id,
          item.installationAccount.nodeId,
          item.installationAccount.login,
          item.repository.id,
          item.repository.nodeId,
          item.repository.name,
          item.repository.fullName,
          item.repository.owner.id,
          item.repository.owner.nodeId,
          item.repository.owner.login,
          item.repository.htmlUrl,
          item.repository.defaultBranch,
          item.repository.private ? 'PRIVATE' : 'PUBLIC',
          item.repository.permissions === null ? null : JSON.stringify(item.repository.permissions),
          expiresAt,
        ],
      );
    }
    return identityRow(linked);
  });
  const candidates = purpose === 'identity'
    ? []
    : await listGitHubRepositoryCandidates(ctx, actorId, project?.slug ?? null);
  return { connectionId, projectSlug: project?.slug ?? null, purpose, identity, candidates, expiresAt };
}

export async function cancelGitHubRepositoryConnection(
  ctx: PgContext,
  actorId: string,
  stateToken: string,
): Promise<{ connectionId: string; projectSlug: string | null; purpose: GitHubConnectionPurpose }> {
  const cancelledAt = now();
  const state = await withService(ctx.servicePool, actorId, async (tx) => {
    const result = await tx.query(
      `UPDATE github_connection_states SET consumed_at = $1
       WHERE state_hash = $2 AND user_id = $3 AND consumed_at IS NULL AND expires_at > $1
       RETURNING *`,
      [cancelledAt, hashToken(stateToken), actorId],
    );
    return result.rows[0] as Record<string, unknown> | undefined;
  });
  if (!state) throw new DomainError('INVALID_INPUT', 'GitHub connection state is invalid or expired');
  const projectId = state.project_id === null ? null : requiredText(state.project_id, 'connection project');
  const project = projectId
    ? await withService(ctx.servicePool, actorId, (tx) => loadProjectById(tx, projectId))
    : null;
  return {
    connectionId: requiredText(state.id, 'connection id'),
    projectSlug: project?.slug ?? null,
    purpose: requiredText(state.purpose, 'connection purpose') as GitHubConnectionPurpose,
  };
}

export async function getSourceControlIdentity(
  ctx: PgContext,
  actorId: string,
): Promise<SourceControlIdentityRecord | null> {
  await withActor(ctx.pool, actorId, (tx) => requireUser(tx, actorId));
  return withService(ctx.servicePool, actorId, async (tx) => {
    const result = await tx.query(
      `SELECT * FROM source_control_identities WHERE user_id = $1 AND provider = 'github'`,
      [actorId],
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    return row ? identityRow(row) : null;
  });
}

export async function listGitHubRepositoryCandidates(
  ctx: PgContext,
  actorId: string,
  projectSlug?: string | null,
): Promise<GitHubRepositoryCandidateRecord[]> {
  const project = projectSlug
    ? await withActor(ctx.pool, actorId, async (tx) => {
        const selected = await loadProjectBySlug(tx, projectSlug);
        await requireViewPg(tx, actorId, selected);
        return selected;
      })
    : null;
  return withService(ctx.servicePool, actorId, async (tx) => {
    const result = await tx.query(
      `SELECT * FROM github_repository_candidates
       WHERE user_id = $1 AND project_id IS NOT DISTINCT FROM $2
         AND created_project_id IS NULL AND expires_at > $3
       ORDER BY full_name, installation_id`,
      [actorId, project?.id ?? null, now()],
    );
    const candidates = latestGitHubRepositoryCandidates((result.rows as Record<string, unknown>[]).map(candidateRow));
    // A new project is never offered a repository that already backs a project, whichever sign-in listed it.
    // A project's own picker keeps them, so it can reconnect its repository to refresh saved facts.
    if (project || candidates.length === 0) return candidates;
    // Read through the service definer, not the actor's view, so a connection the actor can no longer see
    // (a project they have left) still counts.
    const connected = await tx.query<{ provider_repository_id: string }>(
      `SELECT DISTINCT connection.provider_repository_id
       FROM unnest($1::text[]) AS candidate(id),
            LATERAL gauntlet_repository_connections(candidate.id) AS connection`,
      [candidates.map((candidate) => String(candidate.repositoryId))],
    );
    const used = new Set(connected.rows.map((row) => row.provider_repository_id));
    return candidates.filter((candidate) => !used.has(String(candidate.repositoryId)));
  });
}

/** Verify through the installation-scoped App before the browser unlocks details. */
export async function verifyGitHubRepositoryCandidate(
  ctx: PgContext,
  actorId: string,
  candidateId: string,
): Promise<GitHubRepositoryCandidateRecord> {
  const readCandidate = async (tx: PoolClient) => {
    await requireUser(tx, actorId);
    const result = await tx.query(
      `SELECT * FROM github_repository_candidates
       WHERE id = $1 AND user_id = $2 AND created_project_id IS NULL AND expires_at > $3`,
      [candidateId, actorId, now()],
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    if (!row) throw new DomainError('INVALID_INPUT', 'GitHub repository candidate is invalid or expired');
    return candidateRow(row);
  };
  const candidate = await withService(ctx.servicePool, actorId, readCandidate);
  const adapter = requireLiveGitHubConnectionAdapter(ctx.adapters.githubConnection);
  const facts = await adapter.appClient.getRepositoryFacts(
    candidate.installationId, candidate.ownerLogin, candidate.name,
  );
  assertStableCandidate(candidate, facts);
  const adminUserId = await requireRepositoryAdmin(
    adapter.appClient, candidate.installationId, await getSourceControlIdentity(ctx, actorId), facts.repository,
  );
  return withService(ctx.servicePool, actorId, async (tx) => {
    const current = await readCandidate(tx);
    assertStableCandidate(current, facts);
    const identityResult = await tx.query(
      `SELECT * FROM source_control_identities WHERE user_id = $1 AND provider = 'github'`, [actorId],
    );
    const identity = identityResult.rows[0] as Record<string, unknown> | undefined;
    assertSameIdentity(identity ? identityRow(identity) : null, adminUserId);
    if (current.projectId) {
      const project = await loadProjectById(tx, current.projectId);
      await withActor(ctx.pool, actorId, (actorTx) => requireViewPg(actorTx, actorId, project));
      assertRepositoryVisibilityCompatible(project.visibility, facts.repository);
    }
    return {
      ...current,
      defaultBranch: facts.repository.defaultBranch,
      htmlUrl: facts.repository.htmlUrl,
      visibility: facts.repository.private ? 'PRIVATE' : 'PUBLIC',
    };
  });
}

export async function connectGitHubRepository(
  ctx: PgContext,
  actorId: string,
  input: { projectSlug: string; candidateId: string },
): Promise<ProjectRepositoryConnection> {
  const adapter = requireLiveGitHubConnectionAdapter(ctx.adapters.githubConnection);
  const project = await withActor(ctx.pool, actorId, async (tx) => {
    const selected = await loadProjectBySlug(tx, input.projectSlug);
    await requireCapPg(tx, actorId, selected.id, 'repo.connect');
    return selected;
  });
  const candidate = await withService(ctx.servicePool, actorId, async (tx) => {
    const result = await tx.query(
      `SELECT * FROM github_repository_candidates
       WHERE id = $1 AND user_id = $2 AND project_id = $3 AND expires_at > $4`,
      [input.candidateId, actorId, project.id, now()],
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    if (!row) throw new DomainError('INVALID_INPUT', 'GitHub repository candidate is invalid or expired');
    return candidateRow(row);
  });
  const facts = await adapter.appClient.getRepositoryFacts(
    candidate.installationId,
    candidate.ownerLogin,
    candidate.name,
  );
  assertStableCandidate(candidate, facts);
  assertRepositoryVisibilityCompatible(project.visibility, facts.repository);
  const adminUserId = await requireRepositoryAdmin(
    adapter.appClient, candidate.installationId, await getSourceControlIdentity(ctx, actorId), facts.repository,
  );
  return withService(ctx.servicePool, actorId, async (tx) => {
    const current = await loadProjectById(tx, project.id);
    assertRepositoryVisibilityCompatible(current.visibility, facts.repository);
    const lockedCandidate = await tx.query(
      `SELECT * FROM github_repository_candidates
       WHERE id = $1 AND user_id = $2 AND project_id = $3 AND expires_at > $4
       FOR UPDATE`,
      [candidate.id, actorId, current.id, now()],
    );
    const lockedRow = lockedCandidate.rows[0] as Record<string, unknown> | undefined;
    if (!lockedRow) {
      throw new DomainError('INVALID_INPUT', 'GitHub repository candidate is invalid or expired');
    }
    const locked = candidateRow(lockedRow);
    assertStableCandidate(locked, facts);
    const currentIdentityResult = await tx.query(
      `SELECT * FROM source_control_identities
       WHERE user_id = $1 AND provider = 'github' FOR UPDATE`,
      [actorId],
    );
    const currentIdentityRow = currentIdentityResult.rows[0] as Record<string, unknown> | undefined;
    assertSameIdentity(currentIdentityRow ? identityRow(currentIdentityRow) : null, adminUserId);
    const existing = await tx.query(
      `SELECT * FROM public.lookup_repository_connection_guarded($1)`,
      [current.id],
    );
    const connection = await insertRepositoryConnection(
      tx,
      actorId,
      current.id,
      locked,
      facts,
      existing.rows[0] as Record<string, unknown> | undefined,
    );
    const consumed = await tx.query(
      'DELETE FROM github_repository_candidates WHERE id = $1 AND user_id = $2',
      [locked.id, actorId],
    );
    if ((consumed.rowCount ?? 0) !== 1) {
      throw new DomainError('INVALID_INPUT', 'GitHub repository candidate is invalid or expired');
    }
    return connection;
  });
}

export async function createProjectWithRepository(
  ctx: PgContext,
  actorId: string,
  input: {
    project: CreateProjectFields;
    repositoryCandidateId: string;
    orderedMediaIds?: string[];
  },
): Promise<{ project: import('../models.js').Project; repository: ProjectRepositoryConnection }> {
  const intent = normalizeRepositoryFirstCreationIntent(input.project, input.orderedMediaIds);
  const candidate = await withService(ctx.servicePool, actorId, async (tx) => {
    await requireUser(tx, actorId);
    const result = await tx.query(
      `SELECT * FROM github_repository_candidates
       WHERE id = $1 AND user_id = $2 AND project_id IS NULL
         AND (created_project_id IS NOT NULL OR expires_at > $3)`,
      [input.repositoryCandidateId, actorId, now()],
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    if (!row) {
      throw new DomainError('INVALID_INPUT', 'GitHub repository candidate is invalid or expired');
    }
    return candidateRow(row);
  });
  if (candidate.createdProjectId) {
    return withService(ctx.servicePool, actorId, async (tx) => {
      const completed = await completedProjectCreation(tx, actorId, candidate, intent);
      if (!completed) throw new DomainError('INVALID_STATE', 'The previously created project could not be recovered');
      return completed;
    });
  }
  const adapter = requireLiveGitHubConnectionAdapter(ctx.adapters.githubConnection);
  const facts = await adapter.appClient.getRepositoryFacts(
    candidate.installationId,
    candidate.ownerLogin,
    candidate.name,
  );
  assertStableCandidate(candidate, facts);
  assertRepositoryVisibilityCompatible(input.project.visibility, facts.repository);
  const adminUserId = await requireRepositoryAdmin(
    adapter.appClient, candidate.installationId, await getSourceControlIdentity(ctx, actorId), facts.repository,
  );

  return withService(ctx.servicePool, actorId, async (tx) => {
    const lockedResult = await tx.query(
      `SELECT * FROM github_repository_candidates
       WHERE id = $1 AND user_id = $2 AND project_id IS NULL
         AND (created_project_id IS NOT NULL OR expires_at > $3)
       FOR UPDATE`,
      [candidate.id, actorId, now()],
    );
    const lockedRow = lockedResult.rows[0] as Record<string, unknown> | undefined;
    if (!lockedRow) {
      throw new DomainError('INVALID_INPUT', 'GitHub repository candidate is invalid or expired');
    }
    const locked = candidateRow(lockedRow);
    const racedCompletion = await completedProjectCreation(tx, actorId, locked, intent);
    if (racedCompletion) return racedCompletion;
    if (locked.expiresAt <= now()) {
      throw new DomainError('INVALID_INPUT', 'GitHub repository candidate is invalid or expired');
    }
    assertStableCandidate(locked, facts);
    const identityResult = await tx.query(
      `SELECT * FROM source_control_identities
       WHERE user_id = $1 AND provider = 'github' FOR UPDATE`,
      [actorId],
    );
    const currentIdentityRow = identityResult.rows[0] as Record<string, unknown> | undefined;
    assertSameIdentity(currentIdentityRow ? identityRow(currentIdentityRow) : null, adminUserId);
    const project = await createProjectInTransaction(tx, actorId, input.project);
    const repository = await insertRepositoryConnection(tx, actorId, project.id, locked, facts);
    await attachProjectMedia(tx, actorId, project.id, input.orderedMediaIds ?? []);
    const consumed = await tx.query(
      `UPDATE github_repository_candidates
       SET created_project_id = $1, creation_input = $2::jsonb
       WHERE id = $3 AND user_id = $4 AND created_project_id IS NULL`,
      [project.id, JSON.stringify(intent), locked.id, actorId],
    );
    if ((consumed.rowCount ?? 0) !== 1) {
      throw new DomainError('INVALID_INPUT', 'GitHub repository candidate is invalid or expired');
    }
    return { project, repository };
  });
}

/**
 * Demo data only: saves a public repository connection for a seed project without asking GitHub.
 * The guarded save still requires the actor to maintain the project.
 */
export async function createSeedRepositoryConnection(
  ctx: PgContext,
  actorId: string,
  projectId: string,
  repository: { ownerLogin: string; name: string; providerRepositoryId: number },
): Promise<ProjectRepositoryConnection> {
  const at = now();
  const fullName = `${repository.ownerLogin}/${repository.name}`;
  return withService(ctx.servicePool, actorId, async (tx) => {
    const result = await tx.query(
      `SELECT * FROM public.save_repository_connection_guarded($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)`,
      [
        createId('repo'), projectId, repository.name, String(repository.providerRepositoryId), 1,
        `R_seed_${repository.providerRepositoryId}`, '1', 'O_seed', repository.ownerLogin, fullName,
        `https://github.com/${fullName}`, 'main', 'PUBLIC', 'mit', 'MIT License', 'MIT', null, 'LICENSE', actorId, at, at,
      ],
    );
    return connectionRow(result.rows[0] as Record<string, unknown>);
  });
}

export async function getProjectRepositoryConnection(
  ctx: PgContext,
  projectSlug: string,
  viewerId: string | null,
): Promise<ProjectRepositoryConnection | null> {
  return withActor(ctx.pool, viewerId, async (tx) => {
    const project = await loadProjectBySlug(tx, projectSlug);
    await requireViewPg(tx, viewerId, project);
    const result = await tx.query(
      `SELECT * FROM public.lookup_repository_connection_guarded($1)`,
      [project.id],
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    return row ? connectionRow(row) : null;
  });
}

const NOT_PUBLIC = 'Only issues of a public repository can be read';

/**
 * The repository a maintainer may read issues from. Public ones only: a Tanduna maintainer need not
 * have access to the repository on GitHub, and the App's installation does.
 */
async function issueSource(ctx: PgContext, actorId: string, projectSlug: string) {
  const connection = await withActor(ctx.pool, actorId, async (tx) => {
    const project = await loadProjectBySlug(tx, projectSlug);
    await requireViewPg(tx, actorId, project);
    await requireCapPg(tx, actorId, project.id, 'task.create');
    const result = await tx.query(`SELECT * FROM public.lookup_repository_connection_guarded($1)`, [project.id]);
    const row = result.rows[0] as Record<string, unknown> | undefined;
    return row ? connectionRow(row) : null;
  });
  if (!connection) throw new DomainError('INVALID_STATE', 'Connect a GitHub repository to start a quest from an issue');
  if (connection.visibility !== 'PUBLIC') throw new DomainError('INVALID_STATE', NOT_PUBLIC);
  const { appClient } = requireLiveGitHubConnectionAdapter(ctx.adapters.githubConnection);
  const [owner, name] = connection.fullName.split('/') as [string, string];
  return { appClient, repository: [connection.installationId, Number(connection.providerRepositoryId), owner, name] as const };
}

/** GitHub's own errors name tokens and installations; the person only needs to know to try again. */
async function askGitHub<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch {
    throw new DomainError('INVALID_STATE', 'GitHub did not answer. Try again in a moment.');
  }
}

function repositoryIssue(issue: GitHubIssue): RepositoryIssue {
  return { number: issue.number, title: issue.title, body: issue.body, url: issue.htmlUrl };
}

export async function listRepositoryIssues(ctx: PgContext, actorId: string, projectSlug: string): Promise<RepositoryIssue[]> {
  const { appClient, repository } = await issueSource(ctx, actorId, projectSlug);
  const issues = await askGitHub(() => appClient.listPublicIssues(...repository));
  if (!issues) throw new DomainError('INVALID_STATE', NOT_PUBLIC);
  return issues.map(repositoryIssue);
}

export async function getRepositoryIssue(ctx: PgContext, actorId: string, projectSlug: string, number: number): Promise<RepositoryIssue> {
  if (!Number.isSafeInteger(number) || number <= 0) throw new DomainError('INVALID_INPUT', 'An issue number is a positive whole number');
  const { appClient, repository } = await issueSource(ctx, actorId, projectSlug);
  const issue = await askGitHub(() => appClient.getPublicIssue(...repository, number));
  if (!issue) throw new DomainError('NOT_FOUND', `#${number} is not an open issue of this repository`);
  return repositoryIssue(issue);
}
