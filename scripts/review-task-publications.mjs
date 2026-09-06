#!/usr/bin/env node
import { register } from 'node:module';
register(new URL('./typescript-loader.mjs', import.meta.url), import.meta.url);

// Disabled unless explicitly activated by the host. This command does not install a schedule.
if (process.env.TANDUNA_TASK_REVIEW_MODE !== 'remote_codex') {
  console.log(JSON.stringify({ enabled: false, processed: 0 }));
} else {
  const required = (key) => {
    const value = process.env[key];
    if (!value?.trim()) throw new Error(`Missing ${key}`);
    return value;
  };
  const scope = process.env.TANDUNA_TASK_REVIEW_SCOPE ?? 'projects';
  if (!['projects', 'platform_public', 'public_entries'].includes(scope))
    throw new Error('Invalid review scope');
  const actorId = scope === 'projects' ? required('TANDUNA_TASK_REVIEW_ACTOR_ID') : null;
  const projectIds =
    scope === 'projects'
      ? required('TANDUNA_TASK_REVIEW_PROJECT_IDS')
          .split(',')
          .map((id) => id.trim())
      : [];
  const queueDatabaseUrl =
    scope === 'platform_public' ? required('TANDUNA_TASK_REVIEW_QUEUE_DATABASE_URL') : null;
  const cursorFile =
    scope === 'public_entries' ? required('TANDUNA_TASK_REVIEW_CURSOR_FILE') : null;
  const binary = required('TANDUNA_CODEX_BINARY');
  const databaseUrl = required('TANDUNA_TASK_REVIEW_DATABASE_URL');
  const batchSize = Number(process.env.TANDUNA_TASK_REVIEW_BATCH_SIZE ?? '2');
  const timeoutMs = Number(process.env.TANDUNA_TASK_REVIEW_TIMEOUT_MS ?? '120000');
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 300000)
    throw new Error('Invalid review timeout');
  const { createPool } = await import('../packages/db/src/index.ts');
  const { defaultAdapters } = await import('../packages/server/src/app.ts');
  const { PgApp } = await import('../packages/server/src/pg/app.ts');
  const { createCodexTaskReviewAdapter } =
    await import('../packages/server/src/task-publication-codex.ts');
  const {
    createPgTaskPublicationWorkerHost,
    createPlatformPublicTaskPublicationWorkerHost,
    createPublicEntryTaskPublicationWorkerHost,
  } = await import('../packages/server/src/pg/task-publication-worker.ts');
  const { runTaskPublicationWorker } =
    await import('../packages/server/src/task-publication-worker.ts');
  // The explicit URL must use the existing application role. No service/admin URL or migrations.
  const pool = createPool(databaseUrl, { max: 2 });
  // Existing trusted runtime connection is used ONLY for server-side public queue metadata.
  const queuePool = queueDatabaseUrl ? createPool(queueDatabaseUrl, { max: 1 }) : null;
  try {
    const app = new PgApp({
      pool,
      servicePool: pool,
      adapters: {
        ...defaultAdapters(),
        taskPublicationReview: createCodexTaskReviewAdapter({ enabled: true, binary, timeoutMs }),
        taskPublicationReviewRecovery: { timeoutMs, graceMs: 5000 },
      },
    });
    const outcomes = await runTaskPublicationWorker(
      queuePool
        ? createPlatformPublicTaskPublicationWorkerHost({ queuePool, app })
        : cursorFile
          ? createPublicEntryTaskPublicationWorkerHost({ pool, app, cursorFile })
          : createPgTaskPublicationWorkerHost({ pool, app, actorId, projectIds }),
      { enabled: true, batchSize },
    );
    console.log(JSON.stringify({ enabled: true, scope, processed: outcomes.length, outcomes }));
    if (outcomes.some((item) => item.outcome === 'ERROR' || item.outcome === 'FAILED'))
      process.exitCode = 1;
  } finally {
    await Promise.all([pool.end(), queuePool?.end()]);
  }
}
