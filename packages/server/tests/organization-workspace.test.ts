import * as domain from '@multiplayer/domain';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { persistDatabase, createFileBackedApp } from '../src/persist.js';
import { registerTaskPublicationPersistence } from '../src/task-publication-file-persistence.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultAdapters, MultiplayerApp } from '../src/app.js';
import type { GitHubConnectionAdapter } from '../src/source-control.js';
import { createTestApp, ownerTestPool, type TestApp } from './helpers/test-app.js';

const account = {
  id: 7,
  nodeId: 'U_7',
  login: 'personal-owner',
  htmlUrl: 'https://github.com/personal-owner',
};
const repository = {
  id: 42,
  nodeId: 'R_42',
  name: 'shared-work',
  fullName: 'personal-owner/shared-work',
  owner: account,
  private: false,
  htmlUrl: 'https://github.com/personal-owner/shared-work',
  defaultBranch: 'main',
  permissions: { admin: false, maintain: true, push: true, pull: true },
};
function provider() {
  let selectedRepository = repository;
  const facts = vi.fn(async () => ({ repository: { ...selectedRepository }, license: null }));
  const adapter: GitHubConnectionAdapter = {
    mode: 'live',
    userClient: {
      authorizationUrl: (state) =>
        `https://synthetic.invalid/oauth?state=${encodeURIComponent(state)}`,
      exchangeCode: async () => ({
        accessToken: 'unusable-local-fixture',
        tokenType: 'bearer',
        scope: [],
        expiresInSeconds: 1000,
        refreshToken: null,
        refreshTokenExpiresInSeconds: null,
      }),
      getAuthenticatedUser: async () => ({
        ...account,
        name: 'Synthetic repository owner',
        avatarUrl: 'https://synthetic.invalid/avatar',
      }),
      listInstallations: async () => [
        {
          id: 99,
          account,
          repositorySelection: 'selected',
          permissions: { contents: 'write' },
          targetType: 'User',
          htmlUrl: 'https://synthetic.invalid/installation',
          suspendedAt: null,
        },
      ],
      listInstallationRepositories: async () => [
        { installationId: 99, installationAccount: account, repository: selectedRepository },
      ],
    },
    appClient: { getRepositoryFacts: facts } as unknown as Extract<
      GitHubConnectionAdapter,
      { mode: 'live' }
    >['appClient'],
  };
  return {
    adapter,
    facts,
    selectRepository(next: typeof repository) {
      selectedRepository = next;
    },
  };
}
async function membership(
  app: TestApp,
  organizationId: string,
  userId: string,
  role: 'ORG_MEMBER' | 'ORG_ADMIN',
) {
  if (app instanceof MultiplayerApp)
    app.db.organizationMembers.push({ organizationId, userId, role });
  else
    await ownerTestPool()!.query(
      'INSERT INTO org_members(organization_id,user_id,role) VALUES($1,$2,$3)',
      [organizationId, userId, role],
    );
}
async function fixture() {
  const fake = provider();
  const app = await createTestApp({
    adapters: { ...defaultAdapters(), githubConnection: fake.adapter },
  });
  for (const id of ['owner', 'member', 'admin', 'other'])
    await app.createSeedUser({
      id,
      username: 'verified_' + id,
      displayName: 'Authored label ' + id,
      email: id + '@t069.local.test',
      password: 'synthetic-password-t069',
    });
  const org = await app.createOrganization('owner', {
    slug: 'organization-fixture',
    name: 'Organization fixture',
  });
  await membership(app, org.id, 'member', 'ORG_MEMBER');
  await membership(app, org.id, 'admin', 'ORG_ADMIN');
  return { app, fake, org };
}
async function candidate(app: TestApp, actorId: string) {
  const begun = await app.beginGitHubRepositoryConnection(actorId, null, 'project_creation');
  const state = new URL(begun.authorizationUrl).searchParams.get('state')!;
  return (await app.completeGitHubRepositoryConnection(actorId, { state, code: 'synthetic-code' }))
    .candidates[0]!;
}
const projectFields = {
  name: 'Organization work',
  slug: 'organization-work',
  tagline: 'Fixture',
  descriptionMarkdown: 'Authored project',
  visibility: 'PUBLIC' as const,
  kind: 'OPEN_SOURCE' as const,
};
afterEach(() => vi.restoreAllMocks());

describe('organization member public-profile projection', () => {
  it('returns only exact public usernames and preserves authored names and roles for existing members', async () => {
    const { app, org } = await fixture();
    for (const viewer of ['owner', 'member', 'admin']) {
      const view = await app.listOrganizationMembers(org.slug, viewer);
      expect([...view.members].sort((a, b) => a.userId.localeCompare(b.userId))).toEqual([
        {
          userId: 'admin',
          role: 'ORG_ADMIN',
          displayName: 'Authored label admin',
          username: 'verified_admin',
        },
        {
          userId: 'member',
          role: 'ORG_MEMBER',
          displayName: 'Authored label member',
          username: 'verified_member',
        },
        {
          userId: 'owner',
          role: 'ORG_OWNER',
          displayName: 'Authored label owner',
          username: 'verified_owner',
        },
      ]);
      for (const row of view.members) {
        const profile = await app.getPublicProfile(row.username!);
        expect(profile.username).toBe(row.username);
        expect(profile.displayName).toBe(row.displayName);
        expect(Object.keys(row).sort()).toEqual(['displayName', 'role', 'userId', 'username']);
      }
    }
  });
  it('preserves hidden organization nonenumeration and each backend existing public member visibility', async () => {
    const { app, org } = await fixture();
    for (const viewer of ['other', null])
      for (const slug of [org.slug, 'missing-organization'])
        await expect(app.listOrganizationMembers(slug, viewer)).rejects.toMatchObject({
          code: 'NOT_FOUND',
        });
    await app.createSeedProject('owner', { ...projectFields, organizationId: org.id });
    for (const viewer of ['other', null]) {
      const view = await app.listOrganizationMembers(org.slug, viewer);
      expect(view.org.id).toBe(org.id);
      // File fixture historically lists the public organization's members; PostgreSQL retains is_org_member RLS.
      expect(view.members).toHaveLength(app instanceof MultiplayerApp ? 3 : 0);
      for (const row of view.members)
        expect((await app.getPublicProfile(row.username!)).username).toBe(row.username);
    }
  });
  it.skipIf(process.env.TEST_PG === '1')(
    'returns null for an unavailable file public profile without inventing a username',
    async () => {
      const { app, org } = await fixture();
      const local = app as MultiplayerApp;
      local.db.users = local.db.users.filter((user) => user.id !== 'member');
      expect(
        (await app.listOrganizationMembers(org.slug, 'owner')).members.find(
          (row) => row.userId === 'member',
        ),
      ).toEqual({ userId: 'member', role: 'ORG_MEMBER', displayName: 'member', username: null });
      await expect(app.getPublicProfile('verified_member')).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      expect(
        (await app.listOrganizationMembers(org.slug, 'owner')).members.find(
          (row) => row.userId === 'owner',
        )?.username,
      ).toBe('verified_owner');
    },
  );
});

describe('fixed organization repository-first creation', () => {
  it.each(['owner', 'member', 'admin'])(
    'preserves affiliation and existing creation permission for %s, including completed replay',
    async (actor) => {
      const { app, fake, org } = await fixture();
      const choice = await candidate(app, actor);
      const before = (await app.listOrganizationMembers(org.slug, 'owner')).members;
      const input = {
        project: { ...projectFields, organizationId: org.id },
        repositoryCandidateId: choice.id,
      };
      const created = await app.createProjectWithRepository(actor, input);
      expect(created.project.organizationId).toBe(org.id);
      expect(created.project.ownerUserId).toBe(actor);
      expect(created.repository.projectId).toBe(created.project.id);
      expect(await app.listOrganizationProjects(org.id, actor)).toEqual([created.project]);
      vi.spyOn(Date, 'now').mockReturnValue(choice.expiresAt + 1);
      expect(await app.createProjectWithRepository(actor, input)).toEqual(created);
      expect(fake.facts).toHaveBeenCalledTimes(1);
      expect(
        (await app.searchProjects(actor)).filter((p) => p.slug === projectFields.slug),
      ).toEqual([created.project]);
      expect((await app.listOrganizationMembers(org.slug, 'owner')).members).toEqual(before);
      for (const organizationId of [null, 'missing-org'])
        await expect(
          app.createProjectWithRepository(actor, {
            ...input,
            project: { ...input.project, organizationId },
          }),
        ).rejects.toMatchObject({ code: 'CONFLICT' });
      expect(await app.listOrganizationProjects(org.id, actor)).toEqual([created.project]);
    },
  );
  it('keeps private organization work private and never falls back to a personal project', async () => {
    const { app, fake, org } = await fixture();
    const choice = await candidate(app, 'member');
    fake.facts.mockResolvedValue({ repository: { ...repository, private: true }, license: null });
    const created = await app.createProjectWithRepository('member', {
      project: {
        ...projectFields,
        organizationId: org.id,
        visibility: 'PRIVATE',
        kind: 'PRIVATE_COMMERCIAL',
      },
      repositoryCandidateId: choice.id,
    });
    expect(created.project.organizationId).toBe(org.id);
    expect(created.repository.visibility).toBe('PRIVATE');
    expect(await app.listOrganizationProjects(org.id, 'member')).toEqual([created.project]);
    for (const viewer of ['other', null]) {
      expect((await app.searchProjects(viewer)).some((p) => p.id === created.project.id)).toBe(
        false,
      );
      await expect(app.getProjectBySlug(created.project.slug, viewer)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      await expect(app.getOrganization(org.slug, viewer)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
    }
  });
  it('rejects missing or unaffiliated organization IDs without consuming the repository choice or creating personal work', async () => {
    const { app, org } = await fixture();
    const choice = await candidate(app, 'other');
    for (const organizationId of [org.id, 'missing-org'])
      await expect(
        app.createProjectWithRepository('other', {
          project: { ...projectFields, organizationId },
          repositoryCandidateId: choice.id,
        }),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(
      (await app.searchProjects('other')).filter((p) => p.slug === projectFields.slug),
    ).toEqual([]);
    expect(await app.listOrganizationProjects(org.id, 'owner')).toEqual([]);
    await membership(app, org.id, 'other', 'ORG_MEMBER');
    const created = await app.createProjectWithRepository('other', {
      project: { ...projectFields, organizationId: org.id },
      repositoryCandidateId: choice.id,
    });
    expect(created.project.organizationId).toBe(org.id);
  });
  it('provider failure leaves no partial or personal project and the same fixed-organization request remains retryable', async () => {
    const { app, fake, org } = await fixture();
    const choice = await candidate(app, 'member');
    const input = {
      project: { ...projectFields, organizationId: org.id },
      repositoryCandidateId: choice.id,
    };
    fake.facts.mockRejectedValueOnce(new Error('Synthetic provider unavailable'));
    await expect(app.createProjectWithRepository('member', input)).rejects.toThrow(
      'Synthetic provider unavailable',
    );
    expect(await app.listOrganizationProjects(org.id, 'member')).toEqual([]);
    expect(
      (await app.searchProjects('member')).filter((p) => p.slug === projectFields.slug),
    ).toEqual([]);
    const created = await app.createProjectWithRepository('member', input);
    expect(created.project.organizationId).toBe(org.id);
    expect(await app.listOrganizationProjects(org.id, 'member')).toEqual([created.project]);
  });
  it('excludes GitHub organization repositories even for a Tanduna organization member', async () => {
    const { app, fake, org } = await fixture();
    const organizationAccount = {
      ...account,
      id: 999,
      nodeId: 'O_999',
      login: 'github-organization',
    };
    const organizationRepository = {
      ...repository,
      owner: organizationAccount,
      fullName: 'github-organization/shared-work',
    };
    if (fake.adapter.mode !== 'live') throw new Error('Invalid synthetic adapter');
    fake.adapter.userClient.listInstallations = async () => [
      {
        id: 99,
        account: organizationAccount,
        repositorySelection: 'selected',
        permissions: { contents: 'write' },
        targetType: 'Organization',
        htmlUrl: 'https://synthetic.invalid/installation',
        suspendedAt: null,
      },
    ];
    fake.adapter.userClient.listInstallationRepositories = async () => [
      {
        installationId: 99,
        installationAccount: organizationAccount,
        repository: organizationRepository,
      },
    ];
    const begun = await app.beginGitHubRepositoryConnection('member', null, 'project_creation');
    const completed = await app.completeGitHubRepositoryConnection('member', {
      state: new URL(begun.authorizationUrl).searchParams.get('state')!,
      code: 'synthetic-code',
    });
    expect(completed.candidates).toEqual([]);
    expect(await app.listGitHubRepositoryCandidates('member')).toEqual([]);
    await expect(
      app.createProjectWithRepository('member', {
        project: { ...projectFields, organizationId: org.id },
        repositoryCandidateId: 'not-an-authorized-choice',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(fake.facts).not.toHaveBeenCalled();
    expect(await app.listOrganizationProjects(org.id, 'member')).toEqual([]);
  });
  it('rejects repository owner changes after a personally owned candidate was selected', async () => {
    const { app, fake, org } = await fixture();
    const choice = await candidate(app, 'member');
    fake.facts.mockResolvedValue({
      repository: { ...repository, owner: { ...account, id: 999, nodeId: 'O_999' } },
      license: null,
    });
    await expect(
      app.createProjectWithRepository('member', {
        project: { ...projectFields, organizationId: org.id },
        repositoryCandidateId: choice.id,
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await app.listOrganizationProjects(org.id, 'member')).toEqual([]);
  });
  it('uses current affiliation after provider I/O, leaving media and the candidate retryable on denial', async () => {
    const { app, fake, org } = await fixture();
    const choice = await candidate(app, 'member');
    const png = Uint8Array.from(
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
        'base64',
      ),
    );
    const media = await app.createStagedProjectMedia('member', {
      uploadKey: 'provider-affiliation-image',
      bytes: png,
      contentType: 'image/png',
      altText: 'Synthetic pixel',
    });
    const choices = await app.listGitHubRepositoryCandidates('member');
    fake.facts.mockImplementationOnce(async () => {
      if (app instanceof MultiplayerApp)
        app.db.organizationMembers = app.db.organizationMembers.filter(
          (m) => !(m.organizationId === org.id && m.userId === 'member'),
        );
      else
        await ownerTestPool()!.query(
          'DELETE FROM org_members WHERE organization_id=$1 AND user_id=$2',
          [org.id, 'member'],
        );
      return { repository: { ...repository }, license: null };
    });
    const input = {
      project: { ...projectFields, organizationId: org.id },
      repositoryCandidateId: choice.id,
      orderedMediaIds: [media.id],
    };
    await expect(app.createProjectWithRepository('member', input)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    expect(
      (await app.searchProjects('member')).filter((p) => p.slug === projectFields.slug),
    ).toEqual([]);
    expect(await app.listStagedProjectMedia('member')).toEqual([media]);
    expect(await app.listGitHubRepositoryCandidates('member')).toEqual(choices);
    await membership(app, org.id, 'member', 'ORG_MEMBER');
    const retried = await app.createProjectWithRepository('member', input);
    expect(retried.project.organizationId).toBe(org.id);
    expect((await app.listProjectMedia(retried.project.slug, 'member'))[0]?.id).toBe(media.id);
  });
  it.skipIf(process.env.TEST_PG === '1')(
    'rechecks affiliation after the awaited private quota lookup and preserves durable staging on denial',
    async () => {
      const { app, fake, org } = await fixture();
      vi.spyOn(domain, 'getProjectPricingPhase').mockReturnValue('AFTER_BETA');
      const local = app as MultiplayerApp;
      const choice = await candidate(app, 'member');
      fake.facts.mockResolvedValue({ repository: { ...repository, private: true }, license: null });
      const dir = await mkdtemp(path.join(tmpdir(), 't069-affiliation-'));
      try {
        const file = path.join(dir, 'app.json');
        registerTaskPublicationPersistence(local, (snapshot, commit) =>
          persistDatabase(snapshot, file, commit),
        );
        const png = Uint8Array.from(
          Buffer.from(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
            'base64',
          ),
        );
        const media = await app.createStagedProjectMedia('member', {
          uploadKey: 'affiliation-race-image',
          bytes: png,
          contentType: 'image/png',
          altText: 'Synthetic local pixel',
        });
        const before = structuredClone(local.db);
        const original = local.userEntitlements.bind(local);
        vi.spyOn(local, 'userEntitlements').mockImplementationOnce(async (...args) => {
          const entitlements = await original(...args);
          local.db.organizationMembers = local.db.organizationMembers.filter(
            (m) => !(m.organizationId === org.id && m.userId === 'member'),
          );
          await persistDatabase(local.db, file);
          return entitlements;
        });
        const input = {
          project: {
            ...projectFields,
            organizationId: org.id,
            visibility: 'PRIVATE' as const,
            kind: 'PRIVATE_COMMERCIAL' as const,
          },
          repositoryCandidateId: choice.id,
          orderedMediaIds: [media.id],
        };
        await expect(app.createProjectWithRepository('member', input)).rejects.toMatchObject({
          code: 'FORBIDDEN',
        });
        const restored = await createFileBackedApp(file);
        restored.adapters.githubConnection = fake.adapter;
        for (const target of [local, restored]) {
          for (const key of [
            'projects',
            'repositories',
            'projectMedia',
            'githubRepositoryCandidates',
            'channels',
            'grants',
            'creditAccounts',
          ] as const)
            expect(target.db[key]).toEqual(before[key]);
          expect((await target.listStagedProjectMedia('member'))[0]?.id).toBe(media.id);
          expect(
            target.db.organizationMembers.some(
              (m) => m.organizationId === org.id && m.userId === 'member',
            ),
          ).toBe(false);
        }
        await membership(restored, org.id, 'member', 'ORG_MEMBER');
        const retried = await restored.createProjectWithRepository('member', input);
        expect(retried.project.organizationId).toBe(org.id);
        expect((await restored.listProjectMedia(retried.project.slug, 'member'))[0]?.id).toBe(
          media.id,
        );
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  );
});

describe('beta repository-first capacity', () => {
  it('creates 22 private and four public projects as an ordinary member, with replay and private isolation', async () => {
    const { app, fake, org } = await fixture();
    const checkout = vi.spyOn(app.adapters.billing, 'createCheckout');
    const beforeEntitlements = await app.userEntitlements('member');
    for (let n = 0; n < 26; n++) {
      const isPrivate = n < 22;
      const name = `beta-capacity-${n}`;
      fake.selectRepository({
        ...repository,
        id: 1000 + n,
        nodeId: `R_${1000 + n}`,
        name,
        fullName: `${account.login}/${name}`,
        htmlUrl: `https://github.com/${account.login}/${name}`,
        private: isPrivate,
      });
      const choice = await candidate(app, 'member');
      const input = {
        project: {
          ...projectFields,
          slug: name,
          name,
          organizationId: org.id,
          visibility: isPrivate ? ('PRIVATE' as const) : ('PUBLIC' as const),
          kind: isPrivate ? ('PRIVATE_COMMERCIAL' as const) : ('OPEN_SOURCE' as const),
        },
        repositoryCandidateId: choice.id,
      };
      const created = await app.createProjectWithRepository('member', input);
      expect(created.repository.projectId).toBe(created.project.id);
      expect(created.project).toMatchObject({
        ownerUserId: 'member',
        organizationId: org.id,
        betaFree: !isPrivate,
      });
      const replay = await app.createProjectWithRepository('member', input);
      expect(replay).toEqual(created);
      expect(replay.project.id).toBe(created.project.id);
      expect((await app.getPublicProject(name, 'member')).id).toBe(created.project.id);
      for (const viewer of [null, 'other']) {
        if (isPrivate)
          await expect(app.getPublicProject(name, viewer)).rejects.toMatchObject({
            code: 'NOT_FOUND',
          });
        else expect((await app.getPublicProject(name, viewer)).id).toBe(created.project.id);
      }
    }
    expect(
      (await app.searchProjects('member')).filter((p) => p.ownerUserId === 'member'),
    ).toHaveLength(26);
    expect(
      (await app.searchProjects('other')).filter((p) => p.ownerUserId === 'member'),
    ).toHaveLength(4);
    expect(await app.userEntitlements('member')).toEqual(beforeEntitlements);
    expect(checkout).not.toHaveBeenCalled();
    // A later operator phase retains quota denial without consuming the candidate.
    fake.selectRepository({
      ...repository,
      id: 2000,
      nodeId: 'R_2000',
      name: 'beta-retry',
      fullName: `${account.login}/beta-retry`,
      htmlUrl: `https://github.com/${account.login}/beta-retry`,
      private: true,
    });
    const choice = await candidate(app, 'member');
    const input = {
      project: {
        ...projectFields,
        slug: 'beta-retry',
        visibility: 'PRIVATE' as const,
        kind: 'PRIVATE_COMMERCIAL' as const,
        organizationId: org.id,
      },
      repositoryCandidateId: choice.id,
    };
    const choices = await app.listGitHubRepositoryCandidates('member');
    const setPhase = async (phase: 'BETA' | 'AFTER_BETA') => {
      if (app instanceof MultiplayerApp)
        vi.spyOn(domain, 'getProjectPricingPhase').mockReturnValue(phase);
      else
        await ownerTestPool()!.query(
          `CREATE OR REPLACE FUNCTION public.project_pricing_phase() RETURNS text LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp AS $$ SELECT '${phase}'::text $$`,
        );
    };
    try {
      await setPhase('AFTER_BETA');
      await expect(app.createProjectWithRepository('member', input)).rejects.toMatchObject({
        code: 'QUOTA_EXCEEDED',
      });
      expect(await app.listGitHubRepositoryCandidates('member')).toEqual(choices);
      expect(
        (await app.searchProjects('member')).filter((p) => p.ownerUserId === 'member'),
      ).toHaveLength(26);
    } finally {
      await setPhase('BETA');
    }
    const recovered = await app.createProjectWithRepository('member', input);
    expect(recovered.project).toMatchObject({
      slug: 'beta-retry',
      visibility: 'PRIVATE',
      betaFree: false,
      organizationId: org.id,
    });
    expect(await app.createProjectWithRepository('member', input)).toEqual(recovered);
    expect(checkout).not.toHaveBeenCalled();
  });
});
