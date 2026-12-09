import { beforeEach, describe, expect, it } from 'vitest';
import type { TaskRevisionFields } from '@multiplayer/domain';
import { createTestApp, type TestApp } from './helpers/test-app.js';

// TD-210: an agent reads its limits (fence, size budget, proof commands) before the quest details.
const fields = (allowedPaths: string[]): TaskRevisionFields => ({
  title: 'Fence first', goal: 'Read the limits first.', body: 'Saved instructions.',
  acceptanceCriteria: ['Limits come first'], repositoryId: null, baseSha: null,
  allowedPaths, prohibitedPaths: ['.env'], requiredCommands: ['pnpm test'], networkPolicy: 'none',
  secretScope: [], maxExecutionPermissions: [], expectedArtifactType: 'pull_request',
});

const headings = (markdown: string) => markdown.split('\n').filter((line) => /^##? /.test(line));

describe('quest work brief puts the fence first', () => {
  let app: TestApp;
  let projectId: string;
  beforeEach(async () => {
    app = await createTestApp();
    await app.createSeedUser({ id: 'owner', email: 'owner@local.test', username: 'owner', displayName: 'Owner', password: 'password123' });
    projectId = (await app.createSeedProject('owner', { name: 'Fence first', slug: 'fence-first', tagline: 'Fixture', descriptionMarkdown: 'Fixture', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' })).id;
  });

  it('opens with the fence, the size budget and the proof commands, in that order, from the current revision', async () => {
    const task = await app.createTask('owner', projectId, fields(['src/first/**']));
    await app.updateTask('owner', task.id, fields(['src/current/**']), task.revision);
    const { markdown } = await app.getTaskWorkBrief('fence-first', task.id, 'owner');

    expect(headings(markdown).slice(0, 6)).toEqual([
      '# Quest work brief',
      '## Allowed work paths',
      '## Excluded work paths',
      '## Size budget',
      '## Proof commands',
      '## Project',
    ]);
    const notice = markdown.indexOf('> This brief contains saved work instructions.');
    expect(notice).toBeGreaterThan(0);
    expect(notice).toBeLessThan(markdown.indexOf('## Allowed work paths'));
    expect(markdown).toContain('```text\nsrc/current/**\n```');
    expect(markdown).not.toContain('src/first/**');
    for (const heading of ['## Allowed work paths', '## Excluded work paths', '## Size budget', '## Proof commands']) {
      expect(markdown.split(heading).length).toBe(2);
    }
  });
});
