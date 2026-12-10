import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { type AppContract } from '@multiplayer/server';
import PublicProjectPage from '../app/projects/[projectSlug]/page';
import { createTestApp, type TestApp } from '../../../packages/server/tests/helpers/test-app';

const env = vi.hoisted(() => ({
  app: null as unknown as AppContract,
  actor: null as null | { id: string; displayName: string; username: string },
}));
vi.mock('../lib/app-instance', () => ({ getApp: async () => env.app, saveApp: vi.fn() }));
vi.mock('../lib/actor', () => ({
  currentActor: async () => env.actor,
  requireActor: async () => env.actor,
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  notFound: () => {
    throw Object.assign(new Error('not found'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;404' });
  },
}));

let app: TestApp;
beforeEach(async () => {
  vi.stubGlobal('React', React);
  app = await createTestApp();
  env.app = app;
  for (const id of ['owner', 'invitee', 'outsider'])
    await app.createSeedUser({
      id,
      email: `${id}@fixture.invalid`,
      username: `${id}_fixture`,
      displayName: id,
      password: 'Synthetic-only-12345',
    });
});
afterEach(() => vi.unstubAllGlobals());

const project = (visibility: 'PRIVATE' | 'UNLISTED') =>
  app.createSeedProject('owner', {
    slug: 'demo',
    name: 'Demo',
    tagline: 'Fixture',
    descriptionMarkdown: '',
    visibility,
    kind: 'OPEN_SOURCE',
  });
const openPageAs = (id: string) => {
  env.actor = { id, displayName: id, username: `${id}_fixture` };
  return PublicProjectPage({ params: Promise.resolve({ projectSlug: 'demo' }) });
};

it.each(['PRIVATE', 'UNLISTED'] as const)('opens a %s project page for an invitee', async (visibility) => {
  const { id } = await project(visibility);
  await app.inviteToProject('owner', id, 'invitee@fixture.invalid');
  expect((await openPageAs('invitee')).props.campaign.project.id).toBe(id);
});

it('hides a private project page from an outsider', async () => {
  await project('PRIVATE');
  await expect(openPageAs('outsider')).rejects.toMatchObject({ digest: 'NEXT_HTTP_ERROR_FALLBACK;404' });
});
