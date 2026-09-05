import { DomainError } from '@multiplayer/domain';
import { hashToken, randomToken } from '../auth/tokens.js';
import { createId, now } from '../ids.js';
import type {
  GitHubRepositoryCandidateRecord,
  ProjectRepositoryConnection,
  SourceControlIdentityRecord,
} from '../models.js';
import {
  GITHUB_CONNECTION_TTL_MS,
  exchangeGitHubConnection,
  requireLiveGitHubConnectionAdapter,
  isPersonallyOwnedPublicRepository,
  type GitHubConnectionCompletion,
} from '../source-control.js';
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
    projectId: requiredText(row.project_id, 'candidate project'),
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
    permissions: permissions(row.permissions),
    expiresAt: asEpoch(row.expires_at),
  };
}

function nullableText(value: unknown, field: string): string | null {
  if (value === null || value === undefined) return null;
  return requiredText(value, field);
}

function connectionRow(row: Record<string, unknown>): ProjectRepositoryConnection {
  if (row.provider !== 'github' || row.visibility !== 'PUBLIC') {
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
    visibility: 'PUBLIC',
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
  const result = await tx.query('SELECT id FROM users WHERE id = $1', [actorId]);
  if ((result.rowCount ?? 0) === 0) throw new DomainError('UNAUTHORIZED', 'Sign in required');
}

export async function beginGitHubRepositoryConnection(
  ctx: PgContext,
  actorId: string,
  projectSlug?: string | null,
): Promise<{ authorizationUrl: string; expiresAt: number }> {
  const adapter = requireLiveGitHubConnectionAdapter(ctx.adapters.githubConnection);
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
    await tx.query('DELETE FROM github_connection_states WHERE expires_at <= $1', [createdAt]);
    await tx.query(
      `INSERT INTO github_connection_states
         (id, state_hash, user_id, project_id, created_at, expires_at, consumed_at)
       VALUES ($1, $2, $3, $4, $5, $6, NULL)`,
      [createId('ghc'), hashToken(state), actorId, project?.id ?? null, createdAt, expiresAt],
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
    project !== null,
    input.signal,
  );
  const completedAt = now();
  const expiresAt = completedAt + GITHUB_CONNECTION_TTL_MS;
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
      if (!isPersonallyOwnedPublicRepository(item.repository, String(githubUser.id))) continue;
      const key = `${item.installationId}:${item.repository.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      await tx.query(
        `INSERT INTO github_repository_candidates (
           id, connection_id, user_id, project_id, installation_id,
           installation_account_id, installation_account_node_id, installation_account_login,
           repository_id, repository_node_id, name, full_name, owner_id, owner_node_id,
           owner_login, html_url, default_branch, permissions, expires_at
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
           $15, $16, $17, $18::jsonb, $19
         )`,
        [
          createId('ghr'),
          connectionId,
          actorId,
          project!.id,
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
          item.repository.permissions === null ? null : JSON.stringify(item.repository.permissions),
          expiresAt,
        ],
      );
    }
    return identityRow(linked);
  });
  const candidates = project
    ? await listGitHubRepositoryCandidates(ctx, actorId, project.slug)
    : [];
  return { connectionId, projectSlug: project?.slug ?? null, identity, candidates, expiresAt };
}

export async function cancelGitHubRepositoryConnection(
  ctx: PgContext,
  actorId: string,
  stateToken: string,
): Promise<{ connectionId: string; projectSlug: string | null }> {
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
  projectSlug: string,
): Promise<GitHubRepositoryCandidateRecord[]> {
  const project = await withActor(ctx.pool, actorId, async (tx) => {
    const selected = await loadProjectBySlug(tx, projectSlug);
    await requireViewPg(tx, actorId, selected);
    return selected;
  });
  return withService(ctx.servicePool, actorId, async (tx) => {
    const result = await tx.query(
      `SELECT * FROM github_repository_candidates
       WHERE user_id = $1 AND project_id = $2 AND expires_at > $3
       ORDER BY full_name, installation_id`,
      [actorId, project.id, now()],
    );
    return (result.rows as Record<string, unknown>[]).map(candidateRow);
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
  if (
    facts.repository.id !== candidate.repositoryId ||
    facts.repository.nodeId !== candidate.repositoryNodeId ||
    facts.repository.fullName !== candidate.fullName
  ) {
    throw new DomainError('CONFLICT', 'GitHub repository identity changed');
  }
  if (facts.repository.private) {
    throw new DomainError('INVALID_INPUT', 'Only public GitHub repositories can be connected');
  }
  const identity = await getSourceControlIdentity(ctx, actorId);
  if (!identity || !isPersonallyOwnedPublicRepository(facts.repository, identity.providerUserId)) {
    throw new DomainError('INVALID_INPUT', 'Choose a public repository owned by your linked GitHub account. Organization repositories are not supported.');
  }
  return withActor(ctx.pool, actorId, async (tx) => {
    const current = await loadProjectById(tx, project.id);
    await requireCapPg(tx, actorId, current.id, 'repo.connect');
    const existing = await tx.query(
      `SELECT * FROM repositories WHERE project_id = $1 AND provider = 'github' FOR UPDATE`,
      [current.id],
    );
    const at = now();
    const id = existing.rows[0]?.id ? String(existing.rows[0].id) : createId('repo');
    const result = await tx.query(
      `INSERT INTO repositories (
         id, project_id, name, external_id, provider, installation_id,
         provider_repository_id, repository_node_id, owner_provider_id, owner_node_id,
         owner_login, full_name, html_url, default_branch, visibility, license_key,
         license_name, license_spdx, license_html_url, license_path, connected_by_user_id,
         created_at, refreshed_at
       ) VALUES (
         $1, $2, $3, $4, 'github', $5, $4, $6, $7, $8, $9, $10, $11,
         $12, 'PUBLIC', $13, $14, $15, $16, $17, $18, $19, $20
       )
       ON CONFLICT (project_id) WHERE provider IS NOT NULL DO UPDATE SET
         name = EXCLUDED.name,
         external_id = EXCLUDED.external_id,
         provider = EXCLUDED.provider,
         installation_id = EXCLUDED.installation_id,
         provider_repository_id = EXCLUDED.provider_repository_id,
         repository_node_id = EXCLUDED.repository_node_id,
         owner_provider_id = EXCLUDED.owner_provider_id,
         owner_node_id = EXCLUDED.owner_node_id,
         owner_login = EXCLUDED.owner_login,
         full_name = EXCLUDED.full_name,
         html_url = EXCLUDED.html_url,
         default_branch = EXCLUDED.default_branch,
         visibility = EXCLUDED.visibility,
         license_key = EXCLUDED.license_key,
         license_name = EXCLUDED.license_name,
         license_spdx = EXCLUDED.license_spdx,
         license_html_url = EXCLUDED.license_html_url,
         license_path = EXCLUDED.license_path,
         connected_by_user_id = EXCLUDED.connected_by_user_id,
         refreshed_at = EXCLUDED.refreshed_at
       RETURNING *`,
      [
        id,
        current.id,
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
        facts.license?.key ?? null,
        facts.license?.name ?? null,
        facts.license?.spdxId ?? null,
        facts.license?.htmlUrl ?? null,
        facts.license?.path ?? null,
        actorId,
        existing.rows[0]?.created_at ? asEpoch(existing.rows[0].created_at) : at,
        at,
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
      `SELECT * FROM repositories WHERE project_id = $1 AND provider = 'github'`,
      [project.id],
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    return row ? connectionRow(row) : null;
  });
}
