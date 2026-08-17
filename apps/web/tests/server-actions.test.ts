import { DomainError } from '@multiplayer/domain';
import { DEMO_PASSWORD, seedApp, type MultiplayerApp } from '@multiplayer/server';
import { beforeEach, expect, test, vi } from 'vitest';
import { SESSION_COOKIE } from '../lib/session';
import { cancelRun, startSim } from '../app/p/[projectSlug]/runs/[runId]/actions';

const state = vi.hoisted(() => ({
  token: null as string | null,
  app: null as unknown,
}));

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === 'mp_session' && state.token ? { name, value: state.token } : undefined,
  }),
}));

vi.mock('../lib/app-instance', () => ({
  getApp: async () => state.app,
  saveApp: async () => {},
}));

async function thrown(fn: () => Promise<unknown>): Promise<{ error: unknown; digest: string }> {
  try {
    await fn();
    return { error: null, digest: '' };
  } catch (error) {
    return { error, digest: String((error as { digest?: string }).digest ?? '') };
  }
}

function runForm(slug: string, runId: string): FormData {
  const form = new FormData();
  form.set('slug', slug);
  form.set('runId', runId);
  return form;
}

async function createRun(
  app: MultiplayerApp,
  actorId: string,
  accepterId: string,
  projectSlug: string,
  existingTaskId?: string,
) {
  const project = app.db.projects.find((item) => item.slug === projectSlug)!;
  const task = existingTaskId
    ? app.db.tasks.find((item) => item.id === existingTaskId)!
    : await app.createTask(actorId, project.id, {
        title: 'Guarded task',
        goal: 'Guarded task',
        body: 'body',
        acceptanceCriteria: ['tests pass'],
        repositoryId: null,
        baseSha: null,
        allowedPaths: ['src/**'],
        prohibitedPaths: ['.env'],
        requiredCommands: ['pnpm test'],
        networkPolicy: 'none',
        secretScope: [],
        maxExecutionPermissions: ['workspace-write'],
        expectedArtifactType: 'pull_request',
      });
  const runner = await app.pairRunner(actorId, {
    name: 'Test runner',
    ownership: 'PERSONAL',
    publicKey: `pk-${actorId}`,
  });
  const pledge = await app.offerPledge(actorId, {
    taskId: task.id,
    runnerId: runner.id,
    adapter: 'simulated',
    capabilityLabel: 'codex-sim',
    maxDurationMs: 3600_000,
    maxAttempts: 1,
    autoStart: false,
    workspaceWrite: true,
    networkPolicy: 'none',
    signature: 'sig',
  });
  const accepted = await app.acceptPledge(accepterId, pledge.id);
  return accepted.run;
}

beforeEach(() => {
  state.token = null;
  state.app = null;
});

test('startSim without a session redirects to sign-in and does not mutate the run', async () => {
  const app = await seedApp();
  const neon = app.db.projects.find((item) => item.slug === 'neon-colony')!;
  await app.joinCommunity('usr_alice', neon.id);
  await app.grantBuilder('usr_bob', neon.id, 'usr_alice');
  const { tasks } = await app.listProjectTasks('neon-colony', 'usr_bob');
  const flora = tasks.find((task) => task.title.toLowerCase().includes('flora'));
  const run = await createRun(app, 'usr_alice', 'usr_bob', 'neon-colony', flora?.id);
  const statusBefore = app.db.runs.find((item) => item.id === run.id)!.status;
  state.app = app;
  state.token = null;

  const { digest } = await thrown(() => startSim(runForm('neon-colony', run.id)));
  expect(digest).toContain('NEXT_REDIRECT');
  expect(digest).toContain('/auth/sign-in');
  expect(app.db.runs.find((item) => item.id === run.id)!.status).toBe(statusBefore);
});

test('outsider startSim on a private project run is a generic 404 and does not mutate', async () => {
  const app = await seedApp();
  const run = await createRun(app, 'usr_founder', 'usr_founder', 'project-aster');
  const statusBefore = app.db.runs.find((item) => item.id === run.id)!.status;
  state.app = app;
  state.token = (await app.signIn('alice@local.test', DEMO_PASSWORD)).token;

  const { error, digest } = await thrown(() => startSim(runForm('project-aster', run.id)));
  expect(error).not.toBeInstanceOf(DomainError);
  expect(digest).toMatch(/NEXT_NOT_FOUND|404/);
  expect(app.db.runs.find((item) => item.id === run.id)!.status).toBe(statusBefore);
});

test('outsider cancelRun on a private project collapses to 404, never PRIVATE_PROJECT/FORBIDDEN', async () => {
  const app = await seedApp();
  const run = await createRun(app, 'usr_founder', 'usr_founder', 'project-aster');
  state.app = app;
  state.token = (await app.signIn('alice@local.test', DEMO_PASSWORD)).token;

  const { error, digest } = await thrown(() => cancelRun(runForm('project-aster', run.id)));
  expect(error).not.toBeInstanceOf(DomainError);
  expect(digest).toMatch(/NEXT_NOT_FOUND|404/);
  expect(app.db.runs.find((item) => item.id === run.id)!.status).not.toBe('CANCELLED');
});

test('member with capability can cancel through the action', async () => {
  const app = await seedApp();
  const neon = app.db.projects.find((item) => item.slug === 'neon-colony')!;
  await app.joinCommunity('usr_alice', neon.id);
  await app.grantBuilder('usr_bob', neon.id, 'usr_alice');
  const { tasks } = await app.listProjectTasks('neon-colony', 'usr_bob');
  const flora = tasks.find((task) => task.title.toLowerCase().includes('flora'));
  const run = await createRun(app, 'usr_alice', 'usr_bob', 'neon-colony', flora?.id);
  state.app = app;
  state.token = (await app.signIn('bob@local.test', DEMO_PASSWORD)).token;

  await cancelRun(runForm('neon-colony', run.id));
  expect(app.db.runs.find((item) => item.id === run.id)!.status).toBe('CANCELLED');
});

test('every use server action wraps its domain mutations in the 404 collapse', async () => {
  const { readFileSync } = await import('node:fs');
  const { join, dirname } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const { listSourceFiles } = await import('../lib/nav-routes');
  const webRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
  const actionFiles = listSourceFiles(join(webRoot, 'app')).filter((file) =>
    readFileSync(file, 'utf8').includes("'use server'"),
  );
  expect(actionFiles.length).toBeGreaterThan(0);
  for (const file of actionFiles) {
    const source = readFileSync(file, 'utf8');
    expect(source.includes('loadOrNotFound'), `${file} must collapse domain errors to 404`).toBe(true);
    // Every action must resolve its actor via requireActor, never nullable currentActor.
    const actionBodies = source.split("'use server'").slice(1);
    for (const body of actionBodies) {
      const untilNextFn = body.split(/\nasync function|\nexport default/)[0] ?? body;
      expect(untilNextFn.includes('requireActor'), `${file} has an action without requireActor`).toBe(true);
    }
  }
});
