import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createSeededTestApp, testQuery } from '../../../packages/server/tests/helpers/test-app';
import ReviewPage from '../app/review/page';
import { waitedFor } from '../lib/review-queue';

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
         pull_state, draft, head_sha, author_login, status, checks, changed_lines, budget, evaluated_sha, requested_at, evaluated_at, publish_state,
         check_run_id, check_run_sha, published_at, created_at, updated_at)
       VALUES ('gpr_review', 'github', '4343', 12, $1, 'conn_review', $2, 'Correct the tide offsets', 'https://github.com/octo/tide/pull/12',
         'open', false, $3, 'omar', 'PASSED', '[]', 40, 600, $3, 1, $4, 'PUBLISHED', '12', $3, $4, 1, $4)`,
      [project.id, quest.id, 'a'.repeat(40), Date.now() - 3 * 60 * 60 * 1000],
    );

    const shown = await page('usr_bob');
    expect(shown).toContain('href="https://github.com/octo/tide/pull/12/files"');
    expect(shown).toContain('Review files');
    expect(shown).toContain('Correct the tide offsets');
    expect(shown).toContain(`href="/projects/neon-colony/quests/${quest.id}"`);
    expect(shown).toContain('@omar');
    expect(shown).toContain('Partial details');
    expect(shown).toContain('Check details');
    // Only a pass whose check GitHub confirmed is offered for review.
    expect(shown).toContain('On GitHub');
    expect(shown).toContain('a'.repeat(40));
    expect(shown).toContain('<dt>CI</dt><dd>Unavailable</dd>');
    expect(shown).toContain('40 of 600 lines at check');
    expect(shown.match(/1 pull request awaiting review/g)).toHaveLength(2);
    expect(shown).toContain('waiting 3 hours');
    expect(shown).toContain('href="/review"');
    expect(shown).toContain('href="/projects/neon-colony/review"');

    const { default: ProjectReview } = await import('../app/projects/[projectSlug]/review/page');
    const scoped = (slug: string) => ProjectReview({ params: Promise.resolve({ projectSlug: slug }) });
    const local = renderToStaticMarkup(await scoped('neon-colony'));
    expect(local).toContain('Correct the tide offsets');
    expect(local).toContain('All projects');
    expect(local).toContain('href="https://github.com/octo/tide/pull/12/files"');
    await app.createSeedProject('usr_bob', {
      name: 'Other', slug: 'other-q', tagline: 'Another project', descriptionMarkdown: 'Fixture', visibility: 'PUBLIC', kind: 'OPEN_SOURCE',
    });
    const other = renderToStaticMarkup(await scoped('other-q'));
    expect(other).toContain('Nothing waits for review.');
    expect(other).not.toContain('Correct the tide offsets');
    expect(other.match(/1 pull request awaiting review/g)).toHaveLength(2);

    const outsider = await page('usr_observer');
    expect(outsider).toContain('Nothing waits for review.');
    expect(outsider).not.toContain('Correct the tide offsets');
    expect(outsider).not.toContain('td-review-count');
    expect(outsider).not.toContain('a'.repeat(40));
    await expect(scoped('neon-colony')).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
    mock.actor.mockResolvedValue(null);
    await expect(scoped('neon-colony')).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
  });

  it('shows the elapsed minute after the first sixty seconds', () => {
    expect(waitedFor(1000, 60999)).toBe('under a minute');
    expect(waitedFor(1000, 61000)).toBe('1 minute');
    expect(waitedFor(1000, 121000)).toBe('2 minutes');
  });

  it('asks a signed-out visitor to sign in', async () => {
    mock.app.mockResolvedValue(await createSeededTestApp());
    expect(await page(null)).toContain('href="/auth/sign-in?next=%2Freview"');
  });
});
