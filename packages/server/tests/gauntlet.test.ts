import { createHmac } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GAUNTLET_CHECK_NAME, type TaskRevisionFields } from '@multiplayer/domain';
import { createGitHubAdapter, createMockPullRequestGate, gateTriggerFromWebhook, type MockPullRequestGate, type PullRequestFactsInput } from '@multiplayer/github';
import { defaultAdapters } from '../src/app.js';
import { GAUNTLET_LEASE_MS, queueGauntletTrigger, type GauntletStore } from '../src/gauntlet.js';
import type { PgContext } from '../src/pg/client.js';
import { pgGauntletStore } from '../src/pg/gauntlet.js';
import { preparePublicationReadFixture } from './helpers/publication-read-fixture.js';
import { createTestApp, ownerTestPool, type TestApp } from './helpers/test-app.js';

const SECRET = 'whsec';
const SLUG = 'gauntlet-quests';
/** GitHub sends numeric repository ids; the fixture connection is pointed at this one. */
const REPO = '4242';
const HEAD_A = 'a'.repeat(40);
const HEAD_B = 'b'.repeat(40);

const fields: TaskRevisionFields = {
  title: 'Gauntlet quest',
  goal: 'Ship the parser fix',
  body: 'Saved fixture instructions',
  acceptanceCriteria: ['Parser accepts the sample'],
  repositoryId: null,
  baseSha: null,
  allowedPaths: ['src/**'],
  prohibitedPaths: ['src/secrets/**'],
  requiredCommands: [],
  networkPolicy: 'none',
  secretScope: [],
  maxExecutionPermissions: [],
  expectedArtifactType: null,
};

const sign = (body: string) => `sha256=${createHmac('sha256', SECRET).update(body).digest('hex')}`;
let deliveries = 0;

describe('Gauntlet v0 across storage backends', () => {
  let app: TestApp;
  let gate: MockPullRequestGate;
  let projectId: string;
  let taskId: string;

  async function deliver(event: string, payload: Record<string, unknown>, deliveryId = `del_${++deliveries}`) {
    const body = JSON.stringify({ ...payload, repository: { id: Number(REPO) } });
    return app.applyGitHubWebhook(sign(body), event, body, deliveryId);
  }

  type Facts = PullRequestFactsInput;
  function pull(overrides: Partial<Facts> = {}): Facts {
    return {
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
    };
  }

  function pullEvent(facts: Facts, action = 'opened') {
    return { action, number: facts.number, pull_request: { number: facts.number, body: facts.body, head: { ref: facts.headRef, sha: facts.headSha } } };
  }

  async function linkIdentity(userId: string, providerUserId: string) {
    const record = { id: `sci_${userId}`, userId, provider: 'github' as const, providerUserId, providerNodeId: `U_${providerUserId}`, login: `${userId}-gh`, createdAt: 1, refreshedAt: 1 };
    await ownerTestPool()!.query(
        'INSERT INTO source_control_identities (id, user_id, provider, provider_user_id, provider_node_id, login, created_at, refreshed_at) VALUES ($1,$2,$3,$4,$5,$6,1,1)',
        [record.id, userId, 'github', providerUserId, record.providerNodeId, record.login],
      );
  }

  async function markPublished(id: string) {
    await ownerTestPool()!.query("UPDATE task_publication_entries SET state = 'LEGACY_UNREVIEWED' WHERE task_id = $1", [id]);
  }

  beforeEach(async () => {
    gate = createMockPullRequestGate();
    app = await createTestApp({ adapters: { ...defaultAdapters(), github: createGitHubAdapter({ webhookSecret: SECRET }), pullRequestGate: gate } });
    await app.createSeedUser({ id: 'owner', email: 'owner@local.test', username: 'owner', displayName: 'Owner', password: 'password123' });
    await app.createSeedUser({ id: 'member', email: 'member@local.test', username: 'member', displayName: 'Mia Member', password: 'password123' });
    await app.createSeedUser({ id: 'other', email: 'other@local.test', username: 'other', displayName: 'Other', password: 'password123' });
    const project = await app.createSeedProject('owner', { name: 'Gauntlet quests', slug: SLUG, tagline: 'Fixture', descriptionMarkdown: 'Fixture', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' });
    projectId = project.id;
    await app.joinCommunity('member', projectId);
    await app.joinCommunity('other', projectId);
    const task = await app.createTask('owner', projectId, fields);
    await preparePublicationReadFixture(app, { id: projectId }, [task]);
    taskId = task.id;
    await markPublished(taskId);
    await app.claimTask('member', taskId, 'On it');
    await linkIdentity('member', '700');
    await ownerTestPool()!.query('UPDATE repositories SET provider_repository_id = $1', [REPO]);
  });

  /** Runs the claim sweep as it would two days and an hour from now. */
  async function sweepInTwoDays() {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 49 * 3_600_000 });
    try {
      return await app.releaseExpiredClaims();
    } finally {
      vi.useRealTimers();
    }
  }

  async function push(facts: Facts, action = 'opened') {
    gate.putPullRequest(facts);
    await deliver('pull_request', pullEvent(facts, action));
  }

  it('holds an old claim while its holder’s pull request is open, and frees it once that closes', async () => {
    await push(pull());
    expect(await sweepInTwoDays()).toBe(0);

    await push(pull({ state: 'closed' }), 'closed');
    expect(await sweepInTwoDays()).toBe(1);
  });

  it('keeps the claim on work merged without a green check, so the quest is not offered again', async () => {
    const red = pull({ checks: [{ name: 'test', status: 'completed', conclusion: 'failure' }] });
    await push(red);

    await push({ ...red, state: 'merged', mergedAt: Date.now() }, 'closed');

    expect(await sweepInTwoDays()).toBe(0);
  });

  it('does not let someone else’s pull request hold the claim', async () => {
    await linkIdentity('other', '900');
    await push(pull({ author: { providerUserId: '900', login: 'other-gh' } }));

    expect(await sweepInTwoDays()).toBe(1);
  });


  it('keeps a delivery replayable on lock exhaustion and retries only the database writes', async () => {
    const owner = ownerTestPool()!;
    const facts = pull();
    gate.putPullRequest(facts);
    const send = () => deliver('pull_request', { ...pullEvent(facts) }, 'del_plan_conflict');
    // A sequence survives rollback. Exhaust one request, then contend once at each
    // subsequent stage, including the receipt after the external check was sent.
    await owner.query(`
      CREATE SEQUENCE test_pull_attempt;
      CREATE FUNCTION test_pull_contention() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
        SET search_path=pg_catalog,public,pg_temp AS $$
      DECLARE n bigint:=nextval('public.test_pull_attempt');
      BEGIN
        IF n<=4 THEN RAISE EXCEPTION 'busy' USING ERRCODE='55P03'; END IF;
        IF n=6 THEN RAISE EXCEPTION 'race' USING ERRCODE='40001'; END IF;
        IF n=8 THEN RAISE EXCEPTION 'deadlock' USING ERRCODE='40P01'; END IF;
        RETURN NEW;
      END $$;
      REVOKE ALL ON FUNCTION test_pull_contention() FROM PUBLIC;
      CREATE TRIGGER test_pull_contention BEFORE INSERT ON gauntlet_pulls FOR EACH ROW EXECUTE FUNCTION test_pull_contention();
    `);
    try {
      await expect(send()).rejects.toMatchObject({ code: 'CONFLICT' });
      expect(gate.published).toHaveLength(0);
      expect((await owner.query("SELECT 1 FROM webhook_deliveries WHERE id='del_plan_conflict'")).rowCount).toBe(0);
      expect((await send()).gauntlet).toMatchObject([{ status: 'PASSED', publishState: 'PUBLISHED' }]);
      expect(await send()).toMatchObject({ duplicate: true, gauntlet: [] });
      expect(gate.published).toHaveLength(1);
      expect((await owner.query('SELECT last_value FROM test_pull_attempt')).rows[0].last_value).toBe('9');
    } finally {
      await owner.query('DROP TRIGGER test_pull_contention ON gauntlet_pulls; DROP FUNCTION test_pull_contention(); DROP SEQUENCE test_pull_attempt');
    }
  });

  it('passes a linked, claimed, fenced pull request and publishes one success check run', async () => {
    const facts = pull();
    gate.putPullRequest(facts);
    const result = await deliver('pull_request', { ...pullEvent(facts)});
    expect(result.gauntlet).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'PUBLISHED' }]);
    expect(gate.published).toHaveLength(1);
    expect(gate.published[0]).toMatchObject({ name: GAUNTLET_CHECK_NAME, headSha: HEAD_A, status: 'completed', conclusion: 'success', existingCheckRunId: null });
    expect(gate.published[0]!.detailsUrl).toMatch(new RegExp(`/projects/${SLUG}/quests/${taskId}$`));
    expect(gate.published[0]!.summary).toContain('**Claim: pass.**');

    const view = await app.getQuestGauntlet(SLUG, taskId, null);
    expect(view).toMatchObject({ settings: { sizeClass: 'M', maxChangedLines: null, budgetReason: null }, isDefault: true, budget: 600, canManage: false });
    expect(view.pulls).toHaveLength(1);
    expect(view.pulls[0]).toMatchObject({ number: 7, status: 'PASSED', publishState: 'PUBLISHED', changedLines: 24, authorLogin: 'member-gh' });
    expect(Object.keys(view.pulls[0]!)).not.toContain('publishError');
  });

  it('finds the quest from its short branch name, and holds the claim for it', async () => {
    await push(pull({ headRef: `quest/${taskId.slice(4, 12)}-parser` }));

    expect(gate.published[0]).toMatchObject({ conclusion: 'success' });
    expect(gate.published[0]!.detailsUrl).toMatch(new RegExp(`/quests/${taskId}$`));
    expect((await app.getQuestGauntlet(SLUG, taskId, null)).pulls).toHaveLength(1);
    expect(await sweepInTwoDays()).toBe(0);
  });

  it('ignores pull requests that name no quest and replays of a delivery', async () => {
    const unlinked = pull({ headRef: 'feature/other', body: 'No quest here' });
    gate.putPullRequest(unlinked);
    expect((await deliver('pull_request', { ...pullEvent(unlinked)})).gauntlet).toEqual([]);
    expect(gate.published).toHaveLength(0);

    const facts = pull();
    gate.putPullRequest(facts);
    const first = await deliver('pull_request', { ...pullEvent(facts)}, 'del_same');
    const replay = await deliver('pull_request', { ...pullEvent(facts)}, 'del_same');
    expect(first.gauntlet).toHaveLength(1);
    expect(replay).toMatchObject({ duplicate: true, gauntlet: [] });
    // A new delivery with the same facts re-evaluates but does not write to GitHub again.
    const again = await deliver('pull_request', { ...pullEvent(facts, 'edited')});
    expect(again.gauntlet).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'PUBLISHED' }]);
    expect(gate.published).toHaveLength(1);
  });

  describe('where a project requires a quest', () => {
    const unlinked = (overrides: Partial<Facts> = {}) =>
      pull({ headRef: 'feature/other', body: 'No quest here', author: { providerUserId: '900', login: 'drive-by' }, ...overrides });

    /** A pull request event as GitHub sends it for someone outside the repository, unless told otherwise. */
    function open(facts: Facts, sent: Record<string, unknown> = {}, action = 'opened') {
      gate.putPullRequest(facts);
      const event = pullEvent(facts, action);
      const author = { user: { id: 900, login: 'drive-by', type: 'User' }, author_association: 'NONE' };
      return deliver('pull_request', { ...event, pull_request: { ...event.pull_request, ...author, ...sent } });
    }

    beforeEach(async () => {
      await app.setQuestRule('owner', SLUG, true);
    });

    it('bounces an outside pull request that names none, and links the project’s open quests', async () => {
      expect((await open(unlinked())).gauntlet).toEqual([{ pullNumber: 7, status: 'BOUNCED', publishState: 'PUBLISHED' }]);
      expect(gate.published[0]!.detailsUrl).toMatch(new RegExp(`/projects/${SLUG}#activity-title$`));
      expect(gate.published[0]!.summary).toContain(`/projects/${SLUG}#activity-title`);
    });

    it.each([
      ['a repository member', { author_association: 'MEMBER' }],
      ['a dependency bot', { user: { id: 1, login: 'dependabot[bot]', type: 'Bot' } }],
    ])('leaves %s alone', async (_who, sent) => {
      expect((await open(unlinked(), sent)).gauntlet).toEqual([]);
      expect(gate.published).toHaveLength(0);
    });

    it('leaves a project maintainer alone, even when GitHub does not report their membership', async () => {
      await linkIdentity('owner', '900');
      expect((await open(unlinked())).gauntlet).toEqual([]);
    });

    it('leaves a project reviewer alone too', async () => {
      await ownerTestPool()!.query("UPDATE project_members SET role = 'REVIEWER' WHERE project_id = $1 AND user_id = 'other'", [projectId]);
      await linkIdentity('other', '900');
      expect((await open(unlinked())).gauntlet).toEqual([]);
    });

    it('does not start on a pull request that is already closed', async () => {
      expect((await open(unlinked({ state: 'closed' }), {}, 'closed')).gauntlet).toEqual([]);
    });

    it('ignores them again once turned off', async () => {
      await app.setQuestRule('owner', SLUG, false);
      expect((await open(unlinked())).gauntlet).toEqual([]);
    });

    it('says nothing more about a pull request it had bounced once turned off', async () => {
      await open(unlinked());
      await app.setQuestRule('owner', SLUG, false);

      expect((await open(unlinked({ headSha: HEAD_B }), {}, 'synchronize')).gauntlet).toEqual([]);
      await deliver('check_run', { action: 'completed', check_run: { name: 'test', head_sha: HEAD_B, pull_requests: [{ number: 7 }] } });
      expect(gate.published.map((check) => check.headSha)).toEqual([HEAD_A]);
    });

    it('never judges a pull request it had not managed to read before being turned off', async () => {
      gate.failNext.read = new Error('GitHub timed out');
      await open(unlinked());
      await app.setQuestRule('owner', SLUG, false);

      expect(await app.reconcileGauntlet()).toEqual([]);
      expect(await app.reconcileGauntlet()).toEqual([]);
      expect(gate.published).toHaveLength(0);
    });

    it('keeps judging a pull request once it has named a quest, even if GitHub could not be read then', async () => {
      await open(unlinked());
      gate.failNext.read = new Error('GitHub timed out');
      await open(unlinked({ body: `Quest: ${taskId}` }), {}, 'edited');
      await app.setQuestRule('owner', SLUG, false);

      expect((await open(unlinked({ headSha: HEAD_B }), {}, 'synchronize')).gauntlet).toEqual([{ pullNumber: 7, status: 'BOUNCED', publishState: 'PUBLISHED' }]);
    });

    it('can be changed by a maintainer only', async () => {
      await expect(app.setQuestRule('member', SLUG, false)).rejects.toMatchObject({ code: 'FORBIDDEN' });
      expect(await app.getQuestRule(SLUG, 'member')).toEqual({ requireQuest: true, canChange: false });
      expect(await app.getQuestRule(SLUG, 'owner')).toEqual({ requireQuest: true, canChange: true });
    });
  });

  it('keeps bouncing a pull request whose quest line was removed', async () => {
    const stripped = (headSha: string) => pull({ headRef: 'feature/other', body: 'No quest here', headSha });
    await push(pull());
    await push(stripped(HEAD_B), 'synchronize');
    // Rows saved before migration 0081 hold no quest id once the line is gone; the rule being off must not mute them.
    await ownerTestPool()!.query("UPDATE gauntlet_pulls SET linked_task_ids = '{}'");
    await push(stripped('c'.repeat(40)), 'synchronize');

    expect(gate.published.map((check) => check.conclusion)).toEqual(['success', 'failure', 'failure']);
  });

  it('bounces fence and claim violations, then passes on a fixed push with a new check run', async () => {
    await linkIdentity('other', '900');
    const bad = pull({ author: { providerUserId: '900', login: 'other-gh' }, files: [{ path: 'package.json', previousPath: null, additions: 1, deletions: 0 }] });
    gate.putPullRequest(bad);
    const bounced = await deliver('pull_request', { ...pullEvent(bad)});
    expect(bounced.gauntlet[0]).toMatchObject({ status: 'BOUNCED', publishState: 'PUBLISHED' });
    expect(gate.published[0]).toMatchObject({ conclusion: 'failure', title: expect.stringMatching(/^Bounced/) });
    expect(gate.published[0]!.summary).toContain('claimed by Mia Member');
    expect(gate.published[0]!.summary).toContain('`package.json`');

    const fixed = pull({ headSha: HEAD_B });
    gate.putPullRequest(fixed);
    const passed = await deliver('pull_request', { ...pullEvent(fixed, 'synchronize')});
    expect(passed.gauntlet[0]).toMatchObject({ status: 'PASSED', publishState: 'PUBLISHED' });
    expect(gate.published[1]).toMatchObject({ headSha: HEAD_B, existingCheckRunId: null, conclusion: 'success' });
    expect(gate.published[1]!.checkRunId).not.toBe(gate.published[0]!.checkRunId);
  });

  it('bounces a holder without a linked GitHub account', async () => {
    await app.releaseTaskClaim('member', taskId);
    await app.claimTask('other', taskId);
    const facts = pull({ author: { providerUserId: '900', login: 'other-gh' } });
    gate.putPullRequest(facts);
    await deliver('pull_request', { ...pullEvent(facts)});
    expect(gate.published[0]!.summary).toContain('has not linked a GitHub account');
  });

  it('waits for CI, then updates the same check run when the suite completes', async () => {
    const running = pull({ checks: [{ name: 'test', status: 'in_progress', conclusion: null }] });
    gate.putPullRequest(running);
    const pending = await deliver('pull_request', { ...pullEvent(running)});
    expect(pending.gauntlet[0]).toMatchObject({ status: 'PENDING', publishState: 'PUBLISHED' });
    expect(gate.published[0]).toMatchObject({ status: 'in_progress', conclusion: null });

    gate.putPullRequest(pull());
    // Our own check run and our own suite completing are echoes of our write; the project's CI run completing is not.
    expect((await deliver('check_run', { action: 'completed', check_run: { name: GAUNTLET_CHECK_NAME, head_sha: HEAD_A, pull_requests: [{ number: 7 }] }})).gauntlet).toEqual([]);
    expect((await deliver('check_suite', { action: 'completed', check_suite: { head_sha: HEAD_A, pull_requests: [{ number: 7 }] }})).gauntlet).toEqual([]);
    expect(gate.published).toHaveLength(1);
    // A fork pull request's CI run names no pull request: the stored head commit finds it.
    const done = await deliver('check_run', { action: 'completed', check_run: { name: 'test', head_sha: HEAD_A, pull_requests: [] }});
    expect(done.gauntlet).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'PUBLISHED' }]);
    expect(gate.published[1]).toMatchObject({ existingCheckRunId: gate.published[0]!.checkRunId, status: 'completed', conclusion: 'success' });
  });

  it('opens a new run when a passed pull request goes back to waiting for CI, since GitHub never reopens a completed run', async () => {
    // Opened before the repository's CI registered any check: nothing to wait for, so it passes.
    const early = pull({ checks: [] });
    gate.putPullRequest(early);
    expect((await deliver('pull_request', { ...pullEvent(early) })).gauntlet).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'PUBLISHED' }]);
    expect(gate.published[0]).toMatchObject({ status: 'completed', conclusion: 'success', existingCheckRunId: null });

    // One CI job finishes while another still runs: the verdict waits, on a new in-progress run readers can see.
    gate.putPullRequest(pull({ checks: [{ name: 'lint', status: 'completed', conclusion: 'success' }, { name: 'test', status: 'in_progress', conclusion: null }] }));
    const waiting = await deliver('check_run', { action: 'completed', check_run: { name: 'lint', head_sha: HEAD_A, pull_requests: [{ number: 7 }] } });
    expect(waiting.gauntlet).toEqual([{ pullNumber: 7, status: 'PENDING', publishState: 'PUBLISHED' }]);
    expect(gate.published[1]).toMatchObject({ existingCheckRunId: null, status: 'in_progress', conclusion: null });
    expect(gate.published[1]!.checkRunId).not.toBe(gate.published[0]!.checkRunId);

    // The suite finishes: the new run completes in place.
    gate.putPullRequest(pull({ checks: [{ name: 'lint', status: 'completed', conclusion: 'success' }, { name: 'test', status: 'completed', conclusion: 'success' }] }));
    const done = await deliver('check_run', { action: 'completed', check_run: { name: 'test', head_sha: HEAD_A, pull_requests: [{ number: 7 }] } });
    expect(done.gauntlet).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'PUBLISHED' }]);
    expect(gate.published[2]).toMatchObject({ existingCheckRunId: gate.published[1]!.checkRunId, status: 'completed', conclusion: 'success' });
  });

  it('keeps a verdict pending when GitHub refuses the check run and reconciles it later', async () => {
    const facts = pull();
    gate.putPullRequest(facts);
    gate.failNext.publish = new Error('Resource not accessible by integration');
    const failed = await deliver('pull_request', { ...pullEvent(facts)});
    expect(failed.gauntlet).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'FAILED' }]);
    expect((await app.getQuestGauntlet(SLUG, taskId, null)).pulls[0]).toMatchObject({ status: 'PASSED', publishState: 'FAILED' });

    expect(await app.reconcileGauntlet()).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'PUBLISHED' }]);
    expect(gate.published).toHaveLength(1);
    expect(await app.reconcileGauntlet()).toEqual([]);
  });

  it('records a failed provider read and evaluates it on reconcile', async () => {
    const facts = pull();
    gate.putPullRequest(facts);
    gate.failNext.read = new Error('GitHub timed out');
    const result = await deliver('pull_request', { ...pullEvent(facts)});
    expect(result.gauntlet).toEqual([{ pullNumber: 7, status: null, publishState: 'NONE' }]);
    expect(gate.published).toHaveLength(0);
    expect(await app.reconcileGauntlet()).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'PUBLISHED' }]);
  });

  const offered = async () => (await app.listReviewQueue('owner')).map((item) => [item.pullNumber, item.evidence.headSha]);
  const readyNotices = async () =>
    (await ownerTestPool()!.query("SELECT 1 FROM notifications WHERE user_id = 'owner' AND title = 'Ready for review'")).rowCount;

  it('stops offering the last pass for review when a new push cannot be read', async () => {
    await push(pull());
    expect(await offered()).toEqual([[7, HEAD_A]]);

    const pushed = pull({ headSha: HEAD_B });
    gate.putPullRequest(pushed);
    gate.failNext.read = new Error('GitHub timed out');
    await deliver('pull_request', pullEvent(pushed, 'synchronize'));

    // Nobody judged the new commit: the pass on the old one is not a reason to merge.
    expect(await offered()).toEqual([]);
    expect(await app.countReviewQueue('owner')).toBe(0);
    const view = await app.getQuestGauntlet(SLUG, taskId, null);
    expect(view.activity).toMatchObject({ open: 1, openPassed: 0, reviewable: 0 });
    expect(view.pulls[0]).toMatchObject({ number: 7, headSha: HEAD_B, status: null, checks: [], publishState: 'NONE' });

    expect(await app.reconcileGauntlet()).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'PUBLISHED' }]);
    expect(await offered()).toEqual([[7, HEAD_B]]);
    expect(await readyNotices()).toBe(2);
  });

  it('holds a pass back while a later request is unanswered, and never takes the head from a check event', async () => {
    await push(pull());

    // A run on another commit finishes and names the pull request, while GitHub cannot be read.
    gate.failNext.read = new Error('GitHub timed out');
    await deliver('check_run', { action: 'completed', check_run: { name: 'test', head_sha: HEAD_B, pull_requests: [{ number: 7 }] } });

    expect(await store().findPull(REPO, 7)).toMatchObject({ headSha: HEAD_A, evaluatedSha: HEAD_A, status: 'PASSED', publishState: 'PUBLISHED' });
    expect(await offered()).toEqual([]);
    expect(await app.countReviewQueue('owner')).toBe(0);
    expect((await app.getQuestGauntlet(SLUG, taskId, null)).activity).toMatchObject({ openPassed: 1, reviewable: 0 });

    await app.reconcileGauntlet();
    expect(await offered()).toEqual([[7, HEAD_A]]);
    expect(await readyNotices()).toBe(1);
  });

  it('keeps the old pass out of the queue when a slower pass saves over a newer push', async () => {
    await push(pull());
    const rows = store();
    // A pass read GitHub before the push; the push is recorded; then that pass saves what it read.
    const stale = (await rows.findPull(REPO, 7))!;
    await rows.requestPull(stale, Date.now(), false, HEAD_B);
    expect(await rows.savePull(stale)).toBe(true);

    expect(await rows.findPull(REPO, 7)).toMatchObject({ headSha: HEAD_A, evaluatedSha: HEAD_A, status: 'PASSED', publishState: 'PUBLISHED' });
    expect(await offered()).toEqual([]);
  });

  it('offers a pass for review only once GitHub shows its check', async () => {
    const facts = pull();
    gate.putPullRequest(facts);
    gate.failNext.publish = new Error('Resource not accessible by integration');
    await deliver('pull_request', pullEvent(facts));

    expect(await offered()).toEqual([]);
    expect(await app.countReviewQueue('owner')).toBe(0);
    expect(await readyNotices()).toBe(0);
    // The quest page still says what was judged and that GitHub does not show it yet.
    const view = await app.getQuestGauntlet(SLUG, taskId, null);
    expect(view.activity).toMatchObject({ openPassed: 1, reviewable: 0 });
    expect(view.pulls[0]).toMatchObject({ status: 'PASSED', publishState: 'FAILED' });

    expect(await app.reconcileGauntlet()).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'PUBLISHED' }]);
    expect(await offered()).toEqual([[7, HEAD_A]]);
    expect(await readyNotices()).toBe(1);
  });

  it('withdraws a published pass when the next push passes but its check does not reach GitHub', async () => {
    await push(pull());
    const pushed = pull({ headSha: HEAD_B });
    gate.putPullRequest(pushed);
    gate.failNext.publish = new Error('Resource not accessible by integration');
    await deliver('pull_request', pullEvent(pushed, 'synchronize'));

    expect(await store().findPull(REPO, 7)).toMatchObject({ headSha: HEAD_B, evaluatedSha: HEAD_B, status: 'PASSED', publishState: 'FAILED' });
    expect(await offered()).toEqual([]);
    expect(await readyNotices()).toBe(1);

    await app.reconcileGauntlet();
    expect(await offered()).toEqual([[7, HEAD_B]]);
    expect(await readyNotices()).toBe(2);
  });

  const refused = () => new Error('Resource not accessible by integration');

  it('publishes again before offering a reopened pull request whose verdict changed while it was closed', async () => {
    const red = pull({ checks: [{ name: 'test', status: 'completed', conclusion: 'failure' }] });
    await push(red);
    await push({ ...red, state: 'closed' }, 'closed');
    // CI turns green while it is closed: judged, but nothing is written to GitHub, which still shows the failure.
    gate.putPullRequest(pull({ state: 'closed' }));
    await deliver('check_run', { action: 'completed', check_run: { name: 'test', head_sha: HEAD_A, pull_requests: [{ number: 7 }] } });
    expect(await store().findPull(REPO, 7)).toMatchObject({ pullState: 'closed', status: 'PASSED', publishState: 'PUBLISHED' });
    expect(gate.published.map((run) => run.conclusion)).toEqual(['failure']);

    gate.putPullRequest(pull());
    gate.failNext.publish = refused();
    await deliver('pull_request', pullEvent(pull(), 'reopened'));

    expect(await store().findPull(REPO, 7)).toMatchObject({ pullState: 'open', status: 'PASSED', publishState: 'FAILED' });
    expect(await offered()).toEqual([]);
    expect(await readyNotices()).toBe(0);

    expect(await app.reconcileGauntlet()).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'PUBLISHED' }]);
    expect(gate.published.at(-1)).toMatchObject({ headSha: HEAD_A, conclusion: 'success' });
    expect(await offered()).toEqual([[7, HEAD_A]]);
    expect(await readyNotices()).toBe(1);
  });

  it('never reuses the check of an older commit when a pull request reopens on a new head', async () => {
    await push(pull());
    await push(pull({ state: 'closed' }), 'closed');
    // The branch moves while it is closed, and the closed pull request is read on the new commit.
    const moved = pull({ headSha: HEAD_B });
    gate.putPullRequest({ ...moved, state: 'closed' });
    await deliver('pull_request', pullEvent(moved, 'edited'));
    expect(await store().findPull(REPO, 7)).toMatchObject({
      pullState: 'closed', headSha: HEAD_B, evaluatedSha: HEAD_B, status: 'PASSED', publishState: 'PUBLISHED', checkRunSha: HEAD_A,
    });

    gate.putPullRequest(moved);
    gate.failNext.publish = refused();
    await deliver('pull_request', pullEvent(moved, 'reopened'));

    expect(await store().findPull(REPO, 7)).toMatchObject({ pullState: 'open', status: 'PASSED', publishState: 'FAILED' });
    expect(await offered()).toEqual([]);
    expect(await readyNotices()).toBe(1);

    await app.reconcileGauntlet();
    expect(gate.published.at(-1)).toMatchObject({ headSha: HEAD_B, conclusion: 'success', existingCheckRunId: null });
    expect(await offered()).toEqual([[7, HEAD_B]]);
    expect(await readyNotices()).toBe(2);
  });

  it('takes the head from the later of two first deliveries that both found no row', async () => {
    const rows = store();
    // Both deliveries looked before either had written.
    const blind: GauntletStore = { ...rows, findPull: async () => null };
    const trigger = (facts: Facts, action: string) =>
      gateTriggerFromWebhook('pull_request', { ...pullEvent(facts, action), repository: { id: Number(REPO) } }, GAUNTLET_CHECK_NAME)!;

    await queueGauntletTrigger(blind, trigger(pull(), 'opened'));
    await queueGauntletTrigger(blind, trigger(pull({ headSha: HEAD_B }), 'synchronize'));

    expect(await rows.findPull(REPO, 7)).toMatchObject({ headSha: HEAD_B, requestSeq: 2, status: null });
  });

  it('never confirms a quest from another repository', async () => {
    const other = await app.createSeedProject('owner', { name: 'Elsewhere', slug: 'elsewhere', tagline: 'Fixture', descriptionMarkdown: 'Fixture', visibility: 'PRIVATE', kind: 'OPEN_SOURCE' });
    const foreign = await app.createTask('owner', other.id, fields);
    const facts = pull({ headRef: `quest/${foreign.id}` });
    gate.putPullRequest(facts);
    const result = await deliver('pull_request', { ...pullEvent(facts)});
    expect(result.gauntlet[0]).toMatchObject({ status: 'BOUNCED' });
    expect(gate.published[0]!.summary).toContain('does not exist or is not public');
    expect(gate.published[0]!.detailsUrl).toBeNull();
    expect((await app.getQuestGauntlet(SLUG, taskId, 'owner')).pulls).toEqual([]);
  });

  it('lets maintainers set the size rule, and only maintainers', async () => {
    await expect(app.setQuestGauntletSettings('member', SLUG, taskId, { sizeClass: 'L', maxChangedLines: null, budgetReason: null })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(app.setQuestGauntletSettings('owner', SLUG, taskId, { sizeClass: 'XL', maxChangedLines: null, budgetReason: null } as never)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    const small = await app.setQuestGauntletSettings('owner', SLUG, taskId, { sizeClass: 'S', maxChangedLines: null, budgetReason: null });
    expect(small).toMatchObject({ budget: 300, isDefault: false, canManage: true });
    const custom = await app.setQuestGauntletSettings('owner', SLUG, taskId, { sizeClass: 'S', maxChangedLines: 20, budgetReason: null });
    expect(custom.budget).toBe(20);
    expect((await app.getQuestGauntlet(SLUG, taskId, null)).budget).toBe(20);
    expect((await app.getQuestGauntlet(SLUG, taskId, 'owner')).canManage).toBe(true);

    // Over budget warns the reviewer and never bounces (owner decision 2026-12-09).
    const facts = pull();
    gate.putPullRequest(facts);
    const result = await deliver('pull_request', { ...pullEvent(facts)});
    expect(result.gauntlet[0]).toMatchObject({ status: 'PASSED' });
    expect(gate.published[0]!.summary).toMatch(/\*\*Size: warning\.\*\* 24 changed lines; the budget is 20\. Size justification: missing\./);
    expect(gate.published[0]!.summary).toContain('The reviewer checks the "## Size justification" section');

    expect(await app.setQuestGauntletSettings('owner', SLUG, taskId, null)).toMatchObject({ isDefault: true, budget: 600 });
  });

  it('accepts a quest above its size type only with a reason, and shows the reason to readers, the brief and the check run', async () => {
    await expect(app.setQuestGauntletSettings('owner', SLUG, taskId, { sizeClass: 'S', maxChangedLines: 900, budgetReason: null })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      message: expect.stringContaining('needs a one-line reason'),
    });
    const raised = await app.setQuestGauntletSettings('owner', SLUG, taskId, { sizeClass: 'S', maxChangedLines: 900, budgetReason: 'Migration plus UI' });
    expect(raised).toMatchObject({ budget: 900, settings: { sizeClass: 'S', maxChangedLines: 900, budgetReason: 'Migration plus UI' } });
    expect((await app.getQuestGauntlet(SLUG, taskId, null)).settings.budgetReason).toBe('Migration plus UI');
    const brief = await app.getTaskWorkBrief(SLUG, taskId, 'member');
    expect(brief.markdown).toContain('900 changed lines (raised in plan review above size S).');
    // A maintainer wrote the reason, so it stays inside a code block like the rest of their text.
    expect(brief.markdown).toContain('Why it was raised:\n\n```text\nMigration plus UI\n```');
    expect(brief.markdown).toContain('add a `## Size justification` section to the description');

    const facts = pull({
      body: 'Quest work.\n\n## Size justification\n\nThe parser and its fixtures change together.\n\n## Testing\nok',
      files: [{ path: 'src/parser.ts', previousPath: null, additions: 950, deletions: 0 }],
    });
    gate.putPullRequest(facts);
    expect((await deliver('pull_request', pullEvent(facts))).gauntlet[0]).toMatchObject({ status: 'PASSED' });
    const summary = gate.published.at(-1)!.summary;
    expect(summary).toContain('950 changed lines; the budget is 900. Budget raised from S: Migration plus UI. Size justification: present.');
    expect(summary).toContain('`The parser and its fixtures change together.`');
  });

  it('hides a draft quest and its Gauntlet from readers who cannot see it', async () => {
    const draft = await app.createTask('owner', projectId, fields);
    await expect(app.getQuestGauntlet(SLUG, draft.id, null)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(app.getQuestGauntlet(SLUG, draft.id, 'member')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await app.getQuestGauntlet(SLUG, draft.id, 'owner')).canManage).toBe(true);
  });

  function store(): GauntletStore {
    return pgGauntletStore((app as unknown as { ctx(): PgContext }).ctx());
  }

  /** Holds every provider read after it fetched its facts, until released: two deliveries can then overlap. */
  function holdReads() {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let waiting = 0;
    const read = gate.readPullRequest.bind(gate);
    gate.readPullRequest = async (...args) => {
      const facts = await read(...args);
      waiting += 1;
      await held;
      return facts;
    };
    return { release, waiting: () => waiting };
  }

  it('writes one check run when deliveries for the same pull request overlap, and judges the newest facts', async () => {
    const running = pull({ checks: [{ name: 'test', status: 'in_progress', conclusion: null }] });
    gate.putPullRequest(running);
    const hold = holdReads();
    const first = deliver('pull_request', pullEvent(running));
    await vi.waitFor(() => expect(hold.waiting()).toBe(1));

    // CI finishes while the first delivery is still reading GitHub.
    gate.putPullRequest(pull());
    const second = await deliver('check_run', { action: 'completed', check_run: { name: 'test', head_sha: HEAD_A, pull_requests: [{ number: 7 }] } });
    expect(second.gauntlet).toEqual([{ pullNumber: 7, status: null, publishState: 'NONE', deferred: true }]);
    // Reconcile never takes a row another worker holds.
    expect(await app.reconcileGauntlet()).toEqual([]);

    hold.release();
    // The holder saw the newer request and ran a second pass on the newer facts.
    expect((await first).gauntlet).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'PUBLISHED' }]);
    expect(gate.published.map((run) => [run.checkRunId, run.existingCheckRunId, run.status])).toEqual([
      ['1', null, 'in_progress'],
      ['1', '1', 'completed'],
    ]);
    expect(await app.reconcileGauntlet()).toEqual([]);
  });

  it('frees the row of a worker that died holding it once the lease expires', async () => {
    const facts = pull();
    gate.putPullRequest(facts);
    await deliver('pull_request', pullEvent(facts));
    const rows = store();
    const crashedAt = Date.now() - GAUNTLET_LEASE_MS - 1;
    expect(await rows.acquirePull(REPO, 7, 'gls_crashed', crashedAt, GAUNTLET_LEASE_MS)).not.toBeNull();
    expect(await rows.acquirePull(REPO, 7, 'gls_other', crashedAt + 1, GAUNTLET_LEASE_MS)).toBeNull();

    gate.putPullRequest(pull({ checks: [{ name: 'test', status: 'completed', conclusion: 'failure' }] }));
    const result = await deliver('pull_request', pullEvent(facts, 'edited'));
    expect(result.gauntlet).toEqual([{ pullNumber: 7, status: 'BOUNCED', publishState: 'PUBLISHED' }]);
    expect(gate.published.at(-1)).toMatchObject({ existingCheckRunId: '1', conclusion: 'failure' });
  });

  it('does not spend the reconcile limit on rows a live lease holds', async () => {
    const facts = pull();
    gate.putPullRequest(facts);
    await deliver('pull_request', pullEvent(facts));
    const rows = store();
    // Later than the evaluation above, so the row is unfinished again.
    const at = Date.now() + 1_000;
    await rows.requestPull((await rows.findPull(REPO, 7))!, at, false);
    expect((await rows.unfinishedPulls(5, at)).map((row) => row.pullNumber)).toEqual([7]);
    await rows.acquirePull(REPO, 7, 'gls_busy', at, GAUNTLET_LEASE_MS);
    expect(await rows.unfinishedPulls(5, at + 1)).toEqual([]);
    // Once the lease has run out the row is someone else's to finish.
    expect((await rows.unfinishedPulls(5, at + GAUNTLET_LEASE_MS)).map((row) => row.pullNumber)).toEqual([7]);
  });

  it('keeps a request recorded during a pass when the pass saves its result', async () => {
    const facts = pull();
    gate.putPullRequest(facts);
    await deliver('pull_request', pullEvent(facts));
    const rows = store();
    const stale = (await rows.findPull(REPO, 7))!;
    const later = stale.requestedAt + 5_000;
    await rows.requestPull(stale, later, true);
    expect(await rows.savePull({ ...stale, title: 'Saved by a slower pass', rerunSeq: null })).toBe(true);
    const row = (await rows.findPull(REPO, 7))!;
    const rerunSeq = stale.requestSeq + 1;
    expect(row).toMatchObject({ title: 'Saved by a slower pass', requestedAt: later, requestSeq: rerunSeq, rerunSeq });
    // Only the write whose pass started after the re-run request clears it; a newer request survives.
    await rows.savePull(row, { clearRerunUpTo: rerunSeq - 1 });
    expect((await rows.findPull(REPO, 7))!.rerunSeq).toBe(rerunSeq);
    await rows.savePull(row, { clearRerunUpTo: rerunSeq });
    expect((await rows.findPull(REPO, 7))!.rerunSeq).toBeNull();
    // A worker that no longer holds the row writes nothing.
    const at = Date.now();
    await rows.acquirePull(REPO, 7, 'gls_owner', at, GAUNTLET_LEASE_MS);
    expect(await rows.savePull({ ...row, title: 'From a stale worker' }, { holder: 'gls_stale' })).toBe(false);
    expect(await rows.savePull({ ...row, title: 'From the owner' }, { holder: 'gls_owner' })).toBe(true);
    expect((await rows.findPull(REPO, 7))!.title).toBe('From the owner');
  });

  it('writes a new check run when a maintainer presses Re-run, even with nothing changed', async () => {
    const facts = pull();
    gate.putPullRequest(facts);
    await deliver('pull_request', pullEvent(facts));
    const rerun = { action: 'rerequested', check_run: { name: GAUNTLET_CHECK_NAME, head_sha: HEAD_A, pull_requests: [{ number: 7 }] } };
    expect((await deliver('check_run', rerun)).gauntlet).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'PUBLISHED' }]);
    expect(gate.published.map((run) => [run.checkRunId, run.existingCheckRunId])).toEqual([
      ['1', null],
      ['2', null],
    ]);
    // The request is spent: the next ordinary delivery writes nothing.
    await deliver('pull_request', pullEvent(facts, 'edited'));
    expect(gate.published).toHaveLength(2);

    // A re-run whose write fails is kept and finished by reconcile, still as a new run.
    gate.failNext.publish = new Error('GitHub is down');
    expect((await deliver('check_suite', { action: 'rerequested', check_suite: { head_sha: HEAD_A, pull_requests: [{ number: 7 }] } })).gauntlet).toEqual([
      { pullNumber: 7, status: 'PASSED', publishState: 'FAILED' },
    ]);
    expect(await app.reconcileGauntlet()).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'PUBLISHED' }]);
    expect(gate.published.at(-1)).toMatchObject({ checkRunId: '3', existingCheckRunId: null });
    expect(await app.reconcileGauntlet()).toEqual([]);
  });

  it('updates the run already on GitHub instead of adding one when the stored row is gone', async () => {
    const facts = pull();
    gate.putPullRequest(facts);
    await deliver('pull_request', pullEvent(facts));
    await ownerTestPool()!.query('DELETE FROM gauntlet_pulls');

    gate.putPullRequest(pull({ checks: [{ name: 'test', status: 'completed', conclusion: 'failure' }] }));
    const result = await deliver('pull_request', pullEvent(facts, 'edited'));
    expect(result.gauntlet).toEqual([{ pullNumber: 7, status: 'BOUNCED', publishState: 'PUBLISHED' }]);
    expect(gate.published.map((run) => [run.checkRunId, run.existingCheckRunId])).toEqual([
      ['1', null],
      ['1', '1'],
    ]);
  });

  it('leaves a twice-failed write FAILED until the next verified delivery, like the route does', async () => {
    // GAUNTLET_FAULT_PUBLISH_FAILURES=2: the delivery's own pass and the route's reconcile both fail.
    const facts = pull();
    gate.putPullRequest(facts);
    let failures = 2;
    const publish = gate.publishCheck.bind(gate);
    gate.publishCheck = async (...args) => {
      if (failures > 0) {
        failures -= 1;
        throw new Error('Injected publish failure');
      }
      return publish(...args);
    };
    expect((await deliver('pull_request', pullEvent(facts))).gauntlet).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'FAILED' }]);
    expect(await app.reconcileGauntlet(5)).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'FAILED' }]);
    expect(gate.published).toHaveLength(0);

    // The next delivery may name nothing the Gauntlet follows (a ping); its reconcile publishes.
    expect((await deliver('ping', { zen: 'Keep it logically awesome.' })).gauntlet).toEqual([]);
    expect(await app.reconcileGauntlet(5)).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'PUBLISHED' }]);
    expect(gate.published).toHaveLength(1);
  });

  async function connectionId(): Promise<string> {
    
    return String((await ownerTestPool()!.query('SELECT id FROM repositories ORDER BY created_at, id LIMIT 1')).rows[0].id);
  }

  async function setProjectVisibility(visibility: 'PUBLIC' | 'PRIVATE') {
    await ownerTestPool()!.query('UPDATE projects SET visibility = $1 WHERE id = $2', [visibility, projectId]);
  }

  it('never shows GitHub readers a quest that is not published yet, even in the connected repository', async () => {
    const draft = await app.createTask('owner', projectId, { ...fields, repositoryId: await connectionId() });
    await app.setQuestGauntletSettings('owner', SLUG, draft.id, { sizeClass: 'S', maxChangedLines: 7, budgetReason: null });
    const facts = pull({ headRef: `quest/${draft.id}` });
    gate.putPullRequest(facts);
    const result = await deliver('pull_request', pullEvent(facts));
    expect(result.gauntlet[0]).toMatchObject({ status: 'BOUNCED' });
    expect(gate.published[0]!.summary).toContain('does not exist or is not public');
    expect(gate.published[0]!.summary).not.toContain('not published');
    expect(gate.published[0]!.summary).not.toContain('budget is 7');
    expect(gate.published[0]!.detailsUrl).toBeNull();
  });

  it('never shows GitHub readers the quests of a private project, its claimant or its fence', async () => {
    await setProjectVisibility('PRIVATE');
    const facts = pull({ files: [{ path: 'docs/notes.md', previousPath: null, additions: 1, deletions: 0 }] });
    gate.putPullRequest(facts);
    const result = await deliver('pull_request', pullEvent(facts));
    expect(result.gauntlet[0]).toMatchObject({ status: 'BOUNCED' });
    const summary = gate.published[0]!.summary;
    expect(summary).toContain('does not exist or is not public');
    expect(summary).not.toContain('Mia Member');
    expect(summary).not.toContain('docs/notes.md');
    expect(gate.published[0]!.detailsUrl).toBeNull();
  });

  it('never fills in the ID of a hidden quest from its short branch name', async () => {
    const draft = await app.createTask('owner', projectId, { ...fields, repositoryId: await connectionId() });
    await push(pull({ headRef: `quest/${draft.id.slice(4, 12)}` }));
    expect(gate.published[0]!.summary).toContain('does not exist or is not public');
    expect(gate.published[0]!.summary).not.toContain(draft.id);

    await setProjectVisibility('PRIVATE');
    await push(pull({ number: 8, headRef: `quest/${taskId.slice(4, 12)}` }));
    expect(gate.published[1]!.summary).toContain('does not exist or is not public');
    expect(gate.published[1]!.summary).not.toContain(taskId);
  });

  it('completes only the short branch form: a cut-off ID in the description names nothing', async () => {
    await push(pull({ headRef: 'feature/parser', body: `Quest: ${taskId.slice(0, 12)}` }));
    expect(gate.published[0]).toMatchObject({ conclusion: 'failure' });
    expect(gate.published[0]!.summary).not.toContain(taskId);
  });

  it('bounces a quest of the connected project whose plan names no repository, with that reason', async () => {
    const unplanned = await app.createTask('owner', projectId, fields);
    await markPublished(unplanned.id);
    await app.claimTask('member', unplanned.id, 'On it');
    const facts = pull({ headRef: `quest/${unplanned.id}` });
    gate.putPullRequest(facts);
    const result = await deliver('pull_request', pullEvent(facts));
    expect(result.gauntlet[0]).toMatchObject({ status: 'BOUNCED', publishState: 'PUBLISHED' });
    expect(gate.published[0]!.summary).toContain('**Quest link: FAIL.** This quest is not linked to this repository.');
    expect(gate.published[0]!.summary).not.toContain('does not exist');
    expect(gate.published[0]!.detailsUrl).toBeNull();
  });

  it('gives every scenario of the live pull request table its expected verdict', async () => {
    // The live sandbox run (2026-12-07): one quest per rule, the claim held by another linked account,
    // a 5-line size override, CI failing then fixed, a link conflict, an unlinked branch and a fork.
    const make = async (claimer: string) => {
      const task = await app.createTask('owner', projectId, fields);
      await preparePublicationReadFixture(app, { id: projectId }, [task]);
      await markPublished(task.id);
      await app.claimTask(claimer, task.id, 'Live table');
      return task.id;
    };
    await linkIdentity('other', '900');
    // One person holds at most three claims in a project, so a second contributor takes half of these.
    await app.releaseTaskClaim('member', taskId);
    await app.createSeedUser({ id: 'second', email: 'second@local.test', username: 'second', displayName: 'Second', password: 'password123' });
    await app.joinCommunity('second', projectId);
    await linkIdentity('second', '800');
    const second = { providerUserId: '800', login: 'second-gh' };
    const quests = {
      pass: await make('member'),
      claim: await make('other'),
      fence: await make('member'),
      size: await make('member'),
      ci: await make('second'),
      other: await make('second'),
      fork: await make('second'),
    };
    await app.setQuestGauntletSettings('owner', SLUG, quests.size, { sizeClass: 'S', maxChangedLines: 5, budgetReason: null });
    const parser = (additions: number, deletions = 0) => [{ path: 'src/parser.ts', previousPath: null, additions, deletions }];
    const failing = [{ name: 'test', status: 'completed', conclusion: 'failure' }];
    const table: Array<{ number: number; facts: Partial<Facts>; status: string | null; failed: string[] }> = [
      { number: 2, facts: { headRef: `quest/${quests.pass}`, files: parser(1, 1) }, status: 'PASSED', failed: [] },
      { number: 3, facts: { headRef: `quest/${quests.claim}`, files: parser(1) }, status: 'BOUNCED', failed: ['claim'] },
      { number: 4, facts: { headRef: `quest/${quests.fence}`, files: [{ path: 'docs/notes.md', previousPath: null, additions: 1, deletions: 0 }] }, status: 'BOUNCED', failed: ['fence'] },
      { number: 5, facts: { headRef: `quest/${quests.size}`, files: parser(10) }, status: 'PASSED', failed: [] },
      { number: 6, facts: { headRef: `quest/${quests.ci}`, author: second, files: parser(1), checks: failing }, status: 'BOUNCED', failed: ['ci'] },
      { number: 7, facts: { headRef: `quest/${quests.other}`, author: second, body: `Quest: https://tanduna.test/projects/${SLUG}/tasks/${quests.pass}`, files: parser(1) }, status: 'BOUNCED', failed: ['link'] },
      { number: 8, facts: { headRef: 'feature/no-quest', files: parser(1) }, status: null, failed: [] },
      { number: 9, facts: { headRef: `quest/${quests.fork}`, author: second, headSha: HEAD_B, files: parser(1) }, status: 'PASSED', failed: [] },
    ];
    for (const row of table) {
      const facts = pull({ number: row.number, ...row.facts });
      gate.putPullRequest(facts);
      const result = await deliver('pull_request', pullEvent(facts));
      if (row.status === null) {
        expect(result.gauntlet, `PR #${row.number}`).toEqual([]);
        continue;
      }
      expect(result.gauntlet, `PR #${row.number}`).toEqual([{ pullNumber: row.number, status: row.status, publishState: 'PUBLISHED' }]);
      const run = gate.published.at(-1)!;
      const failedKeys = (run.summary.match(/\*\*([A-Za-z ]+): FAIL\.\*\*/g) ?? []).map((item) => item.replace(/\*\*|: FAIL\./g, ''));
      expect(failedKeys, `PR #${row.number}`).toEqual(row.failed.map((key) => ({ link: 'Quest link', claim: 'Claim', fence: 'Fence', size: 'Size', ci: 'CI' })[key]));
    }
    expect(gate.published.find((run) => run.summary.includes('is claimed by'))!.summary).toContain('claimed by Other, not by this pull request’s author');
    expect(gate.published.find((run) => run.summary.includes('Size: warning'))!.summary).toContain('10 changed lines; the budget is 5');

    // PR #6: the fix is pushed (same quest, CI green) and the same pull request passes on its new head.
    const fixed = pull({ number: 6, headRef: `quest/${quests.ci}`, author: second, headSha: 'c'.repeat(40), files: [] });
    gate.putPullRequest(fixed);
    expect((await deliver('pull_request', pullEvent(fixed, 'synchronize'))).gauntlet).toEqual([{ pullNumber: 6, status: 'PASSED', publishState: 'PUBLISHED' }]);

    // PR #9 (fork): its CI run names no pull request; the stored head commit routes it, and nothing changed.
    const writes = gate.published.length;
    expect((await deliver('check_run', { action: 'completed', check_run: { name: 'test', head_sha: HEAD_B, pull_requests: [] } })).gauntlet).toEqual([
      { pullNumber: 9, status: 'PASSED', publishState: 'PUBLISHED' },
    ]);
    expect(gate.published).toHaveLength(writes);
  });
  /** Blocks each provider read after it fetched its facts until the test releases that read. */
  function stepReads() {
    const gates: Array<() => void> = [];
    const read = gate.readPullRequest.bind(gate);
    gate.readPullRequest = async (...args) => {
      const facts = await read(...args);
      await new Promise<void>((resolve) => gates.push(resolve));
      return facts;
    };
    return { waiting: () => gates.length, release: (index: number) => gates[index]!() };
  }

  it('writes nothing from a worker whose lease another worker took over', async () => {
    const facts = pull();
    gate.putPullRequest(facts);
    const reads = stepReads();
    const stalled = deliver('pull_request', pullEvent(facts));
    await vi.waitFor(() => expect(reads.waiting()).toBe(1));
    // The stalled worker outlived its lease and another one took the row.
    const rows = store();
    const takeover = Date.now() + GAUNTLET_LEASE_MS + 1;
    expect(await rows.acquirePull(REPO, 7, 'gls_successor', takeover, GAUNTLET_LEASE_MS)).not.toBeNull();
    reads.release(0);
    expect((await stalled).gauntlet).toEqual([{ pullNumber: 7, status: null, publishState: 'NONE', deferred: true }]);
    expect(gate.published).toEqual([]);
    expect((await rows.findPull(REPO, 7))!).toMatchObject({ evaluatedAt: null, publishState: 'NONE' });
  });

  it('never adopts the run of another pull request on the same head commit', async () => {
    const first = pull();
    gate.putPullRequest(first);
    await deliver('pull_request', pullEvent(first));
    // A second pull request from the same commit into another base branch.
    const second = pull({ number: 8, htmlUrl: 'https://github.com/fixture/project/pull/8' });
    gate.putPullRequest(second);
    await deliver('pull_request', pullEvent(second));
    expect(gate.published.map((run) => [run.checkRunId, run.existingCheckRunId, run.externalId])).toEqual([
      ['1', null, `github:${REPO}#7`],
      ['2', null, `github:${REPO}#8`],
    ]);
  });

  it('adopts a re-run whose write reached GitHub but whose answer was lost, instead of writing it twice', async () => {
    const facts = pull();
    gate.putPullRequest(facts);
    await deliver('pull_request', pullEvent(facts));
    const publish = gate.publishCheck.bind(gate);
    let loseAnswer = true;
    gate.publishCheck = async (...args) => {
      const result = await publish(...args);
      if (loseAnswer) {
        loseAnswer = false;
        throw new Error('socket hang up');
      }
      return result;
    };
    const rerun = { action: 'rerequested', check_run: { name: GAUNTLET_CHECK_NAME, head_sha: HEAD_A, pull_requests: [{ number: 7 }] } };
    expect((await deliver('check_run', rerun)).gauntlet).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'FAILED' }]);
    expect(await app.reconcileGauntlet()).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'PUBLISHED' }]);
    expect(gate.published.map((run) => [run.checkRunId, run.existingCheckRunId])).toEqual([
      ['1', null],
      ['2', null],
      ['2', '2'],
    ]);
    expect((await store().findPull(REPO, 7))!).toMatchObject({ checkRunId: '2', rerunSeq: null });
    expect(await app.reconcileGauntlet()).toEqual([]);
  });

  it('answers a request recorded mid-pass even when its clock is behind the holder', async () => {
    const facts = pull();
    gate.putPullRequest(facts);
    const reads = stepReads();
    const holder = deliver('pull_request', pullEvent(facts));
    await vi.waitFor(() => expect(reads.waiting()).toBe(1));
    // Another instance whose clock is behind (or the same millisecond) records a request.
    const rows = store();
    await rows.requestPull((await rows.findPull(REPO, 7))!, 1, false);
    reads.release(0);
    await vi.waitFor(() => expect(reads.waiting()).toBe(2));
    reads.release(1);
    expect((await holder).gauntlet).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'PUBLISHED' }]);
    const row = (await rows.findPull(REPO, 7))!;
    expect(row.evaluatedSeq).toBe(row.requestSeq);
    expect(await app.reconcileGauntlet()).toEqual([]);
  });

  it('leaves a request that arrived during the last allowed pass for reconcile', async () => {
    const facts = pull();
    gate.putPullRequest(facts);
    const reads = stepReads();
    const holder = deliver('pull_request', pullEvent(facts));
    // Every pass is overtaken by a newer delivery while it reads, up to the pass cap.
    for (let pass = 0; pass < 3; pass++) {
      await vi.waitFor(() => expect(reads.waiting()).toBe(pass + 1));
      await new Promise((resolve) => setTimeout(resolve, 2));
      if (pass < 2) expect((await deliver('pull_request', pullEvent(facts, 'edited'))).gauntlet[0]).toMatchObject({ deferred: true });
      // The last one comes from an instance whose clock is behind: a timestamp would call it answered.
      else await store().requestPull((await store().findPull(REPO, 7))!, 1, false);
      reads.release(pass);
    }
    await holder;
    const row = (await store().findPull(REPO, 7))!;
    expect(row.evaluatedSeq).toBeLessThan(row.requestSeq);
    const reconciled = app.reconcileGauntlet();
    await vi.waitFor(() => expect(reads.waiting()).toBe(4));
    reads.release(3);
    expect(await reconciled).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'PUBLISHED' }]);
  });
  /** Blocks each check-run write before it reaches GitHub until the test releases it. */
  function stepPublishes() {
    const gates: Array<() => void> = [];
    const publish = gate.publishCheck.bind(gate);
    gate.publishCheck = async (...args) => {
      await new Promise<void>((resolve) => gates.push(resolve));
      return publish(...args);
    };
    return { waiting: () => gates.length, release: (index: number) => gates[index]!() };
  }

  it('never records the write of a worker that lost its lease while publishing', async () => {
    const facts = pull();
    gate.putPullRequest(facts);
    const writes = stepPublishes();
    const stalled = deliver('pull_request', pullEvent(facts));
    await vi.waitFor(() => expect(writes.waiting()).toBe(1));
    const rows = store();
    expect(await rows.acquirePull(REPO, 7, 'gls_successor', Date.now() + GAUNTLET_LEASE_MS + 1, GAUNTLET_LEASE_MS)).not.toBeNull();
    writes.release(0);
    expect((await stalled).gauntlet).toEqual([{ pullNumber: 7, status: null, publishState: 'NONE', deferred: true }]);
    // The successor's view of the row is untouched: still PENDING, no run id from the stale worker.
    expect((await rows.findPull(REPO, 7))!).toMatchObject({ publishState: 'PENDING', checkRunId: null });
  });

  it('answers a second re-run pressed while the first one is being written', async () => {
    const facts = pull();
    gate.putPullRequest(facts);
    await deliver('pull_request', pullEvent(facts));
    const writes = stepPublishes();
    const rerun = { action: 'rerequested', check_run: { name: GAUNTLET_CHECK_NAME, head_sha: HEAD_A, pull_requests: [{ number: 7 }] } };
    const first = deliver('check_run', rerun);
    await vi.waitFor(() => expect(writes.waiting()).toBe(1));
    // The second press comes from an instance whose clock is behind.
    const rows = store();
    await rows.requestPull((await rows.findPull(REPO, 7))!, 1, true);
    writes.release(0);
    await vi.waitFor(() => expect(writes.waiting()).toBe(2));
    writes.release(1);
    expect((await first).gauntlet).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'PUBLISHED' }]);
    expect(gate.published.map((run) => [run.checkRunId, run.existingCheckRunId])).toEqual([
      ['1', null],
      ['2', null],
      ['3', null],
    ]);
    expect((await rows.findPull(REPO, 7))!.rerunSeq).toBeNull();
  });

  it('adopts a re-run write whose answer was lost after the pull request moved to a new head', async () => {
    const facts = pull();
    gate.putPullRequest(facts);
    await deliver('pull_request', pullEvent(facts));
    // A new commit lands; the re-run pressed on the old head's run is judged on the new head.
    gate.putPullRequest(pull({ headSha: HEAD_B }));
    const publish = gate.publishCheck.bind(gate);
    let loseAnswer = true;
    gate.publishCheck = async (...args) => {
      const result = await publish(...args);
      if (loseAnswer) {
        loseAnswer = false;
        throw new Error('socket hang up');
      }
      return result;
    };
    const rerun = { action: 'rerequested', check_run: { name: GAUNTLET_CHECK_NAME, head_sha: HEAD_A, pull_requests: [{ number: 7 }] } };
    expect((await deliver('check_run', rerun)).gauntlet).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'FAILED' }]);
    expect(await app.reconcileGauntlet()).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'PUBLISHED' }]);
    expect(gate.published.map((run) => [run.checkRunId, run.existingCheckRunId, run.headSha])).toEqual([
      ['1', null, HEAD_A],
      ['2', null, HEAD_B],
      ['2', '2', HEAD_B],
    ]);
  });

  it('answers a reopen recorded while the last pass saw the pull request closed', async () => {
    const closed = pull({ state: 'closed' });
    gate.putPullRequest(closed);
    await deliver('pull_request', pullEvent(pull()));
    expect((await store().findPull(REPO, 7))!.pullState).toBe('closed');
    // The reopen delivery found the row busy and only recorded its request.
    gate.putPullRequest(pull());
    const rows = store();
    await rows.requestPull((await rows.findPull(REPO, 7))!, Date.now(), false);
    expect(await app.reconcileGauntlet()).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'PUBLISHED' }]);
    expect((await rows.findPull(REPO, 7))!.pullState).toBe('open');
  });
  it('repairs the run GitHub shows when a late write left a newer run than the stored one', async () => {
    const facts = pull();
    gate.putPullRequest(facts);
    await deliver('pull_request', pullEvent(facts));
    // A worker that lost its lease mid-write lands a run with an old verdict after the successor finished.
    await gate.publishCheck(
      { installationId: 1, fullName: 'fixture/project', providerRepositoryId: REPO },
      { ...gate.published[0]!, existingCheckRunId: null, conclusion: 'failure', title: 'Stale verdict' },
    );
    expect(gate.published.at(-1)!.checkRunId).toBe('2');
    // Nothing changed in the pull request, yet the run readers see is repaired.
    expect((await deliver('pull_request', pullEvent(facts, 'edited'))).gauntlet).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'PUBLISHED' }]);
    expect(gate.published.at(-1)).toMatchObject({ checkRunId: '2', existingCheckRunId: '2', conclusion: 'success' });
    expect((await store().findPull(REPO, 7))!.checkRunId).toBe('2');
    const writes = gate.published.length;
    await deliver('pull_request', pullEvent(facts, 'edited'));
    expect(gate.published).toHaveLength(writes);
  });

  it('still answers a second re-run when the first one\'s write lost its answer', async () => {
    const facts = pull();
    gate.putPullRequest(facts);
    await deliver('pull_request', pullEvent(facts));
    const rows = store();
    const publish = gate.publishCheck.bind(gate);
    let first = true;
    gate.publishCheck = async (...args) => {
      if (!first) return publish(...args);
      first = false;
      // While the first re-run's write is out, the maintainer presses Re-run again; then the answer is lost.
      await rows.requestPull((await rows.findPull(REPO, 7))!, Date.now(), true);
      await publish(...args);
      throw new Error('socket hang up');
    };
    const rerun = { action: 'rerequested', check_run: { name: GAUNTLET_CHECK_NAME, head_sha: HEAD_A, pull_requests: [{ number: 7 }] } };
    // The same delivery finishes it: the failed write, the adoption, then the second press's own run.
    await deliver('check_run', rerun);
    // Run 2 answered the first press (adopted after the lost answer); run 3 answers the second.
    expect(gate.published.map((run) => [run.checkRunId, run.existingCheckRunId])).toEqual([
      ['1', null],
      ['2', null],
      ['2', '2'],
      ['3', null],
    ]);
    expect((await rows.findPull(REPO, 7))!).toMatchObject({ checkRunId: '3', rerunSeq: null, rerunAttemptSeq: null });
    expect(await app.reconcileGauntlet()).toEqual([]);
  });
  it('answers both re-runs with one new run when CI starts while a lost re-run write is recovered', async () => {
    const facts = pull();
    gate.putPullRequest(facts);
    await deliver('pull_request', pullEvent(facts));
    const rows = store();
    const publish = gate.publishCheck.bind(gate);
    let first = true;
    gate.publishCheck = async (...args) => {
      if (!first) return publish(...args);
      first = false;
      // A second press while the first re-run's write is out; then CI starts and the write's answer is lost.
      await rows.requestPull((await rows.findPull(REPO, 7))!, Date.now(), true);
      await publish(...args);
      gate.putPullRequest(pull({ checks: [{ name: 'test', status: 'in_progress', conclusion: null }] }));
      throw new Error('socket hang up');
    };
    const rerun = { action: 'rerequested', check_run: { name: GAUNTLET_CHECK_NAME, head_sha: HEAD_A, pull_requests: [{ number: 7 }] } };
    await deliver('check_run', rerun);
    // The lost write landed as completed run 2; waiting needs a new run, and that one run answers both presses.
    expect(gate.published.map((run) => [run.checkRunId, run.existingCheckRunId, run.status])).toEqual([
      ['1', null, 'completed'],
      ['2', null, 'completed'],
      ['3', null, 'in_progress'],
    ]);
    expect((await rows.findPull(REPO, 7))!).toMatchObject({ checkRunId: '3', rerunSeq: null, rerunAttemptSeq: null });
    expect(await app.reconcileGauntlet()).toEqual([]);
    expect(gate.published).toHaveLength(3);
  });
  it('gives a fresh re-run its own run even when an older late write drifted the latest run', async () => {
    const facts = pull();
    gate.putPullRequest(facts);
    await deliver('pull_request', pullEvent(facts));
    await gate.publishCheck(
      { installationId: 1, fullName: 'fixture/project', providerRepositoryId: REPO },
      { ...gate.published[0]!, existingCheckRunId: null, conclusion: 'failure', title: 'Stale verdict' },
    );
    const rerun = { action: 'rerequested', check_run: { name: GAUNTLET_CHECK_NAME, head_sha: HEAD_A, pull_requests: [{ number: 7 }] } };
    expect((await deliver('check_run', rerun)).gauntlet).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'PUBLISHED' }]);
    // Run 2 predates the press, so it is not the press's answer: run 3 is.
    expect(gate.published.map((run) => [run.checkRunId, run.existingCheckRunId])).toEqual([
      ['1', null],
      ['2', null],
      ['3', null],
    ]);
    expect((await store().findPull(REPO, 7))!).toMatchObject({ checkRunId: '3', rerunSeq: null });
  });

  it('reads GitHub once per delivery while reads fail, keeping a pending re-run for later', async () => {
    const facts = pull();
    gate.putPullRequest(facts);
    await deliver('pull_request', pullEvent(facts));
    const read = gate.readPullRequest.bind(gate);
    let reads = 0;
    let down = true;
    gate.readPullRequest = async (...args) => {
      reads += 1;
      if (down) throw new Error('GitHub timed out');
      return read(...args);
    };
    const rerun = { action: 'rerequested', check_run: { name: GAUNTLET_CHECK_NAME, head_sha: HEAD_A, pull_requests: [{ number: 7 }] } };
    await deliver('check_run', rerun);
    expect(reads).toBe(1);
    expect((await store().findPull(REPO, 7))!.rerunSeq).not.toBeNull();
    down = false;
    expect(await app.reconcileGauntlet()).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'PUBLISHED' }]);
    expect(gate.published.at(-1)).toMatchObject({ checkRunId: '2', existingCheckRunId: null });
  });
  it('still writes the re-run when GitHub refused it while an older drift was showing', async () => {
    const facts = pull();
    gate.putPullRequest(facts);
    await deliver('pull_request', pullEvent(facts));
    await gate.publishCheck(
      { installationId: 1, fullName: 'fixture/project', providerRepositoryId: REPO },
      { ...gate.published[0]!, existingCheckRunId: null, conclusion: 'failure', title: 'Stale verdict' },
    );
    // GitHub refuses the re-run's create before writing anything.
    gate.failNext.publish = new Error('Validation Failed');
    const rerun = { action: 'rerequested', check_run: { name: GAUNTLET_CHECK_NAME, head_sha: HEAD_A, pull_requests: [{ number: 7 }] } };
    expect((await deliver('check_run', rerun)).gauntlet).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'FAILED' }]);
    expect(await app.reconcileGauntlet()).toEqual([{ pullNumber: 7, status: 'PASSED', publishState: 'PUBLISHED' }]);
    // Run 2 was already there when the re-run was sent, so it is not its answer: run 3 is.
    expect(gate.published.map((run) => [run.checkRunId, run.existingCheckRunId])).toEqual([
      ['1', null],
      ['2', null],
      ['3', null],
    ]);
    expect((await store().findPull(REPO, 7))!).toMatchObject({ checkRunId: '3', rerunSeq: null, rerunAttemptSeq: null });
  });
});
