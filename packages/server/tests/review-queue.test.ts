import { describe, expect, it } from 'vitest';
import { MultiplayerApp } from '../src/app.js';
import type { GauntletPullRecord } from '../src/gauntlet.js';

async function fixture() {
  const app = new MultiplayerApp();
  for (const id of ['owner', 'builder']) {
    await app.createSeedUser({ id, email: `${id}@queue.local.test`, username: `queue_${id}`, displayName: id, password: 'password123' });
  }
  const project = await app.createSeedProject('owner', { name: 'Queue', slug: 'queue', tagline: 'Local', descriptionMarkdown: 'Local', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' });
  await app.joinCommunity('builder', project.id);
  const task = await app.createTask('owner', project.id, {
    title: 'Queue quest', goal: 'g', body: 'b', acceptanceCriteria: ['a'], repositoryId: null, baseSha: null, allowedPaths: [], prohibitedPaths: [],
    requiredCommands: [], networkPolicy: 'none', secretScope: [], maxExecutionPermissions: [], expectedArtifactType: null,
  });
  const pull = (number: number, over: Partial<GauntletPullRecord> = {}): GauntletPullRecord => ({
    id: `gpr_${number}`, provider: 'github', providerRepositoryId: '42', pullNumber: number, projectId: project.id, connectionId: 'conn',
    taskId: task.id, linkedTaskIds: [task.id], title: `Pull ${number}`, htmlUrl: `https://github.com/o/r/pull/${number}`, pullState: 'open',
    draft: false, headSha: 'a'.repeat(40), authorLogin: 'octo', authorProviderUserId: '7', status: 'PASSED', checks: [], changedLines: 40,
    budget: 600, evaluatedSha: 'a'.repeat(40), requestedAt: 1, evaluatedAt: number * 10, evaluationError: null, checkRunId: null,
    checkRunSha: null, publishState: 'PUBLISHED', publishError: null, publishedAt: 1, rerunSeq: null, requestSeq: 1, evaluatedSeq: 1,
    rerunAttemptSeq: null, rerunAttemptBase: null, createdAt: 1, updatedAt: 1, ...over,
  } as GauntletPullRecord);
  app.db.gauntletPulls.push(
    pull(4),
    pull(2),
    pull(5, { draft: true }),
    pull(6, { status: 'BOUNCED' }),
    pull(7, { pullState: 'merged' }),
    pull(8, { evaluatedSha: 'b'.repeat(40) }),
    pull(9, { taskId: null }),
  );
  return app;
}

describe('review queue', () => {
  it('lists open pulls that passed on their current head, longest wait first, for maintainers only', async () => {
    const app = await fixture();
    const queue = await app.listReviewQueue('owner', 'queue');
    expect(queue.map((item) => item.pullNumber)).toEqual([2, 4]);
    expect(queue[0]).toMatchObject({ questTitle: 'Queue quest', passedAt: 20, authorLogin: 'octo', changedLines: 40, budget: 600 });
    await expect(app.listReviewQueue('builder', 'queue')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(app.listReviewQueue('owner', 'no-such-project')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
