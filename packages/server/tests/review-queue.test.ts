import { beforeEach, describe, expect, it } from 'vitest';
import { createSeededTestApp, testQuery, type TestApp } from './helpers/test-app.js';

const HEAD = 'a'.repeat(40);
const NEXT = 'b'.repeat(40);

describe('review queue and Gauntlet notices', () => {
  let app: TestApp;
  let projectId: string;
  let taskId: string;

  beforeEach(async () => {
    app = await createSeededTestApp();
    projectId = (await app.createSeedProject('usr_bob', {
      name: 'Queue', slug: 'queue', tagline: 'Fixture', descriptionMarkdown: 'Fixture', visibility: 'PUBLIC', kind: 'OPEN_SOURCE',
    })).id;
    taskId = (await app.createTask('usr_bob', projectId, {
      title: 'Queue quest', goal: 'Goal', body: 'Body', acceptanceCriteria: ['Done'], repositoryId: null, baseSha: null,
      allowedPaths: [], prohibitedPaths: [], requiredCommands: [], networkPolicy: 'none', secretScope: [],
      maxExecutionPermissions: [], expectedArtifactType: null,
    })).id;
    for (const [userId, role] of [['usr_reviewer', 'MAINTAINER'], ['usr_observer', 'MEMBER']]) {
      await testQuery(
        'INSERT INTO project_members (project_id, user_id, role, sponsored, created_at) VALUES ($1, $2, $3, false, 1)',
        [projectId, userId, role],
      );
    }
    await testQuery(
      `INSERT INTO repositories (id, project_id, provider, installation_id, provider_repository_id, repository_node_id, owner_provider_id,
         owner_node_id, owner_login, name, full_name, html_url, default_branch, visibility, connected_by_user_id, created_at, refreshed_at)
       VALUES ('conn_queue', $1, 'github', 1, '4242', 'R', 'O', 'O', 'octo', 'queue', 'octo/queue', 'https://github.com/octo/queue', 'main', 'PUBLIC', 'usr_bob', 1, 1)`,
      [projectId],
    );
  });

  const pull = (number: number, over: Record<string, unknown> = {}) => {
    const row = {
      id: `gpr_${number}`, provider: 'github', provider_repository_id: '4242', pull_number: number, project_id: projectId,
      connection_id: 'conn_queue', task_id: taskId, title: `Pull ${number}`, html_url: `https://github.com/octo/queue/pull/${number}`,
      pull_state: 'open', draft: false, head_sha: HEAD, author_login: 'omar', author_provider_user_id: '700', status: 'PASSED',
      checks: '[]', changed_lines: 40, budget: 600, evaluated_sha: HEAD, requested_at: 1, evaluated_at: number * 10,
      // GitHub confirmed the check run: the only state a pass is offered for review in.
      publish_state: 'PUBLISHED', check_run_id: String(number), check_run_sha: HEAD, published_at: number * 10,
      created_at: 1, updated_at: number * 10, ...over,
    };
    const columns = Object.keys(row);
    return testQuery(
      `INSERT INTO gauntlet_pulls (${columns.join(', ')}) VALUES (${columns.map((_, index) => `$${index + 1}`).join(', ')})`,
      Object.values(row),
    );
  };
  const touch = () => testQuery("UPDATE gauntlet_pulls SET updated_at = updated_at + 1 WHERE id = 'gpr_3'");
  const notices = (userId: string) =>
    testQuery<{ title: string; target_url: string }>(
      "SELECT title, target_url FROM notifications WHERE user_id = $1 AND category = 'REVIEW' ORDER BY created_at, id",
      [userId],
    );
  const linkGitHub = (userId: string) =>
    testQuery(
      `INSERT INTO source_control_identities (id, user_id, provider, provider_user_id, provider_node_id, login, created_at, refreshed_at)
       VALUES ('sci_queue', $1, 'github', '700', 'U_700', 'omar', 1, 1)`,
      [userId],
    );
  const bounced = 'The Gauntlet bounced your pull request';
  const putInOrganization = async (userId: string, role: string) => {
    await testQuery("INSERT INTO organizations (id, slug, name, billing_account_id, created_at) VALUES ('org_queue', 'queue-org', 'Queue Org', 'none', 1)");
    await testQuery("INSERT INTO org_members (organization_id, user_id, role) VALUES ('org_queue', $1, $2)", [userId, role]);
    await testQuery("UPDATE projects SET organization_id = 'org_queue' WHERE id = $1", [projectId]);
  };

  it('counts every confirmed pull before the detail cap and keeps older open work visible', async () => {
    await app.publishQuest('usr_bob', taskId);
    await pull(1, { author_login: 'Omar' });
    await pull(2, { draft: true, author_login: 'luna', checks: JSON.stringify([{ key: 'ci', status: 'pass', summary: 'One CI check passed.', details: [] }]) });
    await pull(3, { evaluated_sha: NEXT, author_login: null, checks: JSON.stringify([{ key: 'ci', status: 'pass', summary: 'Old result', details: [] }]) });
    await pull(4, { pull_state: 'closed', status: 'BOUNCED' });
    await pull(5, { task_id: null });
    for (let number = 6; number <= 55; number++) await pull(number, { pull_state: 'merged' });

    const view = await app.getQuestGauntlet('queue', taskId, null);
    expect(view.activity).toEqual({
      total: 54, open: 3, drafts: 1, merged: 50, closed: 1, authors: 2, unknownAuthors: 1,
      openPassed: 2, reviewable: 1, oldestPass: 10, ciPassed: 1, openBounced: 0, mergedReference: null,
    });
    expect(view.pulls).toHaveLength(50);
    expect(view.pulls.slice(0, 3).map((pr) => pr.number)).toEqual([3, 2, 1]);
    expect(view.pulls[0]).toMatchObject({
      status: null, checks: [], changedLines: null, budget: null, evaluatedAt: null, publishState: 'NONE',
    });
    expect(view.pulls[1]).toMatchObject({ draft: true, status: 'PASSED' });
    expect(view.pulls[2]).toMatchObject({ draft: false, status: 'PASSED' });
    expect(JSON.stringify(view)).not.toContain('Old result');
    expect(JSON.stringify(view)).not.toContain('authorProviderUserId');
    expect(JSON.stringify(view)).not.toContain('conn_queue');
  });

  it('checks a completion reference and a bounced head even outside the detail page', async () => {
    taskId = (await app.createTask('usr_bob', projectId, {
      title: 'Check a recorded reference', goal: 'Goal', body: 'Body', acceptanceCriteria: ['Done'], repositoryId: 'conn_queue', baseSha: HEAD,
      allowedPaths: ['src/**'], prohibitedPaths: [], requiredCommands: [], networkPolicy: 'none', secretScope: [],
      maxExecutionPermissions: [], expectedArtifactType: 'pull_request',
    })).id;
    await app.publishQuest('usr_bob', taskId);
    await pull(1, { pull_state: 'merged' });
    await pull(2, { status: 'BOUNCED' });
    await pull(3, { status: 'BOUNCED', evaluated_sha: NEXT });
    await testQuery(
      `INSERT INTO gauntlet_pulls (id, provider, provider_repository_id, pull_number, project_id, connection_id, task_id,
          title, html_url, pull_state, draft, head_sha, requested_at, publish_state, created_at, updated_at)
       SELECT 'gpr_'||i, 'github', '4242', i, $1, 'conn_queue', $2, 'Current work', 'https://github.com/octo/queue/pull/'||i,
          'open', false, $3, 100, 'NONE', 100, 100+i FROM generate_series(4,53) AS i`,
      [projectId, taskId, HEAD],
    );
    const open = await app.getQuestGauntlet('queue', taskId, null);
    expect(open.pulls.map((pr) => pr.number)).toEqual(Array.from({ length: 50 }, (_, i) => 53 - i));
    expect(open.activity).toMatchObject({ total: 53, openBounced: 1, mergedReference: null });
    await app.markQuestDone('usr_bob', taskId, 1);
    expect((await app.getQuestGauntlet('queue', taskId, null)).activity.mergedReference).toBe(1);
    await testQuery("UPDATE gauntlet_pulls SET provider_repository_id='5678' WHERE id='gpr_1'");
    expect((await app.getQuestGauntlet('queue', taskId, null)).activity.mergedReference).toBeNull();
  });

  it('counts no draft-quest activity for an anonymous reader', async () => {
    await pull(1);
    await expect(app.getQuestGauntlet('queue', taskId, null)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const visible = await app.getQuestGauntlet('queue', taskId, 'usr_bob');
    expect(visible.activity).toMatchObject({ open: 1, total: 1 });
  });

  it('distinguishes a quest with no pulls from a hidden quest', async () => {
    await app.publishQuest('usr_bob', taskId);
    const visible = await app.getQuestGauntlet('queue', taskId, null);
    expect(visible.activity).toEqual({
      total: 0, open: 0, drafts: 0, merged: 0, closed: 0, authors: 0, unknownAuthors: 0,
      openPassed: 0, reviewable: 0, oldestPass: null, ciPassed: 0, openBounced: 0, mergedReference: null,
    });
    expect(visible.pulls).toEqual([]);
  });

  it('lists what passed on its current head, longest wait first, to maintainers only', async () => {
    await pull(4);
    await pull(2, { checks: JSON.stringify([{ key: 'ci', status: 'pass', summary: 'Skip check prose.', details: ['path.ts'] }]) });
    await pull(5, { draft: true });
    await pull(6, { status: 'BOUNCED' });
    await pull(7, { pull_state: 'merged' });
    await pull(8, { evaluated_sha: NEXT }); // The verdict is for another head.
    await pull(9, { task_id: null });

    const queue = await app.listReviewQueue('usr_bob');
    expect(queue.map((item) => item.pullNumber)).toEqual([2, 4]);
    expect(queue[0]).toEqual({
      projectSlug: 'queue', projectName: 'Queue', taskId, questTitle: 'Queue quest', pullNumber: 2, title: 'Pull 2',
      htmlUrl: 'https://github.com/octo/queue/pull/2', authorLogin: 'omar', changedLines: 40, budget: 600, passedAt: 20,
      evidence: { headSha: HEAD, checks: [{ key: 'ci', status: 'pass' }], publishState: 'PUBLISHED' },
    });
    expect((await app.listReviewQueue('usr_reviewer')).map((item) => item.pullNumber)).toEqual([2, 4]);
    expect(await app.listReviewQueue('usr_observer')).toEqual([]);
    const other = await app.getPublicProject('neon-colony', 'usr_bob');
    expect(await app.listReviewQueue('usr_bob', other.id)).toEqual([]);
    expect(await app.listReviewQueue('usr_bob', projectId)).toEqual(queue);
    expect(await app.listReviewQueue('usr_observer', projectId)).toEqual([]);
    expect(await app.countReviewQueue('usr_reviewer')).toBe(2);
    expect(await app.countReviewQueue('usr_observer')).toBe(0);
  });

  it('offers a pass for review only while it answers the latest request and GitHub shows its check', async () => {
    await app.publishQuest('usr_bob', taskId);
    await pull(1);
    await pull(2, { publish_state: 'FAILED' });
    await pull(3, { publish_state: 'PENDING' });
    await pull(4, { publish_state: 'NONE', check_run_id: null, check_run_sha: null, published_at: null });
    await pull(5, { request_seq: 2, evaluated_seq: 1 });
    const listed = async () => (await app.listReviewQueue('usr_bob')).map((item) => item.pullNumber);
    const ready = async () => (await notices('usr_bob')).filter((notice) => notice.title === 'Ready for review').length;

    expect(await listed()).toEqual([1]);
    expect(await app.countReviewQueue('usr_bob')).toBe(1);
    // The quest page still counts every pass on a current head; only what is offered for review narrows.
    expect((await app.getQuestGauntlet('queue', taskId, null)).activity).toMatchObject({ openPassed: 5, reviewable: 1, oldestPass: 10 });
    expect(await ready()).toBe(1);

    // The check reaches GitHub, then the pending request is answered: each is told once, then never again.
    await testQuery("UPDATE gauntlet_pulls SET publish_state = 'PUBLISHED' WHERE id = 'gpr_2'");
    expect(await listed()).toEqual([1, 2]);
    expect(await ready()).toBe(2);
    await testQuery("UPDATE gauntlet_pulls SET evaluated_seq = 2 WHERE id = 'gpr_5'");
    expect(await listed()).toEqual([1, 2, 5]);
    expect(await ready()).toBe(3);
    await testQuery('UPDATE gauntlet_pulls SET updated_at = updated_at + 1');
    expect(await ready()).toBe(3);

    // A request nobody answered yet takes the pass back out.
    await testQuery("UPDATE gauntlet_pulls SET request_seq = request_seq + 1 WHERE id = 'gpr_1'");
    expect(await listed()).toEqual([2, 5]);
    expect(await app.countReviewQueue('usr_bob')).toBe(2);
  });

  it('does not offer or announce a pass whose confirmed check run is on another commit', async () => {
    await app.publishQuest('usr_bob', taskId);
    const OTHER = 'c'.repeat(40);
    // Saved before the Gauntlet republished on reopening: passed on this head, but GitHub's check is on an older one.
    await pull(1, { check_run_sha: OTHER });
    const listed = async () => (await app.listReviewQueue('usr_bob')).map((item) => item.pullNumber);
    const ready = async () => (await notices('usr_bob')).filter((notice) => notice.title === 'Ready for review').length;

    expect(await listed()).toEqual([]);
    expect(await app.countReviewQueue('usr_bob')).toBe(0);
    const view = await app.getQuestGauntlet('queue', taskId, 'usr_bob');
    expect(view.activity).toMatchObject({ openPassed: 1, reviewable: 0, oldestPass: null });
    expect(await ready()).toBe(0);
    // Readers compare the commit of the check run; no answer carries it.
    expect(JSON.stringify(view)).not.toContain(OTHER);

    await testQuery("UPDATE gauntlet_pulls SET check_run_sha = head_sha WHERE id = 'gpr_1'");
    expect(await listed()).toEqual([1]);
    expect(await app.countReviewQueue('usr_bob')).toBe(1);
    expect(await ready()).toBe(1);
    await testQuery("UPDATE gauntlet_pulls SET updated_at = updated_at + 1 WHERE id = 'gpr_1'");
    expect(await ready()).toBe(1);
    expect(JSON.stringify(await app.listReviewQueue('usr_bob'))).not.toMatch(/check_?run/i);
  });

  it('pages through every eligible head once, oldest first, with tied pass times in a fixed order', async () => {
    const eligible = (prefix: string, project: string, connection: string, repository: string, task: string, count: number, firstAt: number) =>
      testQuery(
        `INSERT INTO gauntlet_pulls (id, provider, provider_repository_id, pull_number, project_id, connection_id, task_id, title, html_url,
           pull_state, draft, head_sha, author_login, status, checks, changed_lines, budget, evaluated_sha, requested_at, evaluated_at,
           publish_state, check_run_id, check_run_sha, published_at, created_at, updated_at)
         SELECT $1 || lpad(i::text, 3, '0'), 'github', $4, i, $2, $3, $5, 'Pull ' || i, 'https://github.com/octo/' || $1 || '/pull/' || i,
           'open', false, $6, 'omar', 'PASSED', '[]', 40, 600, $6, 1, $7::bigint + i / 5, 'PUBLISHED', i::text, $6, 1, 1, 1
           FROM generate_series(1, $8::int) AS i`,
        [prefix, project, connection, repository, task, HEAD, firstAt, count],
      );
    // 250 eligible heads here, pass times tied in fives, behind 120 older ones in a project only usr_bob maintains.
    await eligible('gpr_q', projectId, 'conn_queue', '4242', taskId, 250, 5000);
    await pull(901, { draft: true });
    await pull(902, { evaluated_sha: NEXT });
    await pull(903, { publish_state: 'FAILED' });
    const busy = await app.createSeedProject('usr_bob', {
      name: 'Busy', slug: 'busy', tagline: 'Fixture', descriptionMarkdown: 'Fixture', visibility: 'PUBLIC', kind: 'OPEN_SOURCE',
    });
    const busyTask = await app.createTask('usr_bob', busy.id, {
      title: 'Busy quest', goal: 'Goal', body: 'Body', acceptanceCriteria: ['Done'], repositoryId: null, baseSha: null,
      allowedPaths: [], prohibitedPaths: [], requiredCommands: [], networkPolicy: 'none', secretScope: [],
      maxExecutionPermissions: [], expectedArtifactType: null,
    });
    await testQuery(
      `INSERT INTO repositories (id, project_id, provider, installation_id, provider_repository_id, repository_node_id, owner_provider_id,
         owner_node_id, owner_login, name, full_name, html_url, default_branch, visibility, connected_by_user_id, created_at, refreshed_at)
       VALUES ('conn_busy', $1, 'github', 1, '4343', 'R2', 'O', 'O', 'octo', 'busy', 'octo/busy', 'https://github.com/octo/busy', 'main', 'PUBLIC', 'usr_bob', 1, 1)`,
      [busy.id],
    );
    await eligible('gpr_b', busy.id, 'conn_busy', '4343', busyTask.id, 120, 10);
    // The head that closes the first page carries every mark a row id may hold: its cursor must still be accepted.
    await testQuery("UPDATE gauntlet_pulls SET id = 'gpr_q100.a:b-c' WHERE id = 'gpr_q100'");

    const walk = async (userId: string, scope?: string) => {
      const seen: string[] = [];
      const sizes: number[] = [];
      let after: string | null = null;
      do {
        const page = await app.listReviewQueuePage(userId, { ...(scope ? { projectId: scope } : {}), after });
        seen.push(...page.items.map((item) => `${item.projectSlug}#${item.pullNumber}`));
        sizes.push(page.items.length);
        after = page.nextCursor;
      } while (after !== null);
      return { seen, sizes };
    };
    const inOrder = (slug: string, count: number) => Array.from({ length: count }, (_, index) => `${slug}#${index + 1}`);

    // The project's own queue is never crowded out by the busier project, and ties keep one order across pages.
    const own = await walk('usr_bob', projectId);
    expect(own.sizes).toEqual([100, 100, 50]);
    expect(own.seen).toEqual(inOrder('queue', 250));
    // Across projects: each head once, the oldest first.
    const all = await walk('usr_bob');
    expect(all.sizes).toEqual([100, 100, 100, 70]);
    expect(all.seen).toEqual([...inOrder('busy', 120), ...inOrder('queue', 250)]);
    // A maintainer of one project never pages into the other; an observer has no pages at all.
    expect((await walk('usr_reviewer')).seen).toEqual(inOrder('queue', 250));
    expect(await app.listReviewQueuePage('usr_observer', { projectId })).toEqual({ items: [], nextCursor: null });

    // The first page is what the existing list returns, and a cursor this server never issued is refused.
    expect((await app.listReviewQueue('usr_bob', projectId)).map((item) => item.pullNumber)).toEqual(Array.from({ length: 100 }, (_, index) => index + 1));
    await expect(app.listReviewQueuePage('usr_bob', { after: 'not-a-cursor' })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(await app.countReviewQueue('usr_bob')).toBe(370);
  });

  it('still tells the author about a bounce before its check reaches GitHub', async () => {
    await linkGitHub('usr_observer');
    await pull(3, { status: 'BOUNCED', publish_state: 'FAILED', request_seq: 2, evaluated_seq: 1 });

    expect(await notices('usr_observer')).toEqual([{ title: bounced, target_url: `/projects/queue/tasks/${taskId}` }]);
  });

  it('tells each maintainer once per head that a pull request is ready', async () => {
    await pull(3);
    await touch();

    // The database writes this link (migration 0080); the web app redirects it to /review.
    const ready = { title: 'Ready for review', target_url: '/app/review' };
    expect(await notices('usr_bob')).toEqual([ready]);
    expect(await notices('usr_reviewer')).toEqual([ready]);
    expect(await notices('usr_observer')).toEqual([]);

    // A new head is announced once its own check run is confirmed, not while the run is still on the old one.
    await testQuery("UPDATE gauntlet_pulls SET head_sha = $1, evaluated_sha = $1 WHERE id = 'gpr_3'", [NEXT]);
    expect(await notices('usr_bob')).toHaveLength(1);
    await testQuery("UPDATE gauntlet_pulls SET check_run_sha = $1 WHERE id = 'gpr_3'", [NEXT]);
    expect(await notices('usr_bob')).toHaveLength(2);
  });

  it('keeps the wait of a head that is judged again', async () => {
    await pull(3);
    await pull(4);
    await testQuery("UPDATE gauntlet_pulls SET status = 'PENDING', evaluated_at = 800 WHERE id = 'gpr_3'");
    await testQuery("UPDATE gauntlet_pulls SET status = 'PASSED', evaluated_at = 900 WHERE id = 'gpr_3'");
    expect((await app.listReviewQueue('usr_bob')).map((item) => [item.pullNumber, item.passedAt])).toEqual([[3, 30], [4, 40]]);

    // A new head starts waiting when it passes.
    await testQuery("UPDATE gauntlet_pulls SET head_sha = $1, evaluated_sha = $1, check_run_sha = $1, evaluated_at = 950 WHERE id = 'gpr_3'", [NEXT]);
    expect((await app.listReviewQueue('usr_bob')).map((item) => [item.pullNumber, item.passedAt])).toEqual([[4, 40], [3, 950]]);
  });

  it('also tells the admins of the organization that owns the project', async () => {
    await putInOrganization('usr_private-member', 'ORG_ADMIN');
    await pull(3);

    expect(await notices('usr_private-member')).toEqual([{ title: 'Ready for review', target_url: '/app/review' }]);
  });

  it('does not tell an organization admin about a draft they cannot open', async () => {
    await putInOrganization('usr_private-member', 'ORG_ADMIN');
    await testQuery("UPDATE projects SET status = 'DRAFT' WHERE id = $1", [projectId]);
    await pull(3);

    expect(await notices('usr_private-member')).toEqual([]);
    expect(await notices('usr_bob')).toHaveLength(1);
  });

  it('tells an author who reads a private project through its organization', async () => {
    await putInOrganization('usr_private-member', 'ORG_MEMBER');
    await linkGitHub('usr_private-member');
    await testQuery("UPDATE projects SET visibility = 'PRIVATE' WHERE id = $1", [projectId]);
    await pull(3, { status: 'BOUNCED' });

    expect(await notices('usr_private-member')).toEqual([{ title: bounced, target_url: `/projects/queue/tasks/${taskId}` }]);
  });

  it('tells the author once per head that their pull request bounced, and links the page that says why', async () => {
    await linkGitHub('usr_observer');
    await pull(3, { status: 'BOUNCED' });
    await touch();

    expect(await notices('usr_observer')).toEqual([{ title: bounced, target_url: `/projects/queue/tasks/${taskId}` }]);
    expect(await notices('usr_bob')).toEqual([]);
  });

  it('links the pull request when it bounced without naming a quest', async () => {
    await linkGitHub('usr_observer');
    await pull(3, { status: 'BOUNCED', task_id: null });

    expect(await notices('usr_observer')).toEqual([{ title: bounced, target_url: 'https://github.com/octo/queue/pull/3' }]);
  });

  it('says nothing about a draft project to an author who is not in it', async () => {
    await linkGitHub('usr_private-member');
    await testQuery("UPDATE projects SET status = 'DRAFT' WHERE id = $1", [projectId]);
    await pull(3, { status: 'BOUNCED' });

    expect(await notices('usr_private-member')).toEqual([]);
  });
});
