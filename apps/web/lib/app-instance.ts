import path from 'node:path';
import { createFileBackedApp, persistDatabase, type MultiplayerApp } from '@multiplayer/server';

const DATA_FILE = path.resolve(process.cwd(), process.env.DATA_DIR ?? '../../.data', 'app.json');

const globalForApp = globalThis as unknown as { __mpApp?: Promise<MultiplayerApp> };

export function getApp(): Promise<MultiplayerApp> {
  if (!globalForApp.__mpApp) {
    globalForApp.__mpApp = createFileBackedApp(DATA_FILE);
  }
  return globalForApp.__mpApp;
}

export async function saveApp(app: MultiplayerApp): Promise<void> {
  await persistDatabase(app.db, DATA_FILE);
}

export function dataFile(): string {
  return DATA_FILE;
}
