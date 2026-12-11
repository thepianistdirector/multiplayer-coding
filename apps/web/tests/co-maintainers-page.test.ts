import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createSeededTestApp } from '../../../packages/server/tests/helpers/test-app';
import { setCoMaintainerAction } from '../app/projects/[projectSlug]/members/actions';
import MembersPage from '../app/projects/[projectSlug]/members/page';

const mock = vi.hoisted(() => ({ app: vi.fn(), actor: vi.fn() }));
vi.mock('../lib/app-instance', () => ({ getApp: mock.app }));
vi.mock('../lib/actor', () => ({ currentActor: mock.actor, requireActor: mock.actor }));
vi.mock('next/cache', async (original) => ({ ...(await original<typeof import('next/cache')>()), revalidatePath: vi.fn() }));
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => '/projects/neon-colony/members',
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));

beforeAll(() => vi.stubGlobal('React', React));
afterAll(() => vi.unstubAllGlobals());

const signedIn = (id: string | null) => mock.actor.mockResolvedValue(id ? { id, displayName: id, username: id } : null);
const page = async (viewer: string | null, notice?: string) => {
  signedIn(viewer);
  return renderToStaticMarkup(
    await MembersPage({
      params: Promise.resolve({ projectSlug: 'neon-colony' }),
      searchParams: Promise.resolve(notice ? { notice } : {}),
    }),
  );
};
const submit = (fields: { username: string } | { userId: string }) => {
  signedIn('usr_bob');
  const form = new FormData();
  form.set('slug', 'neon-colony');
  form.set('maintainer', String('username' in fields));
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return setCoMaintainerAction(form);
};

describe('co-maintainers on the members page', () => {
  it('links each name to that person’s Record', async () => {
    mock.app.mockResolvedValue(await createSeededTestApp());
    expect(await page(null)).toMatch(/<a [^>]*href="\/u\/bob"[^>]*>Bob Maintainer<\/a>/);
  });

  it('lets the owner, and only the owner, add and remove them', async () => {
    mock.app.mockResolvedValue(await createSeededTestApp());
    expect(await page(null)).not.toContain('Add maintainer');
    expect(await page('usr_observer')).not.toContain('Add maintainer');
    expect(await page('usr_bob')).toContain('Add maintainer');

    await expect(submit({ username: 'astermember' })).rejects.toThrow('redirect:/projects/neon-colony/members?notice=added');
    expect(await page('usr_bob')).toContain('Remove Aster Member as maintainer');
    expect(await page('usr_observer')).not.toContain('Remove Aster Member as maintainer');

    await expect(submit({ username: 'nobody-here' })).rejects.toThrow('redirect:/projects/neon-colony/members?notice=no-user');
    expect(await page('usr_bob', 'no-user')).toContain('No Tanduna account has that username.');
    await expect(submit({ userId: 'usr_bob' })).rejects.toThrow('redirect:/projects/neon-colony/members?notice=refused');

    await expect(submit({ userId: 'usr_private-member' })).rejects.toThrow('redirect:/projects/neon-colony/members?notice=removed');
    expect(await page('usr_bob')).not.toContain('Remove Aster Member as maintainer');
  });
});
