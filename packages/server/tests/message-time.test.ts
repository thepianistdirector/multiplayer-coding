import { expect, it } from 'vitest';
import { MultiplayerApp } from '../src/app.js';

it('returns the saved message time to a channel reader', async () => {
  const app = new MultiplayerApp();
  const user = await app.createSeedUser({
    id: 'usr_message_time',
    email: 'message-time@local.test',
    username: 'messagetime',
    displayName: 'Message Time',
    password: 'local-fixture-password',
    bio: '',
    isPlatformAdmin: false,
    isJamHost: false,
  });
  const project = await app.createSeedProject(user.id, {
    name: 'Message time',
    slug: 'message-time',
    tagline: 'A local message display fixture.',
    descriptionMarkdown: '',
    kind: 'OPEN_SOURCE',
    visibility: 'PUBLIC',
    category: 'tools',
    licenseSpdx: 'MIT',
  });
  const channel = app.db.channels.find(
    (item) => item.projectId === project.id && item.name === 'general',
  )!;
  const message = await app.postMessage(
    user.id,
    channel.id,
    'The saved time belongs beside the author.',
    'message-time',
  );
  const savedTime = Date.UTC(2026, 8, 4, 12, 34, 56);
  app.db.messages.find((item) => item.id === message.id)!.createdAt = savedTime;

  const view = await app.getScopedChannel(project.slug, channel.id, user.id);

  expect(view.messages.find((item) => item.id === message.id)?.createdAt).toBe(savedTime);
});
