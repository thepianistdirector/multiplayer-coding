import { expect, it, vi } from 'vitest';
import { defaultAdapters } from '@multiplayer/server';
import { runProjectCreateAction } from '../lib/project-create-action';
import { emptyProjectFormValues } from '../lib/project-create-form';
import { createTestApp, countRows, insertTestRow } from '../../../packages/server/tests/helpers/test-app';

it('earlier action must not confirm its caption when a concurrent create attaches different metadata', async () => {
  const adapters = defaultAdapters();
  let entered!: () => void, release!: (value: unknown) => void;
  const firstEntered = new Promise<void>((resolve) => { entered = resolve; });
  const repository = { id: 42, nodeId: 'R_42', name: 'garden', fullName: 'octo/garden', owner: { id: 7, nodeId: 'U_7', login: 'octo', htmlUrl: 'https://github.com/octo' }, private: false, htmlUrl: 'https://github.com/octo/garden', defaultBranch: 'main' };
  const facts = { repository, license: null };
  const getRepositoryFacts = vi.fn().mockImplementationOnce(() => { entered(); return new Promise((resolve) => { release = resolve; }); }).mockResolvedValue(facts);
  adapters.githubConnection = { mode: 'live', userClient: {} as never, appClient: { getRepositoryFacts } as never };
  const app = await createTestApp({ adapters });
  await app.createSeedUser({ id: 'owner', email: 'owner@review.test', username: 'review_owner', displayName: 'Owner', password: 'password123' });
  await insertTestRow('source_control_identities', { id: 'identity', userId: 'owner', provider: 'github', providerUserId: '7', providerNodeId: 'U_7', login: 'octo', createdAt: 1, refreshedAt: 1 });
  await insertTestRow('github_connection_states', { id: 'connection', stateHash: 'race-state', userId: 'owner', projectId: null, purpose: 'project_creation', createdAt: 1, expiresAt: Date.now() + 3_600_000, consumedAt: 1 });
  await insertTestRow('github_repository_candidates', { id: 'candidate', connectionId: 'connection', userId: 'owner', projectId: null, installationId: 9, installationAccountId: 7, installationAccountNodeId: 'U_7', installationAccountLogin: 'octo', repositoryId: 42, repositoryNodeId: 'R_42', name: 'garden', fullName: 'octo/garden', ownerId: 7, ownerNodeId: 'U_7', ownerLogin: 'octo', htmlUrl: 'https://github.com/octo/garden', defaultBranch: 'main', visibility: 'PUBLIC', permissions: null, expiresAt: Date.now()+60_000, createdProjectId: null, creationInput: null });
  const image = await app.createStagedProjectMedia('owner', { uploadKey: 'review-race-upload', bytes: Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64')), contentType: 'image/png', altText: 'A garden' });
  const form = (caption: string) => {
    const data = new FormData();
    const fields = { ...emptyProjectFormValues(), name: 'Garden', slug: 'garden', tagline: 'Grow together', repositoryCandidateId: 'candidate', orderedMediaIds: JSON.stringify([image.id]), imageDetails: JSON.stringify([{ id: image.id, altText: 'A garden', caption, isReference: true }]) };
    for (const [key,value] of Object.entries(fields)) data.set(key,value);
    return data;
  };
  const first = runProjectCreateAction(app, 'owner', form('Caption A'));
  await firstEntered;
  const second = await runProjectCreateAction(app, 'owner', form('Caption B'));
  expect(second.status).toBe('success');
  release(facts);
  const earlier = await first;
  const saved = await app.listProjectMedia('garden', 'owner');
  expect(await countRows('projects')).toBe(1);
  expect(saved[0]!.caption).toBe('Caption B');
  expect(earlier).toMatchObject({ status: 'success', imageDetailsApplied: false });
});
