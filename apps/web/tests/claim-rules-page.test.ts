import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSeededTestApp, testQuery, type TestApp } from '../../../packages/server/tests/helpers/test-app';

const mock = vi.hoisted(() => ({ app: vi.fn(), actor: vi.fn() }));
vi.mock('../lib/app-instance', () => ({ getApp: mock.app, saveApp: async () => {} }));
vi.mock('../lib/actor', () => ({ currentActor: mock.actor, requireActor: mock.actor }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));

const fields = {
  title: 'Add a night theme',
  goal: 'The site is readable at night.',
  body: 'Add a night theme from the same tokens.',
  acceptanceCriteria: ['Every page passes AA contrast at night.'],
  repositoryId: null,
  baseSha: null,
  allowedPaths: ['apps/web/**'],
  prohibitedPaths: [],
  requiredCommands: ['pnpm test'],
  networkPolicy: 'none' as const,
  secretScope: [],
  maxExecutionPermissions: [],
  expectedArtifactType: 'pull_request',
};

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries({ slug: 'neon-colony', ...values })) data.set(name, value);
  return data;
}

describe('claim rules on the web', () => {
  let app: TestApp;
  let projectId: string;
  let alice: Awaited<ReturnType<TestApp['signIn']>>['user'];
  let bob: typeof alice;
  beforeAll(() => vi.stubGlobal('React', React));
  beforeEach(async () => {
    app = await createSeededTestApp();
    mock.app.mockResolvedValue(app);
    projectId = (await app.getProjectBySlug('neon-colony', 'usr_bob')).id;
    // Alice has an account but has not joined the project; Bob owns it.
    alice = (await app.signIn('alice@local.test', 'password123')).user;
    bob = (await app.signIn('bob@local.test', 'password123')).user;
  });

  // Published before publication needed a connected repository: such quests exist and name none.
  const quest = async (title = fields.title) => {
    const task = await app.createTask('usr_bob', projectId, { ...fields, title });
    await testQuery("UPDATE task_publication_entries SET state = 'PUBLISHED' WHERE task_id = $1", [task.id]);
    return task;
  };
  const page = async (viewer: typeof alice, taskId: string, notice?: string) => {
    const { default: Page } = await import('../app/projects/[projectSlug]/quests/[taskId]/page');
    mock.actor.mockResolvedValue(viewer);
    return renderToStaticMarkup(await Page({ params: Promise.resolve({ projectSlug: 'neon-colony', taskId }), searchParams: Promise.resolve(notice ? { notice } : {}) }));
  };

  it('offers the claim to someone who has not joined the project', async () => {
    expect(await page(alice, (await quest()).id)).toContain('Join the project and claim');
  });

  it('preserves the action result when the same quest rerenders after joining', async () => {
    const { default: Page } = await import('../app/projects/[projectSlug]/quests/[taskId]/page');
    const task = await quest();
    mock.actor.mockResolvedValue(alice);
    const ticket = async () => {
      const content = await Page({ params: Promise.resolve({ projectSlug: 'neon-colony', taskId: task.id }), searchParams: Promise.resolve({}) });
      return React.Children.only(content.props.children) as React.ReactElement;
    };
    const before = await ticket();
    expect(renderToStaticMarkup(before)).toContain('Join the project and claim');
    await app.joinCommunity(alice.id, projectId);
    const after = await ticket();
    expect(renderToStaticMarkup(after)).toContain('Claim this quest');
    // A different React key discards useActionState when a saved join revalidates the page.
    expect(after.key).toBe(before.key);
  });

  it('reports the claim window without promising GitHub checks on standalone work', async () => {
    const task = await quest();
    await app.claimTask('usr_alice', task.id);
    const holder = await page(alice, task.id);
    expect(holder).toContain('48-hour claim window ends');
    expect(holder).toContain('Ask a maintainer');
    expect(holder).toContain('Release this quest');
    expect(holder).not.toContain('unless a pull request is open or merged');
  });

  async function connectedQuest() {
    // Only a matching quest and repository can secure the claim through a pull request.
    await testQuery(
      `INSERT INTO repositories (id, project_id, provider, installation_id, provider_repository_id, repository_node_id, owner_provider_id,
         owner_node_id, owner_login, name, full_name, html_url, default_branch, visibility, connected_by_user_id, created_at, refreshed_at)
       VALUES ('claim_repo', $1, 'github', 1, '4343', 'R', 'O', 'O', 'octo', 'tide', 'octo/tide', 'https://github.com/octo/tide', 'main', 'PUBLIC', 'usr_bob', 1, 1)`,
      [projectId],
    );
    return app.createTask('usr_bob', projectId, { ...fields, repositoryId: 'claim_repo' }, { publish: true });
  }

  it('puts the matching public merge above its original claim and suppresses stale confirmations', async () => {
    const task = await connectedQuest();
    await app.claimTask('usr_alice', task.id, 'Review remains pending.');
    const sha = 'acb102d8'.repeat(5);
    const at = Date.UTC(2026, 11, 12, 9);
    await testQuery(
      `INSERT INTO gauntlet_pulls (id, provider, provider_repository_id, pull_number, project_id, connection_id, task_id, title,
         html_url, pull_state, draft, head_sha, author_login, status, checks, changed_lines, budget, evaluated_sha, requested_at,
         evaluated_at, publish_state, created_at, updated_at, check_run_id, check_run_sha, published_at)
       VALUES ('outcome', 'github', '4343', 22, $1, 'claim_repo', $2, 'Add a night theme', 'https://github.com/octo/tide/pull/22',
         'merged', false, $3, 'marin', 'PASSED', '[]', 40, 600, $3, 1, $4, 'PUBLISHED', 1, $4, '999', $3, $4)`,
      [projectId, task.id, sha, at - 1000],
    );
    // Insert the same record shape as the service. The real database trigger closes the quest.
    await testQuery(
      `INSERT INTO quest_records (id, user_id, project_id, task_id, provider, provider_repository_id, pull_number,
         html_url, merged_sha, merged_at, recorded_at)
       VALUES ('verified', 'usr_alice', $1, $2, 'github', '4343', 22, 'https://github.com/octo/tide/pull/22', $3, $4, $5)`,
      [projectId, task.id, sha, at, at + 86_400_000],
    );
    const html = await page(bob, task.id, 'released');
    expect(html).toContain('data-stamp="merged">Merged<');
    const ticket = html.split('data-stamp="merged"')[1]!.split('The site is readable at night.')[0]!;
    expect(ticket).toContain('href="https://github.com/octo/tide/pull/22"');
    expect(ticket).toContain('PR #22');
    expect(ticket).toContain('Dec 12, 2026');
    expect(ticket).toContain('@marin');
    expect(ticket).toContain('acb102d8');
    expect(ticket).toContain('PR head');
    expect(ticket).not.toContain('Merge commit');
    expect(ticket).toContain(`href="/u/${alice.username}#record-title"`);
    expect(ticket.indexOf('PR #22')).toBeLessThan(ticket.indexOf('Claim history'));
    expect(ticket).toMatch(/<details(?![^>]*\bopen\b)[^>]*>[\s\S]*?Claim history[\s\S]*?Review remains pending\.[\s\S]*?<\/details>/);
    expect(html).not.toContain('The quest is open again.');
    expect(html).not.toContain('Release their claim');
    expect(await page(alice, task.id, 'published')).not.toContain('It is on the quest board for anyone to claim.');
    expect(await page(bob, task.id, 'done')).not.toContain('<b>Marked done.</b>');
  });

  it('says how long a claim lasts', async () => {
    const task = await connectedQuest();
    const before = await page(alice, task.id);
    expect(before).toContain('href="/me/settings#github-account-title"');
    expect(before).toContain('href="https://github.com/octo/tide"');
    await app.claimTask('usr_alice', task.id);
    const holder = await page(alice, task.id);
    expect(holder).toContain('unless a pull request is open or merged');
    expect(holder).toContain('your linked GitHub account');
    expect(await page(bob, task.id)).toContain('the holder’s linked GitHub account');
  });

  it('says why a fourth claim is refused', async () => {
    for (const title of ['One', 'Two', 'Three']) await app.claimTask('usr_alice', (await quest(title)).id);
    const fourth = form({ taskId: (await quest('Four')).id });
    mock.actor.mockResolvedValue(alice);
    const { publicClaimAction } = await import('../app/projects/[projectSlug]/quests/[taskId]/claim-action');
    await expect(publicClaimAction({ status: 'idle' }, fourth)).resolves.toMatchObject({ status: 'error', message: expect.stringContaining('three quests') });
  });

  it('lets a maintainer release a claim someone else holds, from the same page', async () => {
    const task = await quest();
    await app.claimTask('usr_alice', task.id);
    const controls = await page(bob, task.id);
    expect(controls).toContain('Release their claim');
    expect(controls).toMatch(/name="claimVersion" value="[0-9a-f]{64}"/);
    expect(await page(alice, task.id)).not.toContain('name="claimVersion"');
    expect(await page(alice, task.id)).not.toContain('Release their claim');
  });

  it('says what the last action did, and nothing for a notice it does not know', async () => {
    const task = await quest();
    expect(await page(bob, task.id, 'published')).toContain('<b>Published.</b>');
    expect(await page(bob, task.id, 'constructor')).not.toContain('td-notice mb-4');
  });

  it('lets a maintainer mark a quest done with the pull request that merged it', async () => {
    const task = await quest();
    expect(await page(alice, task.id)).not.toContain('Mark done');
    expect(await page(bob, task.id)).toContain('Mark done');

    const { markDoneAction } = await import('../app/projects/[projectSlug]/quests/[taskId]/actions');
    mock.actor.mockResolvedValue(bob);
    await expect(markDoneAction(form({ taskId: task.id, pullNumber: '12' }))).rejects.toMatchObject({ digest: expect.stringContaining('notice=done') });

    const html = await page(bob, task.id);
    expect(html).toContain('Marked done with pull request #12');
    expect(html).not.toContain('Merged in pull request #12');
    expect(html).not.toContain('Mark done');
    expect(html).not.toContain('Claim this quest');
    expect(html).not.toContain('Join the project and claim');
  });
});
