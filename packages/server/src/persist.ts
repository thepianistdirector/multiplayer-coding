import {
  registerTaskPublicationPersistence,
  withSerializedFilePersistence,
} from './task-publication-file-persistence.js';
import { randomUUID } from 'node:crypto';
import { renameSync } from 'node:fs';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { hashPassword, MultiplayerApp } from './app.js';
import { hashToken } from './auth/tokens.js';
import {
  emptyDatabase,
  hydrateDatabase,
  type AppDatabase,
  type PersistedDatabase,
} from './models.js';
import { seedApp } from './seed.js';

type PersistableOAuthState =
  AppDatabase['oauthStates'][number] | PersistedDatabase['oauthStates'][number];

function durableOAuthState(state: PersistableOAuthState) {
  return {
    id: state.id,
    stateHash: state.stateHash,
    provider: state.provider,
    purpose: state.purpose,
    sessionId: state.sessionId,
    redirectTo: state.redirectTo,
    codeVerifier: state.codeVerifier,
    createdAt: state.createdAt,
    expiresAt: state.expiresAt,
    consumedAt: state.consumedAt,
    claimHash: state.claimHash ?? null,
    claimExpiresAt: state.claimExpiresAt ?? null,
    stagedProviderUserId: state.stagedProviderUserId ?? null,
    stagedLogin: state.stagedLogin ?? null,
    stagedEmail: state.stagedEmail ?? null,
    stagedDisplayName: state.stagedDisplayName ?? null,
    stagedAt: state.stagedAt ?? null,
    completionExpiresAt: state.completionExpiresAt ?? null,
  };
}

async function atomicWrite(
  file: string,
  contents: string,
  finalCommit?: () => void,
  beforeCommit?: () => void,
): Promise<void> {
  const temporary = path.join(
    path.dirname(file),
    `.${path.basename(file)}.${process.pid}.${randomUUID()}.tmp`,
  );
  try {
    await writeFile(temporary, contents, { flag: 'wx' });
    if (beforeCommit) {
      // Needs opt in: current-state validation, durable replacement and memory
      // commit share one JS phase; no mutation can interleave at an await.
      beforeCommit();
      renameSync(temporary, file);
      finalCommit?.();
    } else {
      await rename(temporary, file);
    }
  } catch (error) {
    await unlink(temporary).catch((cleanupError: unknown) => {
      if ((cleanupError as NodeJS.ErrnoException).code !== 'ENOENT') throw cleanupError;
    });
    throw error;
  }
}

function hasNoncanonicalOAuthState(
  persisted: Partial<PersistedDatabase>,
  hydrated: AppDatabase,
): boolean {
  if (persisted.oauthStates == null) return false;
  if (!Array.isArray(persisted.oauthStates)) return true;
  if (persisted.oauthStates.length !== hydrated.oauthStates.length) return true;
  return persisted.oauthStates.some((state, index) => {
    if (typeof state !== 'object' || state === null) return true;
    const canonical = durableOAuthState(hydrated.oauthStates[index]!);
    const raw = state as unknown as Record<string, unknown>;
    const canonicalRecord = canonical as Record<string, unknown>;
    const rawKeys = Object.keys(raw).sort();
    const canonicalKeys = Object.keys(canonicalRecord).sort();
    return (
      rawKeys.length !== canonicalKeys.length ||
      rawKeys.some((key, keyIndex) => key !== canonicalKeys[keyIndex]) ||
      canonicalKeys.some((key) => !Object.is(raw[key], canonicalRecord[key]))
    );
  });
}

export async function persistDatabase(
  db: AppDatabase | PersistedDatabase,
  file: string,
  afterPersist?: () => void,
  beforeCommit?: () => void,
): Promise<void> {
  return withSerializedFilePersistence(file, async () => {
    await mkdir(path.dirname(file), { recursive: true });
    const durable = {
      ...db,
      tasks: db.tasks.map((task) => ({
        ...task,
        claim: task.claim ?? null,
        modelRequirement: task.modelRequirement ?? null,
        supersession: task.supersession ?? null,
      })),
      oauthStates: db.oauthStates.map(durableOAuthState),
      projectInvites: db.projectInvites.map((invite) => {
        const legacy = invite as typeof invite & { token?: string; tokenHash?: string };
        const { token, ...stored } = legacy;
        let tokenHash = legacy.tokenHash;
        if (!tokenHash) {
          if (typeof token !== 'string' || token.length === 0) {
            throw new Error('Project invite is missing its token hash');
          }
          tokenHash = hashToken(token);
        }
        return {
          ...stored,
          tokenHash,
        };
      }),
    };
    await atomicWrite(file, JSON.stringify(durable, null, 2), afterPersist, beforeCommit);
    if (!beforeCommit) afterPersist?.();
  });
}

export function migrateLegacyPasswordHashes(db: AppDatabase): boolean {
  let changed = false;
  for (const user of db.users) {
    if (user.passwordHash.startsWith('local:')) {
      user.passwordHash = hashPassword(user.passwordHash.slice('local:'.length));
      changed = true;
    }
  }
  return changed;
}

export async function loadDatabase(file: string): Promise<AppDatabase> {
  const raw = await readFile(file, 'utf8');
  // hydrateDatabase defaults missing Wave-2 arrays/fields (usernameClaimedAt, session
  // revocation columns, invite expiry, oauth/refresh/join collections).
  const parsed = JSON.parse(raw) as Partial<PersistedDatabase>;
  const persistedInvites = (
    parsed as unknown as {
      projectInvites?: Array<{ token?: unknown; tokenHash?: unknown }>;
    }
  ).projectInvites;
  const hadLegacyInviteBearer =
    persistedInvites?.some(
      (invite) =>
        typeof invite.token === 'string' &&
        invite.token.length > 0 &&
        !(typeof invite.tokenHash === 'string' && /^[0-9a-f]{64}$/.test(invite.tokenHash)),
    ) === true;
  const db = hydrateDatabase(parsed);
  const hadNoncanonicalOAuthState = hasNoncanonicalOAuthState(parsed, db);
  if (migrateLegacyPasswordHashes(db) || hadLegacyInviteBearer || hadNoncanonicalOAuthState) {
    await persistDatabase(db, file);
  }
  return db;
}

function attachPublicationFilePersistence(app: MultiplayerApp, file: string): MultiplayerApp {
  registerTaskPublicationPersistence(app, (snapshot, commit, beforeCommit) =>
    persistDatabase(snapshot, file, commit, beforeCommit),
  );
  return app;
}

export async function createFileBackedApp(file: string): Promise<MultiplayerApp> {
  try {
    const db = await loadDatabase(file);
    return attachPublicationFilePersistence(new MultiplayerApp(db), file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    const app = await seedApp();
    await persistDatabase(app.db, file);
    return attachPublicationFilePersistence(app, file);
  }
}

export { emptyDatabase };
