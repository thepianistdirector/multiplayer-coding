import { expect, it } from 'vitest';
import { MultiplayerApp } from '../src/app.js';
import { createTestApp, ownerTestPool } from './helpers/test-app.js';

it('keeps a public draft conversation unavailable to its nonmember invitee', async () => {
  const app = await createTestApp();
  for (const id of ['owner', 'invitee']) await app.createSeedUser({ id, email: id+'@review.test', username: id+'_review', displayName: id, password: 'test-only-password' });
  const project = await app.createSeedProject('owner', { slug: 'review-draft', name: 'Draft', tagline: 'Fixture', descriptionMarkdown: '', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' });
  const channel = (await app.loadProjectWorkspace(project.slug, 'owner')).channels[0]!;
  await app.postMessage('owner', channel.id, 'Draft conversation body', 'review-message');
  await app.inviteToProject('owner', project.id, 'invitee@review.test');
  if (app instanceof MultiplayerApp) app.db.projects.find(row => row.id === project.id)!.status = 'DRAFT';
  else await ownerTestPool()!.query("UPDATE projects SET status='DRAFT' WHERE id=$1", [project.id]);
  expect((await app.getProjectBySlug(project.slug, 'invitee')).id).toBe(project.id);
  await expect(app.readChannelConversation(project.slug, channel.id, 'invitee')).rejects.toMatchObject({ code: 'NOT_FOUND' });
});
