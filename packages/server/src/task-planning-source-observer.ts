import { githubConnectionAdapterFromEnv, type GitHubConnectionAdapter } from './source-control.js';
import {
  createGitHubSourceObserver,
  createPublicGitHubSourceObserver,
  type PublicGitHubSourceObservationOptions,
  type GitHubSourceObservationOptions,
} from '@multiplayer/github';
import type { ProjectRepositoryConnection } from './models.js';
import type { TaskPlanningEvidenceAdapter } from './task-planning-requirements.js';

/** Fields that bind an observation to the actual saved source connection. */
export function planningConnectionIdentity(
  connection: ProjectRepositoryConnection | null,
): unknown[] | null {
  if (!connection) return null;
  return [
    connection.id,
    connection.projectId,
    connection.provider,
    connection.installationId,
    connection.providerRepositoryId,
    connection.repositoryNodeId,
    connection.ownerProviderId,
    connection.ownerNodeId,
    connection.ownerLogin,
    connection.name,
    connection.fullName,
    connection.htmlUrl,
    connection.defaultBranch,
    connection.visibility,
  ];
}
interface ObservationBounds {
  cacheTtlMs?: number;
  maxCacheEntries?: number;
  concurrency?: number;
}
type ObserverOptions = GitHubSourceObservationOptions & ObservationBounds;
type PublicObserverOptions = PublicGitHubSourceObservationOptions & ObservationBounds;
/** Host-owned source reads only. Never assesses execution, reviewer model, or QA success. */
export function createGitHubTaskPlanningEvidenceAdapter(
  options: ObserverOptions,
): TaskPlanningEvidenceAdapter {
  return createEvidenceAdapter(options, createGitHubSourceObserver(options));
}
/** Explicit public availability facts bound to the saved connection; never installation permission evidence. */
export function createPublicGitHubTaskPlanningEvidenceAdapter(
  options: PublicObserverOptions = {},
): TaskPlanningEvidenceAdapter {
  return createEvidenceAdapter(options, createPublicGitHubSourceObserver(options));
}
function createEvidenceAdapter(
  options: PublicObserverOptions,
  source: ReturnType<typeof createGitHubSourceObserver>,
): TaskPlanningEvidenceAdapter {
  const now = options.now ?? Date.now;
  const ttl = options.cacheTtlMs ?? 300_000;
  const maxEntries = options.maxCacheEntries ?? 256;
  const concurrency = options.concurrency ?? 4;
  if (
    !Number.isSafeInteger(ttl) ||
    ttl < 1 ||
    ttl > 300_000 ||
    !Number.isSafeInteger(maxEntries) ||
    maxEntries < 1 ||
    maxEntries > 512 ||
    !Number.isSafeInteger(concurrency) ||
    concurrency < 1 ||
    concurrency > 8
  )
    throw new Error('Invalid source observation bounds');
  const cache = new Map<string, { value: unknown; expiresAt: number }>();
  const pending = new Map<string, Promise<unknown>>();
  const queue: Array<() => void> = [];
  let active = 0;
  async function bounded<T>(read: () => Promise<T>): Promise<T | null> {
    if (active >= concurrency) {
      if (queue.length >= 64) return null;
      await new Promise<void>((resolve) => {
        queue.push(resolve);
      });
    } else active++;
    try {
      return await read();
    } finally {
      const next = queue.shift();
      if (next) next();
      else active--;
    }
  }
  async function observed<T extends { observedAt: number }>(
    key: string,
    read: () => Promise<T | null>,
  ): Promise<T | null> {
    const found = cache.get(key);
    if (found && found.expiresAt > now()) {
      cache.delete(key);
      cache.set(key, found);
      return structuredClone(found.value) as T;
    }
    if (found) cache.delete(key);
    const inFlight = pending.get(key);
    if (inFlight) return structuredClone(await inFlight) as T | null;
    if (pending.size >= maxEntries) return null;
    const promise = bounded(read)
      .then((value) => {
        if (value !== null) {
          cache.set(key, { value: structuredClone(value), expiresAt: value.observedAt + ttl });
          while (cache.size > maxEntries) cache.delete(cache.keys().next().value!);
        }
        return value;
      })
      .catch(() => null)
      .finally(() => {
        pending.delete(key);
      });
    pending.set(key, promise);
    return structuredClone(await promise);
  }
  return {
    async observe(projectId, requirements, savedConnection) {
      const connection = savedConnection ? structuredClone(savedConnection) : null;
      const repo = requirements.repository;
      const repository =
        connection &&
        connection.projectId === projectId &&
        connection.id === repo?.connectionId &&
        connection.provider === 'github' &&
        connection.visibility === 'PUBLIC' &&
        repo.baseBranch &&
        repo.baseSha
          ? observed(
              JSON.stringify([
                'repository',
                planningConnectionIdentity(connection),
                repo.baseBranch,
                repo.baseSha.toLowerCase(),
              ]),
              () =>
                source.repository(
                  {
                    installationId: connection.installationId,
                    repositoryId: connection.providerRepositoryId,
                    repositoryNodeId: connection.repositoryNodeId,
                    ownerId: connection.ownerProviderId,
                    ownerNodeId: connection.ownerNodeId,
                    ownerLogin: connection.ownerLogin,
                    name: connection.name,
                    fullName: connection.fullName,
                    htmlUrl: connection.htmlUrl,
                  },
                  repo.baseBranch!,
                  repo.baseSha!,
                ),
            )
          : Promise.resolve(null);
      const skills = requirements.requiredSkills.map(
        ({ repositoryUrl, commitSha, path, downloadUrl }) => {
          const skill = { repositoryUrl, commitSha, path, downloadUrl };
          return observed(
            JSON.stringify(['skill', repositoryUrl, commitSha, path, downloadUrl]),
            () => source.skill(skill),
          );
        },
      );
      const [observedRepository, observedSkills] = await Promise.all([
        repository,
        Promise.all(skills),
      ]);
      return {
        repository:
          observedRepository && connection
            ? {
                projectId,
                connectionId: connection.id,
                visibility: 'PUBLIC',
                ...observedRepository,
              }
            : null,
        skills: observedSkills.filter((skill) => skill !== null),
      };
    },
  };
}

/** Reuse the runtime's configured App connection; no new credential or environment setting. */
export function taskPlanningEvidenceAdapterFromEnv(
  env: NodeJS.Dict<string> = process.env,
  connection: GitHubConnectionAdapter = githubConnectionAdapterFromEnv(env),
): TaskPlanningEvidenceAdapter | undefined {
  return connection.mode === 'live'
    ? createGitHubTaskPlanningEvidenceAdapter({ appClient: connection.appClient })
    : undefined;
}
