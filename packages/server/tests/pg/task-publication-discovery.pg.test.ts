import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  insertUser,
  openPgHarness,
  PG_ENABLED,
  projectInput,
  resetHarness,
  type PgHarness,
} from './harness.js';
import { createPublicEntryTaskPublicationWorkerHost } from '../../src/pg/task-publication-worker.js';
import { runTaskPublicationWorker } from '../../src/task-publication-worker.js';
import { withActor } from '../../src/pg/client.js';

vi.mock('node:fs/promises', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs/promises')>();
  return { ...fs, writeFile: vi.fn(fs.writeFile) };
});

const fields = {
  title: 'Public discovery fixture task',
  goal: 'Describe only saved work.',
  body: 'No task execution.',
  acceptanceCriteria: ['Saved draft is read'],
  repositoryId: null,
  baseSha: null,
  allowedPaths: [],
  prohibitedPaths: [],
  requiredCommands: [],
  networkPolicy: 'none' as const,
  secretScope: [],
  maxExecutionPermissions: [],
  expectedArtifactType: null,
};

describe.skipIf(!PG_ENABLED)('ordinary public entry task review discovery', () => {
  let harness: PgHarness;
  let directory: string;
  let cursorFile: string;
  beforeAll(async () => {
    harness = await openPgHarness();
  });
  beforeEach(async () => {
    await resetHarness(harness);
    directory = await mkdtemp(path.join(tmpdir(), 'public-review-discovery-'));
    cursorFile = path.join(directory, 'cursor.json');
    for (const id of ['owner_a', 'owner_b', 'owner_c', 'maintainer'])
      await insertUser(harness.owner, { id, email: `${id}@discovery.test`, username: id });
    harness.app.adapters.taskPublicationReview = {
      mode: 'codex_cli',
      async review(request) {
        return {
          requestId: request.requestId,
          snapshotHash: request.snapshotHash,
          scope: 'TEXTUAL_PREPUBLICATION_REVIEW',
          status: 'FAILED',
          reason: 'provider',
        };
      },
    };
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(directory, { recursive: true, force: true });
  });
  afterAll(async () => {
    await harness?.close();
  });
  async function fixture(slug: string, owner = 'owner_a', creator = owner) {
    const project = await harness.app.createSeedProject(owner, projectInput(slug));
    if (creator !== owner)
      await harness.owner.query(
        "INSERT INTO project_members(project_id,user_id,role,sponsored,created_at) VALUES($1,$2,'MAINTAINER',false,1)",
        [project.id, creator],
      );
    const task = await harness.app.createTask(creator, project.id, fields);
    const poll = await harness.app.createProposal(
      creator,
      project.id,
      'Public discovery fixture',
      'Review only the proposed text.',
    );
    const options = await harness.app.getScopedProposalView(project.slug, poll.id, creator);
    const publication = await harness.app.submitTaskPublication(creator, project.id, {
      proposalId: poll.id,
      optionKey: options.options[0]!.key,
      taskIds: [task.id],
    });
    return { project, task, publication, owner, creator };
  }
  const host = (scanLimit = 25) =>
    createPublicEntryTaskPublicationWorkerHost({
      pool: harness.app.pool,
      app: harness.app,
      cursorFile,
      scanLimit,
    });

  it('discovers with the real app role and reviews as each recorded creator, not the discovery maintainer', async () => {
    const first = await fixture('discovery-first', 'owner_a', 'maintainer');
    const second = await fixture('discovery-second', 'owner_b');
    const identity = await withActor(harness.app.pool, null, (tx) =>
      tx.query('SELECT current_user'),
    );
    expect(identity.rows[0].current_user).toBe('app_user');
    expect(
      (
        await withActor(harness.app.pool, null, (tx) =>
          tx.query("SELECT id FROM task_publications WHERE status='SUBMITTED'"),
        )
      ).rows,
    ).toEqual([]);
    const calls = vi.spyOn(harness.app, 'reviewTaskPublication');
    const result = await runTaskPublicationWorker(host(), { enabled: true, batchSize: 2 });
    expect(result).toHaveLength(2);
    expect(result.every((item) => item.outcome === 'FAILED')).toBe(true);
    expect(calls.mock.calls).toEqual(
      expect.arrayContaining([
        [first.creator, first.publication.id],
        [second.creator, second.publication.id],
      ]),
    );
    expect(
      calls.mock.calls.some(([actor, id]) => actor === 'owner_a' && id === first.publication.id),
    ).toBe(false);
    for (const item of [first, second]) {
      expect(
        (await harness.app.getTaskPublication(item.project.slug, item.publication.id, item.creator))
          .review.status,
      ).toBe('FAILED');
      expect(
        (
          await harness.app.getScopedProposal(
            item.project.slug,
            item.publication.proposalId,
            item.owner,
          )
        ).proposal.status,
      ).toBe('DISCUSSION');
      expect(
        (
          await harness.owner.query('SELECT state FROM task_publication_entries WHERE task_id=$1', [
            item.task.id,
          ])
        ).rows[0].state,
      ).toBe('SUBMITTED');
    }
  });

  it('bounds scans, advances past departed creators, and resumes later entries after restart', async () => {
    const items = (
      await Promise.all([
        fixture('rotation-a', 'owner_a', 'maintainer'),
        fixture('rotation-b', 'owner_b'),
        fixture('rotation-c', 'owner_c'),
      ])
    ).sort((a, b) => (a.publication.id < b.publication.id ? -1 : 1));
    for (const item of items.slice(0, 2))
      await harness.owner.query(
        "UPDATE project_members SET role='OBSERVER' WHERE project_id=$1 AND user_id=$2",
        [item.project.id, item.creator],
      );
    expect(await host(2).listDue(1, Date.now())).toEqual([]);
    expect(JSON.parse(await readFile(cursorFile, 'utf8')).after).toBe(items[1]!.publication.id);
    expect((await host(2).listDue(1, Date.now())).map((item) => item.id)).toEqual([
      items[2]!.publication.id,
    ]);
  });

  it('advances only visited candidates when the batch fills and wraps without losing pending entries', async () => {
    const items = [
      await fixture('wrap-a', 'owner_a'),
      await fixture('wrap-b', 'owner_b'),
      await fixture('wrap-c', 'owner_c'),
    ].sort((a, b) => (a.publication.id < b.publication.id ? -1 : 1));
    for (let index = 0; index < 3; index++) {
      expect((await host().listDue(1, Date.now())).map((row) => row.id)).toEqual([
        items[index]!.publication.id,
      ]);
      expect(JSON.parse(await readFile(cursorFile, 'utf8')).after).toBe(
        items[index]!.publication.id,
      );
    }
    // Simulated interruption before provider invocation leaves every source record pending and discoverable next rotation.
    expect((await host().listDue(1, Date.now())).map((row) => row.id)).toEqual([
      items[0]!.publication.id,
    ]);
    expect(
      (
        await harness.owner.query(
          "SELECT count(*)::int AS n FROM task_publications WHERE review->>'status'='PENDING'",
        )
      ).rows[0].n,
    ).toBe(3);
  });

  it('skips reviewed, rejected, failed and unexpired-running entries without blocking an eligible candidate', async () => {
    const items = [];
    for (let i = 0; i < 5; i++)
      items.push(await fixture(`non-due-${i}`, i % 2 ? 'owner_b' : 'owner_a'));
    const sorted = items.sort((a, b) => (a.publication.id < b.publication.id ? -1 : 1));
    const states = [
      ['REVIEWED', 'PASSED'],
      ['REJECTED', 'PENDING'],
      ['SUBMITTED', 'FAILED'],
      ['SUBMITTED', 'RUNNING'],
    ];
    for (let i = 0; i < 4; i++)
      await harness.owner.query(
        "UPDATE task_publications SET status=$2,review=jsonb_set(review,'{status}',to_jsonb($3::text)),review_attempt=$4::jsonb WHERE id=$1",
        [
          sorted[i]!.publication.id,
          states[i]![0],
          states[i]![1],
          JSON.stringify({
            id: 'fixture-running',
            retryAfter: Date.now() + 60000,
            startedAt: Date.now(),
          }),
        ],
      );
    expect(await host(2).listDue(1, Date.now())).toEqual([]);
    expect(await host(2).listDue(1, Date.now())).toEqual([]);
    expect((await host(2).listDue(1, Date.now())).map((row) => row.id)).toEqual([
      sorted[4]!.publication.id,
    ]);
    expect(await host().listDue(1, Date.now() + 120000)).toMatchObject([{ id: sorted[3]!.publication.id, reviewStatus: 'RUNNING' }]);
  });

  it('excludes private projects and rechecks visibility and creator capability before review', async () => {
    const item = await fixture('visibility-race', 'owner_a', 'maintainer');
    const calls = vi.spyOn(harness.app, 'reviewTaskPublication');
    const queue = host();
    expect(await queue.listDue(1, Date.now())).toHaveLength(1);
    await harness.owner.query(
      "UPDATE project_members SET role='MEMBER' WHERE project_id=$1 AND user_id=$2",
      [item.project.id, item.creator],
    );
    await expect(queue.review(item.publication.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(calls).not.toHaveBeenCalled();
    await harness.owner.query(
      "UPDATE project_members SET role='MAINTAINER' WHERE project_id=$1 AND user_id=$2",
      [item.project.id, item.creator],
    );
    expect(await queue.listDue(1, Date.now())).toHaveLength(1);
    await harness.owner.query("UPDATE projects SET visibility='PRIVATE' WHERE id=$1", [
      item.project.id,
    ]);
    await expect(queue.review(item.publication.id)).rejects.toThrow('public queue');
    expect(calls).not.toHaveBeenCalled();
    expect(await host().listDue(1, Date.now())).toEqual([]);
  });

  it('rejects unselected calls and malformed cursor state without invoking a review', async () => {
    const item = await fixture('cursor-invalid');
    const calls = vi.spyOn(harness.app, 'reviewTaskPublication');
    const queue = host();
    await expect(queue.review(item.publication.id)).rejects.toThrow('not selected');
    await writeFile(cursorFile, '{"version":2,"after":"future"}');
    await expect(queue.listDue(1, Date.now())).rejects.toThrow('cursor');
    expect(calls).not.toHaveBeenCalled();
  });

  it('does not report an empty queue or invoke review when checkpoint persistence fails', async () => {
    await fixture('cursor-write-failure');
    const calls = vi.spyOn(harness.app, 'reviewTaskPublication');
    vi.mocked(writeFile).mockRejectedValueOnce(
      new Error('Ordinary cursor persistence fixture failure'),
    );
    await expect(runTaskPublicationWorker(host(), { enabled: true, batchSize: 1 })).rejects.toThrow(
      'Ordinary cursor persistence fixture failure',
    );
    await expect(readFile(cursorFile, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
    expect(calls).not.toHaveBeenCalled();
  });

  it('moves on after an unexpected review error instead of selecting that first entry forever', async () => {
    const items = [await fixture('error-a', 'owner_a'), await fixture('error-b', 'owner_b')].sort(
      (a, b) => (a.publication.id < b.publication.id ? -1 : 1),
    );
    const calls = vi
      .spyOn(harness.app, 'reviewTaskPublication')
      .mockRejectedValueOnce(new Error('Ordinary temporary fixture error'));
    expect(await runTaskPublicationWorker(host(), { enabled: true, batchSize: 1 })).toEqual([
      { publicationId: items[0]!.publication.id, outcome: 'ERROR' },
    ]);
    expect(await runTaskPublicationWorker(host(), { enabled: true, batchSize: 1 })).toEqual([
      { publicationId: items[1]!.publication.id, outcome: 'FAILED' },
    ]);
    expect(calls).toHaveBeenCalledTimes(2);
  });
});
