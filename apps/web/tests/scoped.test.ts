import { DomainError } from '@multiplayer/domain';
import { seedApp } from '@multiplayer/server';
import { expect, test } from 'vitest';
import { isCollapsibleAuthError } from '../lib/not-found';
import {
  getScopedChannel,
  getScopedRelease,
  listOrganizationMembers,
  listProjectTasks,
  loadProjectWorkspace,
} from '../lib/scoped';

async function thrown(fn: () => Promise<unknown>): Promise<unknown> {
  try {
    await fn();
    return null;
  } catch (error) {
    return error;
  }
}

test('anonymous can read a public project and is denied a private one', async () => {
  const app = await seedApp();
  const publicView = await listProjectTasks(app, 'neon-colony', null);
  expect(publicView.project.name).toBe('Neon Colony');
  expect(publicView.tasks.length).toBeGreaterThan(0);

  const privateErr = await thrown(() => listProjectTasks(app, 'project-aster', null));
  const missingErr = await thrown(() => listProjectTasks(app, 'does-not-exist', null));
  expect(privateErr).toBeInstanceOf(DomainError);
  expect(missingErr).toBeInstanceOf(DomainError);
  expect(isCollapsibleAuthError(privateErr)).toBe(true);
  expect(isCollapsibleAuthError(missingErr)).toBe(true);
});

test('anonymous cannot see Aster org or a private channel', async () => {
  const app = await seedApp();
  const orgErr = await thrown(() => listOrganizationMembers(app, 'aster-labs', null));
  const missingOrg = await thrown(() => listOrganizationMembers(app, 'aster-dynamics', null));
  expect(isCollapsibleAuthError(orgErr)).toBe(true);
  expect(isCollapsibleAuthError(missingOrg)).toBe(true);

  const founderWs = await loadProjectWorkspace(app, 'project-aster', 'usr_founder');
  const channelId = founderWs.channels[0]?.id ?? 'chn_missing';
  const privateChannel = await thrown(() => getScopedChannel(app, 'project-aster', channelId, null));
  const missingChannel = await thrown(() => getScopedChannel(app, 'no-such-project', 'chn_x', null));
  expect(isCollapsibleAuthError(privateChannel)).toBe(true);
  expect(isCollapsibleAuthError(missingChannel)).toBe(true);
});

test('member can load org and channel after requireView', async () => {
  const app = await seedApp();
  const org = await listOrganizationMembers(app, 'aster-labs', 'usr_founder');
  expect(org.org.slug).toBe('aster-labs');
  expect(org.members.length).toBeGreaterThan(0);

  const neon = await loadProjectWorkspace(app, 'neon-colony', null);
  const channel = neon.channels.find((item) => item.name === 'current-build');
  expect(channel).toBeTruthy();
  const view = await getScopedChannel(app, 'neon-colony', channel!.id, null);
  expect(view.messages.length).toBeGreaterThan(0);
});

test('release helper is scoped to a viewable project', async () => {
  const app = await seedApp();
  const { releases } = await (await import('../lib/scoped')).listProjectReleases(app, 'neon-colony', null);
  const release = releases[0];
  expect(release).toBeTruthy();
  const view = await getScopedRelease(app, 'neon-colony', release!.id, null);
  expect(view.release.title).toContain('Night Market');
  const hidden = await thrown(() => getScopedRelease(app, 'project-aster', release!.id, null));
  expect(isCollapsibleAuthError(hidden)).toBe(true);
});
