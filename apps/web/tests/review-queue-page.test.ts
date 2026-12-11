import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createSeededTestApp, testQuery } from '../../../packages/server/tests/helpers/test-app';
import ReviewPage from '../app/review/page';

const mock = vi.hoisted(() => ({ app: vi.fn(), actor: vi.fn() }));
vi.mock('../lib/app-instance', () => ({ getApp: mock.app }));
vi.mock('../lib/actor', () => ({ currentActor: mock.actor }));
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => '/review',
}));

beforeAll(() => vi.stubGlobal('React', React));
afterAll(() => vi.unstubAllGlobals());

const page = async (viewer: string | null) => {
  mock.actor.mockResolvedValue(viewer ? { id: viewer, displayName: viewer, username: viewer } : null);
  return renderToStaticMarkup(await ReviewPage());
};

describe('review page', () => {
  it('shows a maintainer what passed, with a way to GitHub and to the quest', async () => {
    const app = await createSeededTestApp();
    mock.app.mockResolvedValue(app);
    const project = await app.getProjectBySlug('neon-colony', 'usr_bob');
    const quest = await app.createTask('usr_bob', project.id, {
      title: 'Fix the tide table', goal: 'Goal', body: 'Body', acceptanceCriteria: ['Done'], repositoryId: null, baseSha: null,
      allowedPaths: [], prohibitedPaths: [], requiredCommands: [], networkPolicy: 'none', secretScope: [],
      maxExecutionPermissions: [], expectedArtifactType: null,
    });
    await testQuery(
      `INSERT INTO repositories (id, project_id, provider, installation_id, provider_repository_id, repository_node_id, owner_provider_id,
         owner_node_id, owner_login, name, full_name, html_url, default_branch, visibility, connected_by_user_id, created_at, refreshed_at)
       VALUES ('conn_review', $1, 'github', 1, '4343', 'R', 'O', 'O', 'octo', 'tide', 'octo/tide', 'https://github.com/octo/tide', 'main', 'PUBLIC', 'usr_bob', 1, 1)`,
      [project.id],
    );

    expect(await page('usr_bob')).toContain('Nothing waits for review.');

    await testQuery(
      `INSERT INTO gauntlet_pulls (id, provider, provider_repository_id, pull_number, project_id, connection_id, task_id, title, html_url,
         pull_state, draft, head_sha, author_login, status, checks, changed_lines, budget, evaluated_sha, requested_at, evaluated_at, publish_state, created_at, updated_at)
       VALUES ('gpr_review', 'github', '4343', 12, $1, 'conn_review', $2, 'Correct the tide offsets', 'https://github.com/octo/tide/pull/12',
         'open', false, $3, 'omar', 'PASSED', '[]', 40, 600, $3, 1, $4, 'NONE', 1, $4)`,
      [project.id, quest.id, 'a'.repeat(40), Date.now() - 3 * 60 * 60 * 1000],
    );

    const shown = await page('usr_bob');
    expect(shown).toContain('href="https://github.com/octo/tide/pull/12/files"');
    expect(shown).toContain('Review files');
    expect(shown).toContain('Correct the tide offsets');
    expect(shown).toContain(`href="/projects/neon-colony/quests/${quest.id}"`);
    expect(shown).toContain('@omar');
    expect(shown).toContain('40 of 600 lines');
    expect(shown).toContain('waiting 3 hours');
    expect(shown).toContain('href="/review"');

    const outsider = await page('usr_observer');
    expect(outsider).toContain('Nothing waits for review.');
    expect(outsider).not.toContain('Correct the tide offsets');
  });

  it('asks a signed-out visitor to sign in', async () => {
    mock.app.mockResolvedValue(await createSeededTestApp());
    expect(await page(null)).toContain('href="/auth/sign-in"');
  });
});
