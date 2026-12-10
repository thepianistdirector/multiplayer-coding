import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createSeededTestApp } from '../../../packages/server/tests/helpers/test-app';
import { setCoMaintainerAction } from '../app/p/[projectSlug]/members/actions';
import MembersPage from '../app/p/[projectSlug]/members/page';

const mock = vi.hoisted(() => ({ app: vi.fn(), actor: vi.fn() }));
vi.mock('../lib/app-instance', () => ({ getApp: mock.app }));
vi.mock('../lib/actor', () => ({ currentActor: mock.actor, requireActor: mock.actor }));
vi.mock('next/cache', async (original) => ({ ...(await original<typeof import('next/cache')>()), revalidatePath: vi.fn() }));
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => '/p/neon-colony/members',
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
const submit = (username: string, maintainer: boolean) => {
  signedIn('usr_bob');
  const form = new FormData();
  form.set('slug', 'neon-colony');
  form.set('username', username);
  form.set('maintainer', String(maintainer));
  return setCoMaintainerAction(form);
};

describe('co-maintainers on the members page', () => {
  it('lets the owner, and only the owner, add and remove them', async () => {
    mock.app.mockResolvedValue(await createSeededTestApp());
    expect(await page(null)).not.toContain('Add maintainer');
    expect(await page('usr_observer')).not.toContain('Add maintainer');
    expect(await page('usr_bob')).toContain('Add maintainer');

    await expect(submit('astermember', true)).rejects.toThrow('redirect:/p/neon-colony/members?notice=added');
    expect(await page('usr_bob')).toContain('Remove Aster Member as maintainer');
    expect(await page('usr_observer')).not.toContain('Remove Aster Member as maintainer');

    await expect(submit('nobody-here', true)).rejects.toThrow('redirect:/p/neon-colony/members?notice=no-user');
    expect(await page('usr_bob', 'no-user')).toContain('No Tanduna account has that username.');
    await expect(submit('bob', false)).rejects.toThrow('redirect:/p/neon-colony/members?notice=refused');

    await expect(submit('astermember', false)).rejects.toThrow('redirect:/p/neon-colony/members?notice=removed');
    expect(await page('usr_bob')).not.toContain('Remove Aster Member as maintainer');
  });
});
