import path from 'node:path';
import { loadConfig, type AppConfig } from '@multiplayer/config';
import {
  createAnalyticsAdapter,
  contactEmailConfigFromEnv,
  createContactEmailService,
  createResendContactProvider,
  createPgContactEmailStore,
  PgApp,
  feedbackAdapterFromEnv,
  type FeedbackAdapter,
  githubConnectionAdapterFromEnv,
  pullRequestGateFromEnv,
  taskPlanningEvidenceAdapterFromEnv,
  anthropicPublicationReviewFromEnv,
  type ConfiguredPullRequestGate,
  type GitHubConnectionAdapter,
  type TaskPlanningEvidenceAdapter,
  createFileBackedApp,
  createPgRuntime,
  isFileBackedApp,
  persistDatabase,
  type AnalyticsAdapter,
  type AnalyticsAdapterOptions,
  type AppContract,
} from '@multiplayer/server';
import { applyHyperdriveBindings, currentRequestScope } from './hyperdrive';

const DATA_FILE = path.resolve(process.cwd(), process.env.DATA_DIR ?? '../../.data', 'app.json');

const globalForApp = globalThis as unknown as {
  __mpApp?: Promise<AppContract>;
  __mpGauntletMode?: ConfiguredPullRequestGate['mode'];
};

export interface AnalyticsRuntimeApp extends AppContract {
  adapters: {
    analytics?: AnalyticsAdapter;
    githubConnection?: GitHubConnectionAdapter;
    pullRequestGate?: ConfiguredPullRequestGate['port'];
    taskPlanningEvidence?: TaskPlanningEvidenceAdapter;
    feedback?: FeedbackAdapter | undefined;
  };
}

export interface AppRuntimeFactories {
  createAnalyticsAdapter(options?: AnalyticsAdapterOptions): AnalyticsAdapter;
  createFileBackedApp(file: string): Promise<AnalyticsRuntimeApp>;
  createPgRuntime(databaseUrl: string): Promise<AnalyticsRuntimeApp>;
}

const defaultFactories: AppRuntimeFactories = {
  createAnalyticsAdapter,
  createFileBackedApp,
  createPgRuntime,
};

function analyticsOptions(config: AppConfig): AnalyticsAdapterOptions {
  if (config.analytics.mode === 'disabled') return { mode: 'disabled' };
  return {
    mode: 'posthog',
    host: config.analytics.host,
    projectToken: config.analytics.projectToken,
    timeoutMs: config.analytics.timeoutMs,
  };
}

function resolveDataFile(env: NodeJS.Dict<string>, cwd: string): string {
  return path.resolve(cwd, env.DATA_DIR ?? '../../.data', 'app.json');
}

export async function createConfiguredAppRuntime(
  env: NodeJS.Dict<string> = process.env,
  factories: AppRuntimeFactories = defaultFactories,
  cwd = process.cwd(),
): Promise<AnalyticsRuntimeApp> {
  const config = loadConfig(env);
  const analytics = factories.createAnalyticsAdapter(analyticsOptions(config));
  const githubConnection = githubConnectionAdapterFromEnv(env);
  // Resolved before any store opens, so a misconfigured live Gauntlet fails the first request instead of running half-wired.
  const pullRequestGate = pullRequestGateFromEnv(env, githubConnection);
  let app: AnalyticsRuntimeApp;

  if (config.persistenceMode === 'postgres') {
    const databaseUrl = env.DATABASE_URL;
    if (!databaseUrl) throw new Error('DATABASE_URL is required when PERSISTENCE_MODE=postgres');
    app = await factories.createPgRuntime(databaseUrl);
  } else {
    app = await factories.createFileBackedApp(resolveDataFile(env, cwd));
  }

  const contact = contactEmailConfigFromEnv(env);
  if (contact) {
    if (!(app instanceof PgApp)) throw new Error('Contact forwarding requires PostgreSQL');
    app.contactEmail = createContactEmailService(
      createPgContactEmailStore(app.servicePool),
      createResendContactProvider(contact.apiKey),
      contact.destination,
    );
  } else delete app.contactEmail;

  app.adapters.analytics = analytics;
  app.adapters.githubConnection = githubConnection;
  app.adapters.pullRequestGate = pullRequestGate.port;
  const feedback = feedbackAdapterFromEnv(env);
  if (feedback) app.adapters.feedback = feedback;
  else delete app.adapters.feedback;
  const planningEvidence = taskPlanningEvidenceAdapterFromEnv(env, githubConnection);
  if (planningEvidence) app.adapters.taskPlanningEvidence = planningEvidence;
  else delete app.adapters.taskPlanningEvidence;
  if (env.TANDUNA_PUBLICATION_REVIEW_PROVIDER === 'anthropic' && !(app instanceof PgApp)) {
    throw new Error('Paid publication review requires PostgreSQL (its monthly budget is kept there)');
  }
  if (app instanceof PgApp) {
    const publicationReview = anthropicPublicationReviewFromEnv(env, app.servicePool);
    if (publicationReview) {
      app.adapters.taskPublicationReview = publicationReview.adapter;
      app.adapters.taskPublicationReviewRecovery = publicationReview.recovery;
    }
  }
  return app;
}

const requestRuntimes = new WeakMap<object, Promise<AnalyticsRuntimeApp>>();

export async function getApp(
  env: NodeJS.Dict<string> = process.env,
  factories: AppRuntimeFactories = defaultFactories,
  cwd = process.cwd(),
): Promise<AppContract> {
  // Only Workers wait here; everywhere else the runtime is created in the same tick as before.
  if (env.DATABASE_HYPERDRIVE === '1') {
    await applyHyperdriveBindings(env);
    loadConfig(env);
    // One runtime per request: pools must not carry sockets from one request into another.
    const scope = await currentRequestScope();
    let runtime = requestRuntimes.get(scope);
    if (!runtime) {
      runtime = createConfiguredAppRuntime(env, factories, cwd);
      requestRuntimes.set(scope, runtime);
    }
    return runtime;
  }
  // Validate the current explicit provider configuration even when the runtime is cached.
  // Environment changes are uncommon in a running host, but returning a configured provider
  // while its current inputs are incomplete would make the cache hide an invalid deployment.
  loadConfig(env);
  // The same rule for the Gauntlet: a cached runtime must never keep serving the mock gate after
  // live was asked for, and live prerequisites are checked on every call.
  const gauntletMode = pullRequestGateFromEnv(env, githubConnectionAdapterFromEnv(env)).mode;
  if (globalForApp.__mpApp && globalForApp.__mpGauntletMode !== gauntletMode) {
    throw new Error(
      `GAUNTLET_MODE changed from ${globalForApp.__mpGauntletMode} to ${gauntletMode}; restart the server`,
    );
  }
  if (!globalForApp.__mpApp) {
    const pending = createConfiguredAppRuntime(env, factories, cwd);
    globalForApp.__mpApp = pending;
    globalForApp.__mpGauntletMode = gauntletMode;
    void pending.catch(() => {
      if (globalForApp.__mpApp === pending) {
        delete globalForApp.__mpApp;
        delete globalForApp.__mpGauntletMode;
      }
    });
  }
  return globalForApp.__mpApp;
}

export async function saveApp(app: AppContract): Promise<void> {
  // Not `instanceof`: under `next dev` the cached runtime may come from another route's copy of the class.
  if (isFileBackedApp(app)) {
    await persistDatabase(app.db, DATA_FILE);
  }
}

export function dataFile(): string {
  return DATA_FILE;
}
