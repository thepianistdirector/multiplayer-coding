import path from 'node:path';
import type { MultiplayerApp } from './app.js';
import type { AppDatabase } from './models.js';

/** Internal file-host hook. Commit runs only after the staged snapshot is durably written. */
export type TaskPublicationPersistence = (
  snapshot: AppDatabase,
  commit: () => void,
  beforeCommit?: () => void,
) => Promise<void>;

const writers = new WeakMap<MultiplayerApp, TaskPublicationPersistence>();
const publicationWrites = new WeakMap<MultiplayerApp, Promise<void>>();
const fileWrites = new Map<string, Promise<void>>();

export function registerTaskPublicationPersistence(
  app: MultiplayerApp,
  writer: TaskPublicationPersistence,
): void {
  writers.set(app, writer);
}

export function taskPublicationPersistence(
  app: MultiplayerApp,
  override?: TaskPublicationPersistence,
): TaskPublicationPersistence {
  return (
    override ??
    writers.get(app) ??
    (async (_snapshot, commit, beforeCommit) => {
      beforeCommit?.();
      commit();
    })
  );
}

/** Serialize publication persistence phases, never the provider request between those phases. */
export function withTaskPublicationWrite<T>(
  app: MultiplayerApp,
  operation: () => Promise<T>,
): Promise<T> {
  const result = (publicationWrites.get(app) ?? Promise.resolve()).then(operation);
  const tail = result.then(
    () => {},
    () => {},
  );
  publicationWrites.set(app, tail);
  void tail.then(() => {
    if (publicationWrites.get(app) === tail) publicationWrites.delete(app);
  });
  return result;
}

/** Capture ordinary file saves inside this queue, after any staged publication commit. */
export function withSerializedFilePersistence<T>(
  file: string,
  operation: () => Promise<T>,
): Promise<T> {
  const key = path.resolve(file);
  const result = (fileWrites.get(key) ?? Promise.resolve()).then(operation);
  const tail = result.then(
    () => {},
    () => {},
  );
  fileWrites.set(key, tail);
  void tail.then(() => {
    if (fileWrites.get(key) === tail) fileWrites.delete(key);
  });
  return result;
}
