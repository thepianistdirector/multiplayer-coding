import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import { MultiplayerApp, type AppContract, type User } from '@multiplayer/server';
import { revalidatePath } from 'next/cache';
import { currentActor } from '../lib/actor';
import { getApp } from '../lib/app-instance';
import { createOrganizationProjectAction } from '../app/o/[orgSlug]/projects/new/actions';
import {
  ASSOCIATION_UNCONFIRMED_MESSAGE,
  ORGANIZATION_ACCESS_MESSAGE,
  ORGANIZATION_UNCONFIRMED_MESSAGE,
  isOrganizationMember,
  memberProfileHref,
  organizationProjectNewPath,
  organizationProjectsPath,
  projectAssociationConfirmed,
  projectDraftKey,
} from '../lib/organization-project-form';
import { runProjectCreateAction } from '../lib/project-create-action';
import { createdProjectHref, emptyProjectFormValues } from '../lib/project-create-form';
import { classifyCallbackQuery } from '../lib/project-creation-return';

// The exported action is exercised directly; only its session, app and cache doors are replaced.
vi.mock('../lib/actor', () => ({ currentActor: vi.fn(), requireActor: vi.fn() }));
vi.mock('../lib/app-instance', () => ({ getApp: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

const SLUG = 'aster-labs';
const ORG = { id: 'org_aster', slug: SLUG, name: 'Aster Labs', description: '', websiteUrl: null, billingAccountId: 'b', createdAt: 1 };
const founder = { id: 'usr_founder', username: 'founder', displayName: 'Founder Chen' } as User;
const details = [{ id: 'image-one', altText: 'A shared garden', caption: 'An early sketch', isReference: true }];

/** A submission as the browser sends it, optionally with fields a tampered form might add. */
function form(images = details, overrides: Record<string, string> = {}) {
  const fields = {
    ...emptyProjectFormValues(),
    name: ' Garden ',
    slug: 'garden',
    tagline: ' Grow together ',
    repositoryCandidateId: 'candidate-original',
    orderedMediaIds: JSON.stringify(images.map((row) => row.id)),
    imageDetails: JSON.stringify(images),
  };
  const data = new FormData();
  for (const [key, value] of Object.entries({ ...fields, ...overrides })) data.set(key, value);
  return { data, fields };
}

function appWith(options: { members?: Array<{ userId: string; role: string }>; organizationId?: string | null; staged?: string[] } = {}) {
  const organizationId = options.organizationId === undefined ? ORG.id : options.organizationId;
  const result = {
    project: { id: 'project-one', slug: 'garden', organizationId },
    repository: { id: 'repository-one', projectId: 'project-one' },
  } as unknown as Awaited<ReturnType<AppContract['createProjectWithRepository']>>;
  const methods = {
    getOrganization: vi.fn().mockResolvedValue(ORG),
    listOrganizationMembers: vi.fn().mockResolvedValue({
      org: ORG,
      members: options.members ?? [{ userId: founder.id, role: 'ORG_OWNER', displayName: founder.displayName, username: 'founder' }],
    }),
    listStagedProjectMedia: vi.fn().mockResolvedValue((options.staged ?? ['image-one']).map((id) => ({ id }))),
    updateStagedProjectMediaDetails: vi.fn().mockResolvedValue([]),
    createProjectWithRepository: vi.fn().mockResolvedValue(result),
    listProjectMedia: vi.fn().mockResolvedValue(details),
  };
  return { app: methods as unknown as AppContract, methods, result };
}

describe('organization project paths and membership', () => {
  it('builds exact, encoded organization routes', () => {
    expect(organizationProjectsPath(SLUG)).toBe('/o/aster-labs/projects');
    expect(organizationProjectNewPath(SLUG)).toBe('/o/aster-labs/projects/new');
    expect(organizationProjectsPath('a b/c')).toBe('/o/a%20b%2Fc/projects');
  });

  it('counts any actual member in any role, and nobody else', () => {
    const members = [
      { userId: 'owner', role: 'ORG_OWNER' },
      { userId: 'admin', role: 'ORG_ADMIN' },
      { userId: 'billing', role: 'ORG_BILLING_ADMIN' },
      { userId: 'member', role: 'ORG_MEMBER' },
      { userId: 'guest', role: 'ORG_GUEST' },
    ];
    for (const member of members) expect(isOrganizationMember(members, member.userId)).toBe(true);
    expect(isOrganizationMember(members, 'stranger')).toBe(false);
    expect(isOrganizationMember(members, null)).toBe(false);
    expect(isOrganizationMember([], 'owner')).toBe(false);
  });

  it('reads membership from the accepted contract on a real in-memory app', async () => {
    const app = new MultiplayerApp();
    for (const id of ['owner', 'other']) {
      await app.createSeedUser({ id, email: `${id}@local.test`, username: id, displayName: id, password: 'password123', bio: '' });
    }
    await app.createOrganization('owner', { name: 'Aster Labs', slug: SLUG });
    const { members } = await app.listOrganizationMembers(SLUG, 'owner');
    expect(isOrganizationMember(members, 'owner')).toBe(true);
    expect(isOrganizationMember(members, 'other')).toBe(false);
    // The accepted projection names the exact profile username, which is what a row may link to.
    expect(members.map((member) => memberProfileHref(member.username))).toEqual(['/u/owner']);
  });
});

describe('member profile links', () => {
  it('links only an exact projected username and keeps a null one as text', () => {
    expect(memberProfileHref('founder')).toBe('/u/founder');
    expect(memberProfileHref('name with/slash')).toBe('/u/name%20with%2Fslash');
    expect(memberProfileHref(null)).toBeNull();
    expect(memberProfileHref('')).toBeNull();
  });
});

describe('personal New route query', () => {
  it('shows the form only when no attempt is present; any present attempt is a callback that fails closed or resolves', () => {
    expect(classifyCallbackQuery({}).kind).toBe('absent');
    expect(classifyCallbackQuery({ github: 'connected' }).kind).toBe('absent');
    // These three previously parsed to null and fell through to the personal form.
    expect(classifyCallbackQuery({ github: 'connected', attempt: '' }).kind).toBe('invalid');
    expect(classifyCallbackQuery({ github: 'connected', attempt: 'a/b' }).kind).toBe('invalid');
    expect(classifyCallbackQuery({ github: 'connected', attempt: ['ghc_one', 'ghc_two'] }).kind).toBe('invalid');
    expect(classifyCallbackQuery({ github: 'connected', attempt: 'ghc_one' }).kind).toBe('attempt');
  });
});

describe('draft keys', () => {
  it('keeps the personal key and separates actors and organizations', () => {
    expect(projectDraftKey('usr_a', null)).toBe('tanduna:new-project:usr_a:v1');
    const keys = [
      projectDraftKey('usr_a', null),
      projectDraftKey('usr_a', 'org_1'),
      projectDraftKey('usr_a', 'org_2'),
      projectDraftKey('usr_b', 'org_1'),
      projectDraftKey('usr_b', null),
    ];
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('association confirmation', () => {
  it('accepts exactly the bound organization or exactly no organization', () => {
    const fixed = { id: ORG.id, slug: SLUG };
    expect(projectAssociationConfirmed({ organizationId: ORG.id }, fixed)).toBe(true);
    expect(projectAssociationConfirmed({ organizationId: 'org_other' }, fixed)).toBe(false);
    expect(projectAssociationConfirmed({ organizationId: null }, fixed)).toBe(false);
    expect(projectAssociationConfirmed({}, fixed)).toBe(false);
    expect(projectAssociationConfirmed(null, fixed)).toBe(false);
    expect(projectAssociationConfirmed({ organizationId: null }, null)).toBe(true);
    expect(projectAssociationConfirmed({}, null)).toBe(true);
    expect(projectAssociationConfirmed({ organizationId: ORG.id }, null)).toBe(false);
  });

  it('sends a confirmed creation to the organization list, and recovery to the images page naming the organization', () => {
    expect(createdProjectHref({ status: 'created', projectSlug: 'garden', imageDetailsApplied: true, message: null, organizationSlug: SLUG })).toBe('/o/aster-labs/projects');
    expect(createdProjectHref({ status: 'created', projectSlug: 'garden', imageDetailsApplied: false, message: null, organizationSlug: SLUG })).toBe(
      '/p/garden/images?creationRecovered=1&organization=aster-labs',
    );
    expect(createdProjectHref({ status: 'created', projectSlug: 'garden', imageDetailsApplied: true, message: null })).toBe('/p/garden');
    expect(createdProjectHref({ status: 'created', projectSlug: 'garden', imageDetailsApplied: false, message: null })).toBe('/p/garden/images?creationRecovered=1');
  });
});

describe('create action with a fixed organization', () => {
  it('creates inside the trusted organization regardless of what the form claims', async () => {
    const { app, methods } = appWith();
    const { data } = form([], { organizationId: 'org_attacker', organizationSlug: 'evil', returnTo: 'https://evil.test/' });
    const response = await runProjectCreateAction(app, founder.id, data, { id: ORG.id, slug: SLUG });
    expect(response).toMatchObject({ status: 'success', imageDetailsApplied: true, project: { organizationId: ORG.id } });
    expect(methods.createProjectWithRepository).toHaveBeenCalledWith(founder.id, {
      repositoryCandidateId: 'candidate-original',
      orderedMediaIds: [],
      project: { name: 'Garden', slug: 'garden', tagline: 'Grow together', descriptionMarkdown: '', visibility: 'PUBLIC', kind: 'OPEN_SOURCE', organizationId: ORG.id },
    });
  });

  it('keeps the personal input shape when no organization is fixed', async () => {
    const { app, methods } = appWith({ organizationId: null });
    const { data } = form([], { organizationId: 'org_attacker' });
    expect(await runProjectCreateAction(app, founder.id, data)).toMatchObject({ status: 'success' });
    expect(methods.createProjectWithRepository.mock.calls[0]?.[1].project).not.toHaveProperty('organizationId');
  });

  it.each([
    ['another organization', 'org_other'],
    ['no organization', null],
  ])('leaves a returned project with %s unconfirmed instead of a personal fallback', async (_label, organizationId) => {
    const { app, methods } = appWith({ organizationId });
    const { data, fields } = form();
    const response = await runProjectCreateAction(app, founder.id, data, { id: ORG.id, slug: SLUG });
    expect(response).toEqual({ status: 'rejected', reason: 'stale', message: ASSOCIATION_UNCONFIRMED_MESSAGE, values: fields });
    expect(methods.listProjectMedia).not.toHaveBeenCalled();
  });

  it('leaves a personal creation that came back inside an organization unconfirmed', async () => {
    const { app } = appWith({ organizationId: 'org_other' });
    const { data } = form([]);
    expect(await runProjectCreateAction(app, founder.id, data)).toMatchObject({ status: 'rejected', reason: 'stale' });
  });

  it('replays a completed organization creation with an expired candidate and unconfirmed image words', async () => {
    const { app, methods } = appWith({ staged: [] });
    const changed = [{ ...details[0]!, caption: 'Changed after the response was lost' }];
    const response = await runProjectCreateAction(app, founder.id, form(changed, { repositoryCandidateId: 'expired-completed' }).data, { id: ORG.id, slug: SLUG });
    expect(response).toMatchObject({ status: 'success', imageDetailsApplied: false, project: { organizationId: ORG.id } });
    expect(methods.updateStagedProjectMediaDetails).not.toHaveBeenCalled();
    expect(methods.createProjectWithRepository.mock.calls[0]?.[1].project).toMatchObject({ organizationId: ORG.id });
  });
});

describe('organization create server action', () => {
  beforeEach(() => {
    vi.mocked(currentActor).mockReset();
    vi.mocked(getApp).mockReset();
    vi.mocked(revalidatePath).mockReset();
  });

  it('returns a retained-form denial for an expired session and calls nothing', async () => {
    vi.mocked(currentActor).mockResolvedValue(null);
    const { data, fields } = form();
    expect(await createOrganizationProjectAction(SLUG, { status: 'idle' }, data)).toEqual({
      status: 'rejected',
      reason: 'forbidden',
      message: ORGANIZATION_ACCESS_MESSAGE,
      values: fields,
    });
    expect(getApp).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('denies a non-member before any staged image is touched or anything is created', async () => {
    vi.mocked(currentActor).mockResolvedValue(founder);
    const { app, methods } = appWith({ members: [{ userId: 'someone-else', role: 'ORG_OWNER' }] });
    vi.mocked(getApp).mockResolvedValue(app);
    const { data, fields } = form();
    expect(await createOrganizationProjectAction(SLUG, { status: 'idle' }, data)).toMatchObject({ status: 'rejected', reason: 'forbidden', values: fields });
    expect(methods.listStagedProjectMedia).not.toHaveBeenCalled();
    expect(methods.updateStagedProjectMediaDetails).not.toHaveBeenCalled();
    expect(methods.createProjectWithRepository).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it.each(['NOT_FOUND', 'FORBIDDEN', 'UNAUTHORIZED'] as const)('denies when the organization read answers %s, without raw error text', async (code) => {
    vi.mocked(currentActor).mockResolvedValue(founder);
    const { app, methods } = appWith();
    methods.getOrganization.mockRejectedValue(new DomainError(code, 'hidden detail token=abc'));
    vi.mocked(getApp).mockResolvedValue(app);
    const response = await createOrganizationProjectAction(SLUG, { status: 'idle' }, form().data);
    expect(response).toMatchObject({ status: 'rejected', reason: 'forbidden' });
    expect(JSON.stringify(response)).not.toContain('token=abc');
    expect(methods.createProjectWithRepository).not.toHaveBeenCalled();
  });

  it('refuses an empty bound slug and an organization read that names another slug', async () => {
    vi.mocked(currentActor).mockResolvedValue(founder);
    const { app, methods } = appWith();
    vi.mocked(getApp).mockResolvedValue(app);
    expect(await createOrganizationProjectAction('', { status: 'idle' }, form().data)).toMatchObject({ status: 'rejected', reason: 'forbidden' });
    methods.getOrganization.mockResolvedValue({ ...ORG, slug: 'other-org' });
    expect(await createOrganizationProjectAction(SLUG, { status: 'idle' }, form().data)).toMatchObject({ status: 'rejected', reason: 'forbidden' });
    expect(methods.createProjectWithRepository).not.toHaveBeenCalled();
  });

  it('creates from the bound route and fresh reads, ignores tampered fields, and revalidates the organization list', async () => {
    vi.mocked(currentActor).mockResolvedValue(founder);
    const { app, methods } = appWith();
    vi.mocked(getApp).mockResolvedValue(app);
    const { data } = form([], { organizationId: 'org_attacker', orgSlug: 'evil', returnTo: '/evil' });
    const response = await createOrganizationProjectAction(SLUG, { status: 'idle' }, data);
    expect(response).toEqual({ status: 'created', projectSlug: 'garden', imageDetailsApplied: true, message: null, organizationSlug: SLUG });
    expect(methods.getOrganization).toHaveBeenCalledWith(SLUG, founder.id);
    expect(methods.listOrganizationMembers).toHaveBeenCalledWith(SLUG, founder.id);
    expect(methods.createProjectWithRepository).toHaveBeenCalledWith(founder.id, expect.objectContaining({ project: expect.objectContaining({ organizationId: ORG.id }) }));
    expect(vi.mocked(revalidatePath).mock.calls.map((call) => call[0])).toContain('/o/aster-labs/projects');
    expect(createdProjectHref(response as Extract<typeof response, { status: 'created' }>)).toBe('/o/aster-labs/projects');
  });

  it('does not report success or revalidate when the core answers with a project outside the organization', async () => {
    vi.mocked(currentActor).mockResolvedValue(founder);
    const { app } = appWith({ organizationId: null });
    vi.mocked(getApp).mockResolvedValue(app);
    const { data, fields } = form([]);
    expect(await createOrganizationProjectAction(SLUG, { status: 'idle' }, data)).toEqual({
      status: 'rejected',
      reason: 'stale',
      message: ASSOCIATION_UNCONFIRMED_MESSAGE,
      values: fields,
    });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('passes core refusals through as retained-form state', async () => {
    vi.mocked(currentActor).mockResolvedValue(founder);
    const { app, methods } = appWith();
    methods.createProjectWithRepository.mockRejectedValue(new DomainError('CONFLICT', 'Project slug taken'));
    vi.mocked(getApp).mockResolvedValue(app);
    const { data, fields } = form([]);
    expect(await createOrganizationProjectAction(SLUG, { status: 'idle' }, data)).toMatchObject({ status: 'rejected', reason: 'conflict', values: fields });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('reports a failed session or app read as unconfirmed with the values kept and no raw text', async () => {
    vi.mocked(currentActor).mockRejectedValue(new Error('session store down: secret=xyz'));
    const { data, fields } = form();
    const response = await createOrganizationProjectAction(SLUG, { status: 'idle' }, data);
    expect(response).toEqual({ status: 'rejected', reason: 'transport', message: ORGANIZATION_UNCONFIRMED_MESSAGE, values: fields });
    expect(JSON.stringify(response)).not.toContain('secret');
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
