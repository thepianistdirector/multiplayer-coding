import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { hashPassword, MultiplayerApp } from './app.js';
import { emptyDatabase, hydrateDatabase, type AppDatabase } from './models.js';
import { seedApp } from './seed.js';

export async function persistDatabase(db: AppDatabase, file: string): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(db, null, 2));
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
  const db = hydrateDatabase(JSON.parse(raw) as Partial<AppDatabase>);
  if (migrateLegacyPasswordHashes(db)) {
    await persistDatabase(db, file);
  }
  return db;
}

export async function createFileBackedApp(file: string): Promise<MultiplayerApp> {
  try {
    const db = await loadDatabase(file);
    return new MultiplayerApp(db);
  } catch {
    const app = await seedApp();
    await persistDatabase(app.db, file);
    return app;
  }
}

export { emptyDatabase };
