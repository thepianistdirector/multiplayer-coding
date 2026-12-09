import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type TaskRevisionFields } from '@multiplayer/domain';
import { createGitHubAdapter, createMockPullRequestGate, type MockPullRequestGate, type PullRequestFactsInput } from '@multiplayer/github';
import { defaultAdapters, MultiplayerApp } from '../src/app.js';
import { GAUNTLET_RERUN_INTERVAL_MS } from '../src/gauntlet.js';
import { preparePublicationReadFixture } from './helpers/publication-read-fixture.js';
import { createTestApp, ownerTestPool, type TestApp } from './helpers/test-app.js';

const SECRET = 'whsec';
const SLUG = 'gauntlet-rerun';
const REPO = '4343';
const HEAD_A = 'a'.repeat(40);
const HEAD_B = 'b'.repeat(40);
const fields: TaskRevisionFields = {
  title: 'Rerun quest',
  goal: 'Ship the parser fix',
  body: 'Saved fixture instructions',
  acceptanceCriteria: ['Parser accepts the sample'],
  repositoryId: null,
  baseSha: null,
  allowedPaths: ['src/**'],
  prohibitedPaths: [],
  requiredCommands: [],
  networkPolicy: 'none',
  secretScope: [],
  maxExecutionPermissions: [],
  expectedArtifactType: null,
};
const sign = (body: string) => `sha256=${createHmac('sha256', SECRET).update(body).digest('hex')}`;
let deliveries = 0;

describe('re-running the Gauntlet from Tanduna', () => {
  let app: TestApp;
  let gate: MockPullRequestGate;
  let taskId: string;
  let clock: number;

  const pull = (overrides: Partial<PullRequestFactsInput> = {}): PullRequestFactsInput => ({
    providerRepositoryId: REPO,
    number: 7,
    title: 'Fix the parser',
    body: 'Small fix.',
    htmlUrl: 'https://github.com/fixture/project/pull/7',
    state: 'open',
    draft: false,
    headRef: `quest/${taskId}`,
    headSha: HEAD_A,
    author: { providerUserId: '700', login: 'member-gh' },
    files: [{ path: 'src/parser.ts', previousPath: null, additions: 20, deletions: 4 }],
    filesTruncated: false,
    checks: [{ name: 'test', status: 'completed', conclusion: 'success' }],
    ...overrides,
  });

  async function open(facts: PullRequestFactsInput) {
    gate.putPullRequest(facts);
    const body = JSON.stringify({
      action: 'opened',
      number: facts.number,
      pull_request: { number: facts.number, body: facts.body, head: { ref: facts.headRef, sha: facts.headSha } },
      repository: { id: Number(REPO) },
    });
    return app.applyGitHubWebhook(sign(body), 'pull_request', body, `rerun_${++deliveries}`);
  }

  const later = (ms: number) => {
    clock += ms;
    vi.setSystemTime(clock);
  };

  async function setAllowedPaths(paths: string[]) {
    if (app instanceof MultiplayerApp) app.db.tasks.find((task) => task.id === taskId)!.fields.allowedPaths = paths;
    else await ownerTestPool()!.query(`UPDATE tasks SET fields = jsonb_set(fields, '{allowedPaths}', $2::jsonb) WHERE id = $1`, [taskId, JSON.stringify(paths)]);
  }

  beforeEach(async () => {
    clock = Date.UTC(2026, 11, 9, 12);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(clock);
    gate = createMockPullRequestGate();
    app = await createTestApp({ adapters: { ...defaultAdapters(), github: createGitHubAdapter({ webhookSecret: SECRET }), pullRequestGate: gate } });
    await app.createSeedUser({ id: 'owner', email: 'owner@local.test', username: 'owner', displayName: 'Owner', password: 'password123' });
    await app.createSeedUser({ id: 'member', email: 'member@local.test', username: 'member', displayName: 'Mia Member', password: 'password123' });
    const project = await app.createSeedProject('owner', { name: 'Gauntlet rerun', slug: SLUG, tagline: 'Fixture', descriptionMarkdown: 'Fixture', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' });
    await app.joinCommunity('member', project.id);
    const task = await app.createTask('owner', project.id, fields);
    await preparePublicationReadFixture(app, { id: project.id }, [task]);
    taskId = task.id;
    const identity = { id: 'sci_member', userId: 'member', provider: 'github' as const, providerUserId: '700', providerNodeId: 'U_700', login: 'member-gh', createdAt: 1, refreshedAt: 1 };
    if (app instanceof MultiplayerApp) {
      app.db.taskPublicationEntries.find((entry) => entry.taskId === taskId)!.state = 'LEGACY_UNREVIEWED';
      app.db.sourceControlIdentities.push(identity);
    } else {
      await ownerTestPool()!.query("UPDATE task_publication_entries SET state = 'LEGACY_UNREVIEWED' WHERE task_id = $1", [taskId]);
      await ownerTestPool()!.query(
        'INSERT INTO source_control_identities (id, user_id, provider, provider_user_id, provider_node_id, login, created_at, refreshed_at) VALUES ($1,$2,$3,$4,$5,$6,1,1)',
        [identity.id, identity.userId, 'github', identity.providerUserId, identity.providerNodeId, identity.login],
      );
    }
    await app.claimTask('member', taskId, 'On it');
    if (app instanceof MultiplayerApp) for (const row of app.db.repositories) row.providerRepositoryId = REPO;
    else await ownerTestPool()!.query('UPDATE repositories SET provider_repository_id = $1', [REPO]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('judges the latest head against the quest as saved now and writes a new GitHub check run', async () => {
    await setAllowedPaths(['docs/**']);
    await open(pull());
    expect(gate.published[0]).toMatchObject({ headSha: HEAD_A, conclusion: 'failure' });

    // The maintainer fixes the quest's fence; the contributor pushed again but GitHub's event never arrived.
    await setAllowedPaths(['src/**']);
    gate.putPullRequest(pull({ headSha: HEAD_B }));
    later(GAUNTLET_RERUN_INTERVAL_MS);
    const view = await app.rerunQuestGauntlet('owner', SLUG, taskId, 7);

    expect(gate.published).toHaveLength(2);
    expect(gate.published[1]).toMatchObject({ headSha: HEAD_B, status: 'completed', conclusion: 'success', existingCheckRunId: null });
    expect(gate.published[1]!.checkRunId).not.toBe(gate.published[0]!.checkRunId);
    expect(view.canManage).toBe(true);
    expect(view.pulls[0]).toMatchObject({ number: 7, headSha: HEAD_B, status: 'PASSED', publishState: 'PUBLISHED' });
  });

  it('takes one request per pull request per interval, counted from its last request', async () => {
    await open(pull());
    // A webhook request just now counts too.
    await expect(app.rerunQuestGauntlet('owner', SLUG, taskId, 7)).rejects.toMatchObject({ code: 'INVALID_STATE', details: { retryAfterMs: GAUNTLET_RERUN_INTERVAL_MS } });
    later(GAUNTLET_RERUN_INTERVAL_MS - 1_000);
    await expect(app.rerunQuestGauntlet('owner', SLUG, taskId, 7)).rejects.toThrow(/Re-run it again in 1 second\./);
    later(1_000);
    await app.rerunQuestGauntlet('owner', SLUG, taskId, 7);
    expect(gate.published).toHaveLength(2);
    later(10_000);
    await expect(app.rerunQuestGauntlet('owner', SLUG, taskId, 7)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    expect(gate.published).toHaveLength(2);
  });

  it('records one re-run when two maintainers ask at the same moment', async () => {
    await open(pull());
    later(GAUNTLET_RERUN_INTERVAL_MS);
    const results = await Promise.allSettled([
      app.rerunQuestGauntlet('owner', SLUG, taskId, 7),
      app.rerunQuestGauntlet('owner', SLUG, taskId, 7),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.find((result) => result.status === 'rejected')).toMatchObject({ reason: { code: 'INVALID_STATE' } });
    expect(gate.published).toHaveLength(2);
  });

  it('lets only maintainers re-run, and only an open pull request of this quest', async () => {
    await open(pull());
    later(GAUNTLET_RERUN_INTERVAL_MS);
    await expect(app.rerunQuestGauntlet('member', SLUG, taskId, 7)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(app.rerunQuestGauntlet('owner', SLUG, taskId, 8)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(gate.published).toHaveLength(1);

    await open(pull({ state: 'closed' }));
    later(GAUNTLET_RERUN_INTERVAL_MS);
    await expect(app.rerunQuestGauntlet('owner', SLUG, taskId, 7)).rejects.toThrow(/Only an open pull request/);
  });
});
