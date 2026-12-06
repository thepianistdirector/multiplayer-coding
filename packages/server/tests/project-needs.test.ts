import { prepareTaskPlanningFixture } from './helpers/task-planning-fixture.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { OrgRole, ProjectRole } from '@multiplayer/domain';
import { createTestApp, ownerTestPool, type TestApp } from './helpers/test-app.js';
import { MultiplayerApp } from '../src/app.js';
import { createFileBackedApp, loadDatabase, persistDatabase } from '../src/persist.js';
import { emptyDatabase, hydrateDatabase } from '../src/models.js';
import { registerTaskPublicationPersistence } from '../src/task-publication-file-persistence.js';
import {
  parseProjectNeedContent,
  parseProjectNeedsQuery,
  type ProjectNeedContent,
} from '../src/project-needs.js';

const io = vi.hoisted(() => ({ pause: null as null | (() => Promise<void>), failRename: false }));
vi.mock('node:fs/promises', async (load) => {
  const real = await load<typeof import('node:fs/promises')>();
  return {
    ...real,
    writeFile: async (...args: Parameters<typeof real.writeFile>) => {
      await real.writeFile(...args);
      if (String(args[0]).endsWith('.tmp')) await io.pause?.();
    },
  };
});
vi.mock('node:fs', async (load) => {
  const real = await load<typeof import('node:fs')>();
  return {
    ...real,
    renameSync: (...args: Parameters<typeof real.renameSync>) => {
      if (io.failRename)
        throw Object.assign(new Error('Synthetic rename failure'), { code: 'EIO' });
      return real.renameSync(...args);
    },
  };
});
const content: ProjectNeedContent = {
  kind: 'DEVELOPMENT',
  summary: '  Improve the contributor flow 🦉\nKeep the details.  ',
  skills: [' TypeScript ', 'Design'],
  destination: { kind: 'PROJECT' },
};
const fields = {
  title: 'Need target',
  goal: 'A concrete task',
  body: 'Planning text',
  acceptanceCriteria: ['Exact result'],
  repositoryId: null,
  baseSha: null,
  allowedPaths: ['src/one.ts'],
  prohibitedPaths: [],
  requiredCommands: [],
  networkPolicy: 'none' as const,
  secretScope: [],
  maxExecutionPermissions: [],
  expectedArtifactType: 'pull_request',
};

let app: TestApp;
let projectId: string;
let channelId: string;
const slug = 'project-needs';
async function role(actor: string, value: ProjectRole | null) {
  if (app instanceof MultiplayerApp) {
    app.db.projectMembers = app.db.projectMembers.filter(
      (row) => row.projectId !== projectId || row.userId !== actor,
    );
    if (value)
      app.db.projectMembers.push({
        projectId,
        userId: actor,
        role: value,
        sponsored: false,
        createdAt: 1,
      });
  } else {
    await ownerTestPool()!.query('DELETE FROM project_members WHERE project_id=$1 AND user_id=$2', [
      projectId,
      actor,
    ]);
    if (value)
      await ownerTestPool()!.query(
        'INSERT INTO project_members(project_id,user_id,role,sponsored,created_at) VALUES($1,$2,$3,false,1)',
        [projectId, actor, value],
      );
  }
}
async function taskState(id: string, state: 'DRAFT' | 'LEGACY_UNREVIEWED') {
  if (app instanceof MultiplayerApp)
    app.db.taskPublicationEntries.find((row) => row.taskId === id)!.state = state;
  else
    await ownerTestPool()!.query('UPDATE task_publication_entries SET state=$2 WHERE task_id=$1', [
      id,
      state,
    ]);
}
async function publish(key = 'initial-request', next = content) {
  return app.publishProjectNeed('owner', slug, { requestKey: key, content: next });
}
const directories: string[] = [];
beforeEach(async () => {
  io.pause = null;
  io.failRename = false;
  app = await createTestApp();
  for (const id of ['owner', 'editor', 'other'])
    await app.createSeedUser({
      id,
      email: `${id}@needs.test`,
      username: `needs_${id}`,
      displayName: id,
      password: 'password123',
    });
  const project = await app.createSeedProject('owner', {
    slug,
    name: 'Contributor needs',
    tagline: 'Synthetic fixture',
    descriptionMarkdown: 'Local test',
    visibility: 'PUBLIC',
    kind: 'OPEN_SOURCE',
  });
  projectId = project.id;
  channelId = (await app.loadProjectWorkspace(slug, 'owner')).channels[0]!.id;
});
afterEach(async () => {
  io.pause = null;
  io.failRename = false;
  for (const directory of directories.splice(0))
    await rm(directory, { recursive: true, force: true });
});

describe('structured project needs', () => {
  it('publishes exact text with canonical target, safe DTOs and isolated returned values', async () => {
    const saved = await publish();
    expect(saved.created).toBe(true);
    expect(saved.need).toMatchObject({
      projectId,
      status: 'OPEN',
      revision: 1,
      content,
      destinationAvailable: true,
      destinationUrl: '/projects/project-needs',
    });
    expect(saved.need.id).toMatch(/^need_/);
    for (const key of [
      'requestKey',
      'creatorActorId',
      'creationContent',
      'request_key',
      'creator_actor_id',
      'creation_content',
    ])
      expect(saved.need).not.toHaveProperty(key);
    saved.need.content.skills.push('Changed locally');
    saved.need.content.summary = 'Changed locally';
    const read = await app.getProjectNeed(slug, saved.need.id, null);
    expect(read.content).toEqual(content);
    expect((await app.listPublicProjectNeeds()).items).toEqual([
      { ...read, projectSlug: slug, projectName: 'Contributor needs' },
    ]);
  });
  it('recovers initial creation identity after edits and rejects changed initial payload', async () => {
    const first = await publish();
    const edited = await app.updateProjectNeed('owner', slug, first.need.id, {
      expectedRevision: 1,
      content: { ...content, summary: 'Later wording' },
    });
    expect(await publish()).toEqual({ need: edited, created: false });
    await expect(
      publish('initial-request', { ...content, summary: 'Different initial request' }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect((await app.listProjectNeeds(slug, null, { status: 'ALL' })).items).toHaveLength(1);
  });
  it('serializes concurrent creation retries and conflicting content edits', async () => {
    const duplicates = await Promise.all(Array.from({ length: 4 }, () => publish()));
    expect(new Set(duplicates.map((row) => row.need.id)).size).toBe(1);
    expect(duplicates.filter((row) => row.created)).toHaveLength(1);
    const results = await Promise.allSettled(
      ['First', 'Second'].map((summary) =>
        app.updateProjectNeed('owner', slug, duplicates[0]!.need.id, {
          expectedRevision: 1,
          content: { ...content, summary },
        }),
      ),
    );
    expect(results.filter((row) => row.status === 'fulfilled')).toHaveLength(1);
    expect(results.find((row) => row.status === 'rejected')).toMatchObject({
      reason: { code: 'CONFLICT' },
    });
  });
  it('uses revision CAS, handles immediate response-loss retries and rejects intervening revisions', async () => {
    const first = await publish();
    expect(
      await app.updateProjectNeed('owner', slug, first.need.id, { expectedRevision: 1, content }),
    ).toEqual(first.need);
    const changed = { ...content, summary: 'Second version' };
    const update = { expectedRevision: 1, content: changed };
    const second = await app.updateProjectNeed('owner', slug, first.need.id, update);
    expect(second.revision).toBe(2);
    expect(await app.updateProjectNeed('owner', slug, first.need.id, update)).toEqual(second);
    const status = { expectedRevision: 2, status: 'FILLED' as const };
    const third = await app.setProjectNeedStatus('owner', slug, first.need.id, status);
    expect(third.revision).toBe(3);
    expect(await app.setProjectNeedStatus('owner', slug, first.need.id, status)).toEqual(third);
    await expect(app.updateProjectNeed('owner', slug, first.need.id, update)).rejects.toMatchObject(
      { code: 'CONFLICT' },
    );
    expect((await app.listPublicProjectNeeds()).items).toEqual([]);
    expect((await app.listProjectNeeds(slug, 'owner', { status: 'ALL' })).items[0]).toMatchObject({
      status: 'FILLED',
      createdAt: first.need.createdAt,
    });
    const open = await app.setProjectNeedStatus('owner', slug, first.need.id, {
      expectedRevision: 3,
      status: 'OPEN',
    });
    expect(open.revision).toBe(4);
    const closed = await app.setProjectNeedStatus('owner', slug, first.need.id, {
      expectedRevision: 4,
      status: 'CLOSED',
    });
    expect(closed.revision).toBe(5);
    expect((await app.getProjectNeed(slug, first.need.id, 'owner')).status).toBe('CLOSED');
  });
  it('normalizes only ASCII skill keys, deduplicates labels, filters kind and traverses every page', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 5; i++)
      ids.push(
        (
          await publish(`paging-key-${i}`, {
            ...content,
            skills: [' React ', 'react', 'REACT', 'Diseño'],
            kind: 'DESIGN',
            summary: `Need ${i}`,
          })
        ).need.id,
      );
    await publish('other-kind-key', { ...content, skills: ['Rust'] });
    const all: string[] = [];
    let after: string | undefined;
    do {
      const page = await app.listPublicProjectNeeds({
        kind: 'DESIGN',
        skill: '  REACT\t',
        limit: 2,
        ...(after ? { after } : {}),
      });
      for (const need of page.items) {
        all.push(need.id);
        expect(need.content.skills).toEqual([' React ', 'Diseño']);
      }
      after = page.nextCursor ?? undefined;
    } while (after);
    expect(all).toHaveLength(5);
    expect(new Set(all)).toEqual(new Set(ids));
    expect((await app.listPublicProjectNeeds({ skill: 'diseño' })).items).toHaveLength(5);
    expect((await app.listPublicProjectNeeds({ skill: 'DISEÑO' })).items).toHaveLength(0);
    expect((await app.listPublicProjectNeeds({ projectIds: [] })).items).toEqual([]);
    expect(
      (await app.listPublicProjectNeeds({ projectIds: [projectId], kind: 'DEVELOPMENT' })).items,
    ).toHaveLength(1);
  });
  it('returns complete bounded summaries with same-need filters, three samples and truthful zero counts', async () => {
    const zero = await app.createSeedProject('owner', {
      slug: 'zero-needs',
      name: 'No matching needs',
      tagline: 'Local',
      descriptionMarkdown: 'Local',
      visibility: 'PUBLIC',
      kind: 'OPEN_SOURCE',
    });
    const hidden = await app.createSeedProject('owner', {
      slug: 'hidden-summary',
      name: 'Private summary',
      tagline: 'Local',
      descriptionMarkdown: 'Local',
      visibility: 'PRIVATE',
      kind: 'OPEN_SOURCE',
    });
    for (let i = 0; i < 105; i++)
      await publish(`summary-${i}`, {
        ...content,
        kind: 'DESIGN',
        skills: ['React'],
        summary: `Matching need ${i}`,
      });
    await publish('split-kind-key', { ...content, kind: 'DESIGN', skills: ['Rust'] });
    await publish('split-skill-key', { ...content, kind: 'TESTING', skills: ['React'] });
    const orphan = await publish('summary-orphan', {
      ...content,
      kind: 'DESIGN',
      skills: ['React'],
      destination: { kind: 'CHANNEL', id: channelId },
    });
    await app.publishProjectNeed('owner', hidden.slug, {
      requestKey: 'hidden-summary-key',
      content: { ...content, kind: 'DESIGN', skills: ['React'] },
    });
    if (app instanceof MultiplayerApp)
      app.db.channels = app.db.channels.filter((row) => row.id !== channelId);
    else await ownerTestPool()!.query('DELETE FROM channels WHERE id=$1', [channelId]);
    const summaries = await app.getPublicProjectNeedSummaries({
      projectIds: [projectId, zero.id, hidden.id, 'missing-project'],
      kind: 'DESIGN',
      skill: ' REACT ',
    });
    expect(summaries).toHaveLength(2);
    expect(summaries[0]).toMatchObject({ projectId, openNeedCount: 105 });
    expect(summaries[0]!.sample).toHaveLength(3);
    expect(
      summaries[0]!.sample.every(
        (row) =>
          row.content.kind === 'DESIGN' &&
          row.content.skills.includes('React') &&
          row.id !== orphan.need.id,
      ),
    ).toBe(true);
    expect(summaries[1]).toMatchObject({ projectId: zero.id, openNeedCount: 0, sample: [] });
    expect(await app.getPublicProjectNeedSummaries({ projectIds: [] })).toEqual([]);
    await expect(
      app.getPublicProjectNeedSummaries({ projectIds: Array(101).fill(projectId) }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });
  it('checks actual proposal publication visibility before publishing and on later reads', async () => {
    const proposal = await app.createProposal(
      'owner',
      projectId,
      'Public proposal',
      'Existing proposal body',
    );
    const target = { ...content, destination: { kind: 'PROPOSAL' as const, id: proposal.id } };
    const saved = await publish('proposal-before-review', target);
    expect(saved.need.destinationUrl).toBe(`/p/${slug}/proposals/${proposal.id}`);
    const task = await app.createTask('owner', projectId, fields);
    const project = await app.getPublicProject(slug, 'owner');
    await prepareTaskPlanningFixture(app, project, [task]);
    await app.submitTaskPublication('owner', projectId, {
      proposalId: proposal.id,
      optionKey: 'yes',
      taskIds: [task.id],
      dependencies: [],
    });
    await expect(publish('proposal-during-review', target)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect((await app.listPublicProjectNeeds()).items).toEqual([]);
    await expect(app.getProjectNeed(slug, saved.need.id, null)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect((await app.getProjectNeed(slug, saved.need.id, 'owner')).destinationAvailable).toBe(
      true,
    );
  });
  it('uses current slugs for destination URLs', async () => {
    const first = await publish('channel-request', {
      ...content,
      destination: { kind: 'CHANNEL', id: channelId },
    });
    if (app instanceof MultiplayerApp)
      app.db.projects.find((row) => row.id === projectId)!.slug = 'renamed-needs';
    else
      await ownerTestPool()!.query("UPDATE projects SET slug='renamed-needs' WHERE id=$1", [
        projectId,
      ]);
    expect((await app.getProjectNeed('renamed-needs', first.need.id, null)).destinationUrl).toBe(
      `/p/renamed-needs/channels/${channelId}`,
    );
    await expect(app.getProjectNeed(slug, first.need.id, null)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
  it('allows exactly existing project configure roles with no platform-admin shortcut', async () => {
    for (const value of [
      'ADMIN',
      'MAINTAINER',
      'REVIEWER',
      'BUILDER',
      'MEMBER',
      'OBSERVER',
      'SPONSOR',
    ] as ProjectRole[]) {
      await role('editor', value);
      const run = app.publishProjectNeed('editor', slug, {
        requestKey: `role-key-${value}`,
        content,
      });
      if (value === 'ADMIN') await expect(run).resolves.toMatchObject({ created: true });
      else await expect(run).rejects.toMatchObject({ code: 'FORBIDDEN' });
    }
    if (app instanceof MultiplayerApp)
      app.db.users.find((row) => row.id === 'other')!.isPlatformAdmin = true;
    else await ownerTestPool()!.query("UPDATE users SET is_platform_admin=true WHERE id='other'");
    await expect(
      app.publishProjectNeed('other', slug, { requestKey: 'platform-key', content }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
  it('uses existing organization configure roles on a public project', async () => {
    if (app instanceof MultiplayerApp) {
      app.db.organizations.push({
        id: 'needs_org',
        slug: 'needs-org',
        name: 'Needs organization',
        description: '',
        websiteUrl: null,
        billingAccountId: 'needs_fixture',
        createdAt: 1,
      });
      app.db.projects.find((row) => row.id === projectId)!.organizationId = 'needs_org';
    } else {
      await ownerTestPool()!.query(
        "INSERT INTO organizations(id,slug,name,billing_account_id,created_at) VALUES('needs_org','needs-org','Needs organization','needs_fixture',1)",
      );
      await ownerTestPool()!.query("UPDATE projects SET organization_id='needs_org' WHERE id=$1", [
        projectId,
      ]);
    }
    for (const value of [
      'ORG_OWNER',
      'ORG_ADMIN',
      'ORG_BILLING_ADMIN',
      'ORG_MEMBER',
      'ORG_GUEST',
    ] as OrgRole[]) {
      if (app instanceof MultiplayerApp)
        app.db.organizationMembers = [
          { organizationId: 'needs_org', userId: 'other', role: value },
        ];
      else {
        await ownerTestPool()!.query("DELETE FROM org_members WHERE user_id='other'");
        await ownerTestPool()!.query(
          "INSERT INTO org_members(organization_id,user_id,role) VALUES('needs_org','other',$1)",
          [value],
        );
      }
      const operation = app.publishProjectNeed('other', slug, {
        requestKey: `org-role-${value}`,
        content,
      });
      if (value === 'ORG_OWNER' || value === 'ORG_ADMIN')
        await expect(operation).resolves.toMatchObject({ created: true });
      else await expect(operation).rejects.toMatchObject({ code: 'FORBIDDEN' });
    }
  });
  it('keeps PRIVATE and UNLISTED needs out of anonymous discovery and scoped outsider reads', async () => {
    for (const visibility of ['PRIVATE', 'UNLISTED'] as const) {
      const project = await app.createSeedProject('owner', {
        slug: `needs-${visibility.toLowerCase()}`,
        name: visibility,
        tagline: 'Local',
        descriptionMarkdown: 'Local',
        visibility,
        kind: 'OPEN_SOURCE',
      });
      const saved = await app.publishProjectNeed('owner', project.slug, {
        requestKey: 'hidden-request',
        content,
      });
      expect((await app.listProjectNeeds(project.slug, 'owner')).items).toHaveLength(1);
      expect(await app.findCreatedProjectNeed('owner', project.slug, 'hidden-request')).toEqual(
        saved.need,
      );
      await expect(
        app.findCreatedProjectNeed('other', project.slug, 'hidden-request'),
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await expect(app.getProjectNeed(slug, saved.need.id, 'owner')).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      await expect(app.getProjectNeed(project.slug, saved.need.id, null)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      await expect(app.listProjectNeeds(project.slug, 'other')).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      expect((await app.listPublicProjectNeeds({ projectIds: [project.id] })).items).toEqual([]);
    }
  });
  it('rejects cross-project/missing destinations for every target kind', async () => {
    const other = await app.createSeedProject('owner', {
      slug: 'other-needs',
      name: 'Other',
      tagline: 'Local',
      descriptionMarkdown: 'Local',
      visibility: 'PUBLIC',
      kind: 'OPEN_SOURCE',
    });
    const channel = (await app.loadProjectWorkspace(other.slug, 'owner')).channels[0]!;
    const task = await app.createTask('owner', other.id, fields);
    const proposal = await app.createProposal('owner', other.id, 'Other proposal', 'Other body');
    for (const destination of [
      { kind: 'CHANNEL', id: channel.id },
      { kind: 'TASK', id: task.id },
      { kind: 'PROPOSAL', id: proposal.id },
      { kind: 'CHANNEL', id: 'missing-channel' },
    ] as const) {
      await expect(
        publish(`scope-key-${destination.kind}`, { ...content, destination }),
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    }
    expect((await app.listPublicProjectNeeds()).items).toEqual([]);
  });
  it('requires actual task publication visibility on public writes and rechecks it before pagination', async () => {
    const task = await app.createTask('owner', projectId, fields);
    const draft = { ...content, destination: { kind: 'TASK' as const, id: task.id } };
    await expect(publish('task-key-1', draft)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await taskState(task.id, 'LEGACY_UNREVIEWED');
    const first = await publish('task-key-1', draft);
    expect(first.need.destinationUrl).toBe(`/p/${slug}/tasks/${task.id}`);
    const visible = await publish('visible-after');
    // Put the soon-hidden row first so limiting before visibility would lose the visible result.
    if (app instanceof MultiplayerApp)
      app.db.projectNeeds.find((row) => row.id === first.need.id)!.createdAt =
        visible.need.createdAt + 10000;
    else
      await ownerTestPool()!.query('UPDATE project_needs SET created_at=$2 WHERE id=$1', [
        first.need.id,
        visible.need.createdAt + 10000,
      ]);
    await taskState(task.id, 'DRAFT');
    expect((await app.listPublicProjectNeeds({ limit: 1 })).items.map((row) => row.id)).toEqual([
      visible.need.id,
    ]);
    expect((await app.listPublicProjectNeeds({ limit: 1 })).nextCursor).toBeNull();
    await expect(app.getProjectNeed(slug, first.need.id, null)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect((await app.getProjectNeed(slug, first.need.id, 'owner')).destinationAvailable).toBe(
      true,
    );
    await expect(
      app.updateProjectNeed('owner', slug, visible.need.id, {
        expectedRevision: 1,
        content: draft,
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
  it('retains unavailable destinations for editor management and allows closing without reopening', async () => {
    const first = await publish('removed-channel', {
      ...content,
      destination: { kind: 'CHANNEL', id: channelId },
    });
    if (app instanceof MultiplayerApp)
      app.db.channels = app.db.channels.filter((row) => row.id !== channelId);
    else await ownerTestPool()!.query('DELETE FROM channels WHERE id=$1', [channelId]);
    expect((await app.listPublicProjectNeeds()).items).toEqual([]);
    expect((await app.listProjectNeeds(slug, 'owner')).items).toEqual([]);
    expect((await app.listProjectNeeds(slug, 'owner', { status: 'ALL' })).items[0]).toMatchObject({
      id: first.need.id,
      destinationAvailable: false,
      destinationUrl: null,
    });
    await expect(app.getProjectNeed(slug, first.need.id, null)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect((await app.getProjectNeed(slug, first.need.id, 'owner')).destinationUrl).toBeNull();
    expect(
      (
        await app.setProjectNeedStatus('owner', slug, first.need.id, {
          expectedRevision: 1,
          status: 'CLOSED',
        })
      ).revision,
    ).toBe(2);
    await expect(
      app.setProjectNeedStatus('owner', slug, first.need.id, {
        expectedRevision: 2,
        status: 'OPEN',
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(
      (
        await publish('removed-channel', {
          ...content,
          destination: { kind: 'CHANNEL', id: channelId },
        })
      ).created,
    ).toBe(false);
  });
  it('provides read-only creation recovery for its creator under current editor authority', async () => {
    await role('editor', 'ADMIN');
    expect(await app.findCreatedProjectNeed('owner', slug, 'absent-request')).toBeNull();
    const saved = await publish();
    expect(await app.findCreatedProjectNeed('owner', slug, 'initial-request')).toEqual(saved.need);
    expect(await app.findCreatedProjectNeed('editor', slug, 'initial-request')).toBeNull();
    await role('owner', 'MEMBER');
    for (const run of [
      () => app.findCreatedProjectNeed('owner', slug, 'initial-request'),
      () => publish(),
      () => app.updateProjectNeed('owner', slug, saved.need.id, { expectedRevision: 1, content }),
      () =>
        app.setProjectNeedStatus('owner', slug, saved.need.id, {
          expectedRevision: 1,
          status: 'CLOSED',
        }),
    ])
      await expect(run()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(app.getProjectNeed(slug, 'missing-need', null)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
  it('rejects malformed content and query fields without a saved record', async () => {
    const invalid = [
      null,
      { ...content, kind: 'MONEY' },
      { ...content, summary: ' \n\u00a0' },
      { ...content, summary: '\ud800' },
      { ...content, summary: 'x\0x' },
      { ...content, summary: '🦉'.repeat(501) },
      { ...content, skills: [' '] },
      { ...content, skills: Array(13).fill('a') },
      { ...content, destination: { kind: 'PROJECT', id: 'extra' } },
      { ...content, destination: { kind: 'URL', id: 'https://example.test' } },
      { ...content, price: 10 },
    ];
    for (const next of invalid)
      await expect(publish('invalid-request', next as ProjectNeedContent)).rejects.toMatchObject({
        code: 'INVALID_INPUT',
      });
    for (const query of [
      { limit: 0 },
      { limit: 101 },
      { after: 'not-a-cursor' },
      { projectIds: Array(101).fill(projectId) },
      { status: 'ALL' },
    ])
      await expect(app.listPublicProjectNeeds(query)).rejects.toMatchObject({
        code: 'INVALID_INPUT',
      });
    expect(parseProjectNeedContent({ ...content, summary: '🦉'.repeat(500) }).summary).toHaveLength(
      1000,
    );
    expect(() => parseProjectNeedsQuery({ status: 'INVALID' })).toThrow();
    expect((await app.listPublicProjectNeeds()).items).toEqual([]);
  });
});

async function backedFixture() {
  const directory = await mkdtemp(join(tmpdir(), 'project-needs-file-'));
  directories.push(directory);
  const file = join(directory, 'app.json');
  await persistDatabase((app as MultiplayerApp).db, file);
  const backed = await createFileBackedApp(file);
  app = backed;
  return { directory, file, backed };
}
function pauseTempWrite() {
  let entered!: () => void;
  let release!: () => void;
  const ready = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  io.pause = async () => {
    entered();
    await gate;
  };
  return { ready, release };
}
describe.skipIf(process.env.TEST_PG === '1')('needs real staged file persistence', () => {
  it('hydrates legacy files and persists mutation automatically across real reconstruction', async () => {
    const legacy = emptyDatabase();
    delete (legacy as Partial<typeof legacy>).projectNeeds;
    expect(hydrateDatabase(legacy).projectNeeds).toEqual([]);
    const { file } = await backedFixture();
    const first = await publish();
    const reloaded = await createFileBackedApp(file);
    expect(await reloaded.getProjectNeed(slug, first.need.id, null)).toEqual(first.need);
    const next = await reloaded.setProjectNeedStatus('owner', slug, first.need.id, {
      expectedRevision: 1,
      status: 'FILLED',
    });
    expect((await createFileBackedApp(file)).db.projectNeeds[0]).toMatchObject({
      id: first.need.id,
      status: 'FILLED',
      revision: next.revision,
      createdAt: first.need.createdAt,
    });
  });
  it('rejects revocation after the actual temporary write before rename without durable unauthorized bytes', async () => {
    const { file, directory, backed } = await backedFixture();
    const before = await readFile(file, 'utf8');
    const pause = pauseTempWrite();
    const pending = publish();
    const result = pending.catch((error) => error);
    await pause.ready;
    expect((await readdir(directory)).some((name) => name.endsWith('.tmp'))).toBe(true);
    backed.db.projectMembers = backed.db.projectMembers.filter((row) => row.userId !== 'owner');
    pause.release();
    expect(await result).toMatchObject({ code: 'FORBIDDEN' });
    expect(await readFile(file, 'utf8')).toBe(before);
    expect((await loadDatabase(file)).projectNeeds).toEqual([]);
    expect(backed.db.projectNeeds).toEqual([]);
    expect((await readdir(directory)).filter((name) => name.endsWith('.tmp'))).toEqual([]);
  });
  it('rejects a stale unrelated snapshot and allows the queued ordinary save to retain new state', async () => {
    const { file, backed } = await backedFixture();
    const pause = pauseTempWrite();
    const pending = publish();
    const result = pending.catch((error) => error);
    await pause.ready;
    backed.db.users.find((row) => row.id === 'owner')!.bio = 'New unrelated words';
    const ordinarySave = persistDatabase(backed.db, file);
    pause.release();
    expect(await result).toMatchObject({ code: 'CONFLICT' });
    await ordinarySave;
    const reloaded = await loadDatabase(file);
    expect(reloaded.projectNeeds).toEqual([]);
    expect(reloaded.users.find((row) => row.id === 'owner')!.bio).toBe('New unrelated words');
  });
  it('rechecks target visibility after a real temporary write without saving the pending edit', async () => {
    const { file, backed } = await backedFixture();
    const first = await publish('target-before-pause', {
      ...content,
      destination: { kind: 'CHANNEL', id: channelId },
    });
    const pause = pauseTempWrite();
    const pending = app.updateProjectNeed('owner', slug, first.need.id, {
      expectedRevision: 1,
      content: { ...first.need.content, summary: 'Do not save after target removal' },
    });
    const result = pending.catch((error) => error);
    await pause.ready;
    backed.db.channels = backed.db.channels.filter((row) => row.id !== channelId);
    const ordinarySave = persistDatabase(backed.db, file);
    pause.release();
    expect(await result).toMatchObject({ code: 'NOT_FOUND' });
    await ordinarySave;
    const reloaded = await createFileBackedApp(file);
    expect(reloaded.db.projectNeeds[0]).toMatchObject({
      revision: 1,
      content: { summary: content.summary },
    });
    expect((await reloaded.listPublicProjectNeeds()).items).toEqual([]);
  });
  it('rechecks a newer observed revision during real disk I/O before replacing the durable file', async () => {
    const { file, backed } = await backedFixture();
    const first = await publish();
    const pause = pauseTempWrite();
    const pending = app.updateProjectNeed('owner', slug, first.need.id, {
      expectedRevision: 1,
      content: { ...content, summary: 'Losing edit' },
    });
    const result = pending.catch((error) => error);
    await pause.ready;
    backed.db.projectNeeds[0]!.revision = 2;
    backed.db.projectNeeds[0]!.content.summary = 'Newer observed edit';
    const ordinarySave = persistDatabase(backed.db, file);
    pause.release();
    expect(await result).toMatchObject({ code: 'CONFLICT' });
    await ordinarySave;
    expect((await loadDatabase(file)).projectNeeds[0]).toMatchObject({
      revision: 2,
      content: { summary: 'Newer observed edit' },
    });
  });
  it('keeps prior durable and memory state on rename failure and removes the uncommitted temporary file', async () => {
    const { file, directory, backed } = await backedFixture();
    const before = await readFile(file, 'utf8');
    io.failRename = true;
    await expect(publish()).rejects.toThrow('Synthetic rename failure');
    expect(await readFile(file, 'utf8')).toBe(before);
    expect(backed.db.projectNeeds).toEqual([]);
    expect((await readdir(directory)).filter((name) => name.endsWith('.tmp'))).toEqual([]);
    io.failRename = false;
    expect((await publish()).created).toBe(true);
  });
  it('recovers a lost response after real durable commit without another creation', async () => {
    const { file, backed } = await backedFixture();
    registerTaskPublicationPersistence(backed, async (snapshot, commit, validate) => {
      await persistDatabase(snapshot, file, commit, validate);
      throw new Error('Lost response after commit');
    });
    await expect(publish()).rejects.toThrow('Lost response after commit');
    const saved = (await loadDatabase(file)).projectNeeds[0]!;
    const reloaded = await createFileBackedApp(file);
    expect(await reloaded.findCreatedProjectNeed('owner', slug, 'initial-request')).toMatchObject({
      id: saved.id,
    });
    expect(
      await reloaded.publishProjectNeed('owner', slug, { requestKey: 'initial-request', content }),
    ).toMatchObject({ created: false, need: { id: saved.id } });
    expect((await loadDatabase(file)).projectNeeds).toHaveLength(1);
  });
});
