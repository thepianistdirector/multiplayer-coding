import path from 'node:path';
import {
  createFileBackedApp,
  createPgRuntime,
  MultiplayerApp,
  persistDatabase,
  type AppContract,
} from '@multiplayer/server';

const DATA_FILE = path.resolve(process.cwd(), process.env.DATA_DIR ?? '../../.data', 'app.json');

const globalForApp = globalThis as unknown as { __mpApp?: Promise<AppContract> };

function usePostgres(): boolean {
  const mode = process.env.PERSISTENCE_MODE;
  if (mode === 'file' || mode === 'memory') return false;
  if (mode === 'postgres') return true;
  return Boolean(process.env.DATABASE_URL);
}

export function getApp(): Promise<AppContract> {
  if (!globalForApp.__mpApp) {
    globalForApp.__mpApp = usePostgres()
      ? (async () => {
          const url = process.env.DATABASE_URL;
          if (!url) throw new Error('DATABASE_URL is required when PERSISTENCE_MODE=postgres');
          return createPgRuntime(url);
        })()
      : createFileBackedApp(DATA_FILE);
  }
  return globalForApp.__mpApp;
}

export async function saveApp(app: AppContract): Promise<void> {
  if (app instanceof MultiplayerApp) {
    await persistDatabase(app.db, DATA_FILE);
  }
}

export function dataFile(): string {
  return DATA_FILE;
}
