import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MultiplayerApp, type AppContract } from '@multiplayer/server';
import PublicProjectPage from '../app/projects/[projectSlug]/page';
import NeedsPage from '../app/p/[projectSlug]/needs/page';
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
let app: MultiplayerApp;
beforeEach(async () => {
  vi.stubGlobal('React', React);
  app = new MultiplayerApp();
  env.app = app;
  for (const id of ['owner', 'invitee', 'outsider'])
    await app.createSeedUser({
      id,
      email: `${id}@fixture.invalid`,
      username: `${id}_fixture`,
      displayName: id,
      password: 'Synthetic-only-12345',
    });
  env.actor = { id: 'owner', displayName: 'owner', username: 'owner_fixture' };
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
async function project(visibility: 'PUBLIC' | 'PRIVATE' | 'UNLISTED') {
  return app.createSeedProject('owner', {
    slug: 'demo',
    name: 'Demo',
    tagline: 'Fixture',
    descriptionMarkdown: '',
    visibility,
    kind: 'OPEN_SOURCE',
  });
}
it.each(['PRIVATE', 'UNLISTED'] as const)(
  'row-visible %s invitees retain presentation without a needs disclosure or false empty claim',
  async (visibility) => {
    const p = await project(visibility);
    await app.publishProjectNeed('owner', 'demo', {
      requestKey: 'fixture-need',
      content: {
        kind: 'DEVELOPMENT',
        summary: 'Private need',
        skills: [],
        destination: { kind: 'PROJECT' },
      },
    });
    await app.inviteToProject('owner', p.id, 'invitee@fixture.invalid');
    env.actor = { id: 'invitee', displayName: 'invitee', username: 'invitee_fixture' };
    expect((await app.listPublicProjectOverview('demo', 'invitee')).project.id).toBe(p.id);
    await expect(app.listProjectNeeds('demo', 'invitee')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    const page = await PublicProjectPage({ params: Promise.resolve({ projectSlug: 'demo' }) });
    expect(page.props.campaign.needs).toBeNull();
  },
);
it.each([
  { after: 'not-a-cursor' },
  { after: 'x'.repeat(601) },
  { edit: 'invalid/id' },
  { edit: 'x'.repeat(201) },
])('malformed needs navigation deliberately returns not found: %j', async (query) => {
  await project('PUBLIC');
  await expect(
    NeedsPage({
      params: Promise.resolve({ projectSlug: 'demo' }),
      searchParams: Promise.resolve(query),
    }),
  ).rejects.toMatchObject({ digest: 'NEXT_HTTP_ERROR_FALLBACK;404' });
});
it('private outsiders fail before navigation reads, while unrelated failures remain failures', async () => {
  await project('PRIVATE');
  env.actor = { id: 'outsider', displayName: 'outsider', username: 'outsider_fixture' };
  const read = vi.spyOn(app, 'listProjectNeeds');
  await expect(
    NeedsPage({
      params: Promise.resolve({ projectSlug: 'demo' }),
      searchParams: Promise.resolve({ after: 'bad', edit: 'invalid/id' }),
    }),
  ).rejects.toMatchObject({ digest: 'NEXT_HTTP_ERROR_FALLBACK;404' });
  expect(read).not.toHaveBeenCalled();
  env.actor = { id: 'owner', displayName: 'owner', username: 'owner_fixture' };
  const failure = new Error('Synthetic database outage');
  read.mockRejectedValue(failure);
  await expect(
    PublicProjectPage({ params: Promise.resolve({ projectSlug: 'demo' }) }),
  ).rejects.toBe(failure);
  await expect(
    NeedsPage({
      params: Promise.resolve({ projectSlug: 'demo' }),
      searchParams: Promise.resolve({}),
    }),
  ).rejects.toBe(failure);
});

it('marks the chosen need status as the current filter', async () => {
  await project('PUBLIC');
  const html = renderToStaticMarkup(
    await NeedsPage({
      params: Promise.resolve({ projectSlug: 'demo' }),
      searchParams: Promise.resolve({ status: 'filled' }),
    }),
  );
  const current = [...html.matchAll(/<a[^>]*aria-current="true"[^>]*>([^<]*)</g)].map((match) => match[1]);
  expect(current).toEqual(['Filled']);
  expect(html).toContain('aria-label="Need status" class="td-seg"');
});
