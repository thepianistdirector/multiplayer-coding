import { createHistoryApp } from '../../../packages/server/tests/helpers/history/app';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { preparePublicationReadFixture } from '../../../packages/server/tests/helpers/publication-read-fixture';
import { storeSnapshot, testQuery } from '../../../packages/server/tests/helpers/test-app';

const mock = vi.hoisted(() => ({ app: vi.fn(), actor: vi.fn() }));
vi.mock('../lib/app-instance', () => ({ getApp: mock.app }));
vi.mock('../lib/actor', () => ({ currentActor: mock.actor }));
// Supply only Next's client router context; the actual page, components, native
// task reads, role capabilities and publication lifecycle still run.
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));

const notice = 'This quest came from a published plan, so its text is frozen.';
const roles = ['anonymous', 'member', 'observer', 'owner', 'maintainer'] as const;
const orgRoles = ['orgowner', 'orgadmin', 'orgadminmember', 'orgmember', 'orgbilling'] as const;
const fields = {
  title: 'Readable task',
  goal: 'Keep the exact objective.',
  body: 'Keep the exact saved instructions.',
  acceptanceCriteria: ['First criterion stays first.', 'Second criterion stays second.'],
  repositoryId: null,
  baseSha: null,
  allowedPaths: ['docs/reading.md'],
  prohibitedPaths: ['private/**'],
  requiredCommands: [],
  networkPolicy: 'none' as const,
  secretScope: [],
  maxExecutionPermissions: [],
  expectedArtifactType: 'reviewed_document',
};

async function fixture() {
  const app = await createHistoryApp();
  const actors = new Map<string, Awaited<ReturnType<typeof app.createSeedUser>>>();
  for (const id of [...roles.filter((role) => role !== 'anonymous'), ...orgRoles]) {
    actors.set(
      id,
      await app.createSeedUser({
        id,
        username: `reading_${id}`,
        email: `${id}@reading.invalid`,
        displayName: id,
        password: 'local-fixture-password',
      }),
    );
  }
  const organization = await app.createOrganization('orgowner', {
    name: 'Reading organization', slug: 'reading-organization',
  });
  // No organization membership mutation API exists in AppContract. Arrange only
  // these explicit local fixture role rows; subsequent capability/task reads use
  // the native implementation. createOrganization supplies ORG_OWNER natively.
  for (const [userId, role] of [
    ['owner', 'ORG_MEMBER'], ['orgadmin', 'ORG_ADMIN'],
    ['orgadminmember', 'ORG_ADMIN'], ['orgmember', 'ORG_MEMBER'],
    ['orgbilling', 'ORG_BILLING_ADMIN'],
  ] as const) await testQuery('INSERT INTO org_members (organization_id, user_id, role) VALUES ($1, $2, $3)', [organization.id, userId, role]);
  const project = await app.createSeedProject('owner', {
    organizationId: organization.id,
    slug: 'task-reading',
    name: 'Task reading',
    tagline: 'Local fixture',
    descriptionMarkdown: 'Synthetic UI evidence only.',
    visibility: 'PUBLIC',
    kind: 'OPEN_SOURCE',
  });
  await app.joinCommunity('member', project.id);
  await app.joinCommunity('orgadminmember', project.id);
  for (const [id, role] of [
    ['observer', 'OBSERVER'],
    ['maintainer', 'MAINTAINER'],
  ] as const) {
    const invite = await app.inviteToProject('owner', project.id, actors.get(id)!.email, role);
    await app.acceptInvite(id, invite.token);
  }
  const published = await app.createTask('owner', project.id, fields);
  const editable = await app.createTask('owner', project.id, { ...fields, title: 'Editable task' });
  // A task that predates publication review: live without a plan, so the planning hint does not apply.
  const legacy = await app.createTask('owner', project.id, { ...fields, title: 'Legacy task' });
  await testQuery("UPDATE task_publication_entries SET state = 'LEGACY_UNREVIEWED' WHERE task_id = $1", [legacy.id]);
  await preparePublicationReadFixture(app, project, [published]);
  // The native submit/review/publish rules run against synthetic observations.
  // This adapter result is local fixture data, never evidence of a real provider.
  app.adapters.taskPublicationReview = {
    mode: 'responses',
    async review(request) {
      return {
        requestId: request.requestId,
        snapshotHash: request.snapshotHash,
        scope: 'TEXTUAL_PREPUBLICATION_REVIEW',
        status: 'PASSED',
        startedAt: 1,
        summary: 'Synthetic local review.',
        limitations: ['No provider called.'],
        findings: [],
        evidence: {
          kind: 'provider',
          responseId: 'synthetic-local',
          requestedModel: 'synthetic',
          model: 'synthetic',
          providerCreatedAtSeconds: 1,
          receivedAt: 2,
          usage: null,
        },
      };
    },
  };
  const proposal = await app.createProposal('owner', project.id, 'Reading plan', 'Synthetic plan.');
  const draft = await app.saveTaskPublicationDraft('owner', project.id, {
    proposalId: proposal.id,
    expectedRevision: null,
    plan: {
      optionKey: 'yes',
      waves: [{ name: 'Reading', taskIds: [published.id] }],
      unassignedTaskIds: [],
      dependencies: [],
    },
  });
  const submitted = await app.submitTaskPublicationDraft('owner', project.id, {
    proposalId: proposal.id,
    expectedDraftRevision: draft.revision,
  });
  await app.reviewTaskPublication('owner', submitted.id);
  await app.openVote('owner', proposal.id);
  await app.decideProposal('owner', proposal.id, true, 'yes');
  return { app, actors, project, published, editable, legacy };
}

describe('task reading preserves facts while scoping editing guidance', () => {
  let data: Awaited<ReturnType<typeof fixture>>;
  beforeAll(async () => {
    vi.stubGlobal('React', React);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('No provider/network calls in this fixture.');
      }),
    );
    data = await fixture();
    mock.app.mockResolvedValue(data.app);
  });
  afterAll(() => vi.unstubAllGlobals());

  it.each(roles)('published task keeps reading and claim behavior for %s', async (role) => {
    const { default: Page } = await import('../app/projects/[projectSlug]/quests/[taskId]/page');
    mock.actor.mockResolvedValue(data.actors.get(role) ?? null);
    const before = await storeSnapshot();
    const html = renderToStaticMarkup(
      await Page({
        params: Promise.resolve({ projectSlug: data.project.slug, taskId: data.published.id }),
        searchParams: Promise.resolve({}),
      }),
    );
    expect(html.includes(notice)).toBe(role === 'owner' || role === 'maintainer');
    expect(html).toContain('Reviewed');
    expect(html).toContain('Wave 1: Reading');
    expect(html).toContain('Review record');
    expect(html).toContain(fields.goal);
    expect(html).toContain(fields.body);
    expect(html.indexOf(fields.acceptanceCriteria[0]!)).toBeLessThan(
      html.indexOf(fields.acceptanceCriteria[1]!),
    );
    for (const criterion of fields.acceptanceCriteria) expect(html).toContain(criterion);
    expect(html).toContain(`/projects/${data.project.slug}/quests/${data.published.id}/brief`);
    expect(html).not.toContain(`/projects/${data.project.slug}/quests/${data.published.id}/edit`);
    expect(html).not.toContain('Edit instructions');
    expect(html).not.toContain('set_requirements');
    if (role === 'anonymous') expect(html).toContain('Sign in');
    if (role === 'member' || role === 'owner' || role === 'maintainer')
      expect(html).toContain('Claim this quest');
    // The project's tabs replace the breadcrumb; only who may configure the project gets Settings.
    expect(html).toContain('aria-label="Project sections"');
    expect(html).not.toContain('aria-label="Breadcrumb"');
    expect(/>Settings<\/a>/.test(html)).toBe(role === 'owner' || role === 'maintainer');
    expect(await storeSnapshot()).toEqual(before);
  });

  it.each(orgRoles)('published notice follows effective native capabilities for %s', async (role) => {
    const { default: Page } = await import('../app/projects/[projectSlug]/quests/[taskId]/page');
    const actor = data.actors.get(role)!;
    mock.actor.mockResolvedValue(actor);
    const before = await storeSnapshot();
    const effectiveEditor = ['orgowner', 'orgadmin', 'orgadminmember'].includes(role);
    const scoped = await data.app.getScopedTask(data.project.slug, data.published.id, actor.id);
    expect(scoped.task.id).toBe(data.published.id);
    expect((await data.app.capabilitiesFor(actor.id, scoped.project)).has('task.create')).toBe(effectiveEditor);
    const workspace = await data.app.loadProjectWorkspace(data.project.slug, actor.id);
    const projectMembership = workspace.members.find((member) => member.userId === actor.id);
    if (role === 'orgadminmember') expect(projectMembership?.role).toBe('MEMBER');
    else expect(projectMembership).toBeUndefined();
    const html = renderToStaticMarkup(await Page({
      params: Promise.resolve({ projectSlug: data.project.slug, taskId: data.published.id }),
      searchParams: Promise.resolve({}),
    }));
    expect(html.includes(notice)).toBe(effectiveEditor);
    expect(html).toContain(fields.goal);
    expect(html).toContain('Reviewed');
    // This notice correction must not broaden the existing page's unrelated
    // membership-only editor widgets or its immutable-content guards.
    expect(html).not.toContain('>Publish quest</button>');
    expect(html).not.toContain(`/projects/${data.project.slug}/quests/${data.published.id}/edit`);
    expect(html).not.toContain('Edit instructions');
    expect(await storeSnapshot()).toEqual(before);
  });

  it('a quest published in one step can be edited, but not given new model instructions', async () => {
    const { default: Page } = await import('../app/projects/[projectSlug]/quests/[taskId]/page');
    mock.actor.mockResolvedValue(data.actors.get('owner')!);
    const quest = await data.app.createTask('owner', data.project.id, { ...fields, title: 'Published in one step' });
    await data.app.publishQuest('owner', quest.id);
    const html = renderToStaticMarkup(await Page({ params: Promise.resolve({ projectSlug: data.project.slug, taskId: quest.id }), searchParams: Promise.resolve({}) }));
    expect(html).toContain(`/projects/${data.project.slug}/quests/${quest.id}/edit`);
    expect(html).not.toContain('Set model instructions');
    expect(html).not.toContain('>Publish quest</button>');
  });

  it('offers Publish to an organization admin whose project role is only member', async () => {
    const { default: Page } = await import('../app/projects/[projectSlug]/quests/[taskId]/page');
    mock.actor.mockResolvedValue(data.actors.get('orgadminmember')!);
    const quest = await data.app.createTask('orgadminmember', data.project.id, { ...fields, title: 'Draft by an organization admin' });
    const html = renderToStaticMarkup(await Page({ params: Promise.resolve({ projectSlug: data.project.slug, taskId: quest.id }), searchParams: Promise.resolve({}) }));
    expect(html).toContain('>Publish quest</button>');
    await expect(data.app.publishQuest('orgadminmember', quest.id)).resolves.toMatchObject({ id: quest.id });
  });

  it('names the connected repository instead of its internal connection ID', async () => {
    const { default: Page } = await import('../app/projects/[projectSlug]/quests/[taskId]/page');
    mock.actor.mockResolvedValue(data.actors.get('owner')!);
    // The project's one connected repository, from the publication fixture.
    const [connection] = await testQuery<{ id: string; fullName: string; htmlUrl: string }>(
      'SELECT id, full_name AS "fullName", html_url AS "htmlUrl" FROM repositories WHERE project_id = $1',
      [data.project.id],
    );
    const [owner, name] = connection!.fullName.split('/');
    const named = await data.app.createTask('owner', data.project.id, { ...fields, title: 'Named repository task', repositoryId: connection!.id });
    const html = renderToStaticMarkup(await Page({ params: Promise.resolve({ projectSlug: data.project.slug, taskId: named.id }), searchParams: Promise.resolve({}) }));
    expect(html).toContain(`href="${connection!.htmlUrl}"`);
    expect(html).toContain(`${owner}/<wbr/>${name}`);
    expect(html).not.toContain(`>${connection!.id}</code>`);
  });

  it('a legacy task does not tell maintainers to save planning requirements', async () => {
    const { default: Page } = await import('../app/projects/[projectSlug]/quests/[taskId]/page');
    mock.actor.mockResolvedValue(data.actors.get('owner')!);
    const html = renderToStaticMarkup(
      await Page({
        params: Promise.resolve({ projectSlug: data.project.slug, taskId: data.legacy.id }),
        searchParams: Promise.resolve({}),
      }),
    );
    expect(html).toContain('Legacy task');
    expect(html).not.toContain('set_requirements');
  });

  it.each(roles)('editable task retains existing controls for %s', async (role) => {
    const { default: Page } = await import('../app/projects/[projectSlug]/quests/[taskId]/page');
    mock.actor.mockResolvedValue(data.actors.get(role) ?? null);
    const before = await storeSnapshot();
    const pending = Page({
      params: Promise.resolve({ projectSlug: data.project.slug, taskId: data.editable.id }),
      searchParams: Promise.resolve({}),
    });
    const maintain = role === 'owner' || role === 'maintainer';
    if (!maintain) {
      // New native task drafts remain non-enumerable to non-maintainers.
      await expect(pending).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
      expect(await storeSnapshot()).toEqual(before);
      return;
    }
    const html = renderToStaticMarkup(await pending);
    expect(html).not.toContain(notice);
    expect(html.includes(`/projects/${data.project.slug}/quests/${data.editable.id}/edit`)).toBe(maintain);
    expect(html.includes('Set model instructions')).toBe(maintain);
    // Planning requirements are saved on the web; no agent tool is named for them.
    expect(html).toContain(`/projects/${data.project.slug}/quests/${data.editable.id}/requirements`);
    expect(html).not.toContain('set_requirements');
    // The stamp already says Draft; the status line does not repeat it.
    expect(html).not.toContain('<p class="td-row-facts"><span>Draft</span>');
    // A draft publishes in one step: one button, on the ticket before anything there is to read,
    // and nothing sends the maintainer to a poll or a review.
    expect(html).toContain('>Publish quest</button>');
    expect(html.indexOf('>Publish quest</button>')).toBeLessThan(html.indexOf('Done when'));
    expect(html).not.toMatch(/Create a poll|through a poll|publication review/i);
    expect(html).toContain(fields.goal);
    expect(await storeSnapshot()).toEqual(before);
  });
});
