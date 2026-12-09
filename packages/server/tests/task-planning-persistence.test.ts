import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TaskRevisionFields } from '@multiplayer/domain';
import { defaultAdapters, MultiplayerApp } from '../src/app.js';
import { createTestApp, ownerTestPool, type TestApp } from './helpers/test-app.js';
import type { ProjectRepositoryConnection, Task } from '../src/models.js';
import type {
  TaskPlanningRequirements,
  TaskPlanningSourceEvidence,
} from '../src/task-planning-requirements.js';
import { registerTaskPublicationPersistence } from '../src/task-publication-file-persistence.js';
import { loadDatabase, persistDatabase } from '../src/persist.js';
import {
  buildPublicationSnapshot,
  requireCurrentPublicationSnapshot,
} from '../src/task-publications.js';
import {
  createTaskPublicationReviewRequest,
  hashTaskPublicationSnapshot,
  planningPublicationFindings,
} from '../src/task-publication-review.js';
import type { CorrectionReview } from '../src/task-publication-corrections.js';

const pin = 'a'.repeat(40);
const fields: TaskRevisionFields = {
  title: 'Review the first session',
  goal: 'Make the first session understandable',
  body: 'Run the paper protocol and record each decision.',
  acceptanceCriteria: ['Each role has a useful action after five minutes.'],
  repositoryId: 'repo_fixture',
  baseSha: pin,
  allowedPaths: ['docs/**'],
  prohibitedPaths: [],
  requiredCommands: [],
  networkPolicy: 'none',
  secretScope: [],
  maxExecutionPermissions: [],
  expectedArtifactType: 'reviewed_document',
};
function requirements(): TaskPlanningRequirements {
  const primary = { provider: 'fixture-a', model: 'model-a', effort: 'high' as const },
    fallback = { provider: 'fixture-b', model: 'model-b', effort: 'medium' as const };
  return {
    schemaVersion: 1,
    repository: { connectionId: 'repo_fixture', baseBranch: 'main', baseSha: pin },
    models: { recommended: primary, fallback, allowed: [primary, fallback] },
    deliverable: {
      kind: 'reviewed_document',
      description: '  Paper session findings\r\nNo implementation claimed.  ',
    },
    verification: {
      automated: { commands: [], notApplicableReason: 'Paper protocol has no automated harness.' },
      manual: {
        steps: ['Walk five minutes with one role missing. Record the next useful action.'],
        evidence: ['Attach role notes and the first-session timeline.'],
        notApplicableReason: null,
      },
    },
    acceptanceWorkflow: [
      'Contributor maps criteria to observed results.',
      'Maintainer repeats the protocol and records acceptance or changes.',
    ],
    requiredSkills: [
      {
        name: 'Session review',
        repositoryUrl: 'https://example.test/skills',
        commitSha: pin,
        path: 'session/SKILL.md',
        downloadUrl: `https://example.test/skills/${pin}/session/SKILL.md`,
      },
    ],
  };
}
function evidence(projectId: string, input: TaskPlanningRequirements): TaskPlanningSourceEvidence {
  return {
    repository: {
      projectId,
      connectionId: 'repo_fixture',
      repositoryUrl: 'https://example.test/project',
      visibility: 'PUBLIC',
      baseBranch: 'main',
      baseSha: pin,
      observedAt: 1,
    },
    skills: input.requiredSkills.map(({ name: _name, ...skill }) => ({ ...skill, observedAt: 2 })),
  };
}
const slug = 'requirements-fixture';
describe('persisted task planning requirements', () => {
  let app: TestApp, task: Task, projectId: string;
  beforeEach(async () => {
    const adapters = defaultAdapters();
    adapters.taskPlanningEvidence = { observe: async (id, input) => evidence(id, input) };
    adapters.taskPublicationReview = {
      mode: 'responses',
      review: async (request) => ({
        requestId: request.requestId,
        snapshotHash: request.snapshotHash,
        scope: 'TEXTUAL_PREPUBLICATION_REVIEW',
        status: 'PASSED',
        startedAt: 1,
        summary: 'Local fixture, no provider called.',
        limitations: ['Fixture only'],
        findings: [],
        evidence: {
          kind: 'fixture',
          responseId: 'fixture',
          requestedModel: 'fixture',
          model: 'fixture',
          providerCreatedAtSeconds: 1,
          receivedAt: 2,
          usage: null,
        },
      }),
    };
    app = await createTestApp({ adapters });
    for (const id of ['owner', 'member'])
      await app.createSeedUser({
        id,
        email: `${id}@requirements.test`,
        username: `requirements_${id}`,
        displayName: id,
        password: 'password123',
      });
    const project = await app.createSeedProject('owner', {
      name: 'LOCAL requirements fixture',
      slug,
      tagline: 'Local fixture',
      descriptionMarkdown: '',
      visibility: 'PUBLIC',
      kind: 'OPEN_SOURCE',
      licenseSpdx: null,
    });
    projectId = project.id;
    await app.joinCommunity('member', projectId);
    const connection: ProjectRepositoryConnection = {
      id: 'repo_fixture',
      projectId,
      provider: 'github',
      installationId: 1,
      providerRepositoryId: '123',
      repositoryNodeId: 'repo_node',
      ownerProviderId: 'owner',
      ownerNodeId: 'owner_node',
      ownerLogin: 'fixture',
      name: 'project',
      fullName: 'fixture/project',
      htmlUrl: 'https://example.test/project',
      defaultBranch: 'main',
      visibility: 'PUBLIC',
      licenseKey: 'mit',
      licenseName: 'MIT',
      licenseSpdx: 'MIT',
      licenseHtmlUrl: null,
      licensePath: 'LICENSE',
      connectedByUserId: 'owner',
      createdAt: 1,
      refreshedAt: 1,
    };
    if (app instanceof MultiplayerApp) app.db.repositories.push(connection);
    else
      await ownerTestPool()!.query(
        'INSERT INTO repositories SELECT * FROM jsonb_populate_record(NULL::repositories,$1::jsonb)',
        [
          JSON.stringify(
            Object.fromEntries(
              Object.entries(connection).map(([key, value]) => [
                key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`),
                value,
              ]),
            ),
          ),
        ],
      );
    task = await app.createTask('owner', projectId, structuredClone(fields));
    await app.setTaskModelRequirement('owner', task.id, {
      allowed: [
        { provider: 'fixture-a', model: 'model-a', minEffort: 'high' },
        { provider: 'fixture-b', model: 'model-b', minEffort: 'medium' },
      ],
      note: 'Metadata, not executed model evidence.',
    });
  });
  const save = (
    input: TaskPlanningRequirements | null = requirements(),
    revision = task.revision,
  ) => app.setTaskPlanningRequirements('owner', task.id, input, revision);
  async function submit() {
    const poll = await app.createProposal(
      'owner',
      projectId,
      'First session plan',
      'Planning only',
    );
    return app.submitTaskPublication('owner', projectId, {
      proposalId: poll.id,
      optionKey: 'yes',
      taskIds: [task.id],
      waves: [{ id: 'wave-one', name: 'First session', taskIds: [task.id] }],
    });
  }
  it('supplies a cloned saved connection to the host only after authorizing the task and matching project', async () => {
    const observe = vi.fn(
      async (
        id: string,
        input: TaskPlanningRequirements,
        connection: ProjectRepositoryConnection | null,
      ) => {
        expect(connection).toMatchObject({ id: 'repo_fixture', projectId, installationId: 1 });
        connection!.name = 'changed by host fixture';
        return evidence(id, input);
      },
    );
    app.adapters.taskPlanningEvidence = { observe };
    await expect(
      app.setTaskPlanningRequirements('member', task.id, requirements(), task.revision),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const unrelated = requirements();
    unrelated.repository!.connectionId = 'not-connected';
    await expect(save(unrelated)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(observe).not.toHaveBeenCalled();
    await save();
    expect(observe).toHaveBeenCalledTimes(1);
    expect((await app.getProjectRepositoryConnection(slug, 'owner'))!.name).toBe('project');
  });
  it('rejects a changed saved connection after host IO without persisting observation or revision', async () => {
    let reached!: () => void, release!: () => void;
    const entered = new Promise<void>((resolve) => {
      reached = resolve;
    });
    app.adapters.taskPlanningEvidence = {
      observe: async (id, input) => {
        reached();
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        return evidence(id, input);
      },
    };
    const before = (await app.getTaskPlanningRequirements('owner', task.id)).task;
    const pending = save();
    await entered;
    if (app instanceof MultiplayerApp)
      app.db.repositories.find((row) => row.id === 'repo_fixture')!.installationId = 2;
    else
      await ownerTestPool()!.query(
        "UPDATE repositories SET installation_id=2 WHERE id='repo_fixture'",
      );
    release();
    await expect(pending).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'The connected repository changed while sources were read. Read the project again and retry.',
    });
    const current = (await app.getTaskPlanningRequirements('owner', task.id)).task;
    expect(current.revision).toBe(task.revision);
    expect(current.planningRequirements).toBeNull();
    expect(current.planningSourceEvidence).toEqual(before.planningSourceEvidence);
  });
  it('reads older absent requirements as incomplete without mutating original task fields or revision', async () => {
    const before = structuredClone(task);
    const result = await app.getTaskPlanningRequirements('owner', task.id);
    expect(result.task.planningRequirements).toBeNull();
    expect(result.completeness.status).toBe('INCOMPLETE');
    expect(result.task.fields).toEqual(before.fields);
    expect(result.task.revisionId).toBe(before.revisionId);
  });
  it('saves exact text, ordered acceptance workflow and host evidence, increments revision and clears without changing canonical runner fields', async () => {
    const before = structuredClone(task),
      input = requirements(),
      saved = await save(input);
    expect(saved.revision).toBe(before.revision + 1);
    expect(saved.revisionId).not.toBe(before.revisionId);
    expect(saved.revisionHash).toBe(before.revisionHash);
    expect(saved.fields).toEqual(before.fields);
    expect((await app.getTaskPlanningRequirements('owner', task.id)).completeness).toEqual({
      status: 'COMPLETE',
      issues: [],
    });
    input.acceptanceWorkflow.reverse();
    saved.planningRequirements!.deliverable!.description = 'mutated client result';
    const read = await app.getTaskPlanningRequirements('owner', task.id);
    expect(read.task.planningRequirements).toEqual(requirements());
    expect(read.task.planningSourceEvidence).toEqual(evidence(projectId, requirements()));
    const cleared = await save(null, read.task.revision);
    expect(cleared.planningRequirements).toBeNull();
    expect(cleared.planningSourceEvidence).toBeNull();
    expect(cleared.revision).toBe(before.revision + 2);
  });
  it('accepts structurally incomplete drafts with actionable missing fields and no invented observations', async () => {
    delete app.adapters.taskPlanningEvidence;
    await save({
      ...requirements(),
      repository: null,
      models: null,
      verification: null,
      acceptanceWorkflow: [],
      requiredSkills: [],
    });
    const read = await app.getTaskPlanningRequirements('owner', task.id);
    expect(read.completeness.issues.map((i) => i.path)).toEqual(
      expect.arrayContaining(['repository', 'acceptanceWorkflow', 'models.allowed', 'models.recommended']),
    );
    expect(read.task.planningSourceEvidence).toBeNull();
  });
  it('saves explicit none choices as complete, freezes them, and still requires actual review before voting', async () => {
    const input = requirements();
    input.models!.fallback = null;
    input.models!.allowed = [input.models!.recommended!];
    input.requiredSkills = [];
    await app.setTaskModelRequirement('owner', task.id, {
      allowed: [{ provider: 'fixture-a', model: 'model-a', minEffort: 'high' }],
      note: 'No fallback or mandatory skills.',
    });
    const saved = await save(input);
    expect(saved.planningRequirements).toEqual(input);
    expect(saved.planningSourceEvidence).toEqual(evidence(projectId, input));
    expect((await app.getTaskPlanningRequirements('owner', task.id)).completeness).toEqual({
      status: 'COMPLETE', issues: [],
    });
    const publication = await submit();
    const frozen = structuredClone(publication.request);
    expect(publication.request.snapshot.tasks[0]).toMatchObject({
      planningRequirements: input, planningSourceEvidence: evidence(projectId, input),
    });
    expect(planningPublicationFindings(publication.request)).toEqual([]);
    await expect(app.openVote('owner', publication.proposalId)).rejects.toMatchObject({
      code: 'INVALID_STATE',
    });
    const reviewed = await app.reviewTaskPublication('owner', publication.id);
    expect(reviewed.review).toMatchObject({ status: 'PASSED', evidence: { kind: 'fixture' } });
    expect(reviewed.status).toBe('SUBMITTED');
    await expect(app.openVote('owner', publication.proposalId)).rejects.toMatchObject({
      code: 'INVALID_STATE',
    });
    await expect(save(null, saved.revision)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    // JSONB reorders object keys; every field, ordered array and snapshot hash must survive.
    expect(reviewed.request).toEqual(frozen);
  });
  it.each(['models', 'repository', 'listed skill'] as const)(
    'forces changes on a passing fixture review when explicit none coexists with missing %s',
    async (missing) => {
      const input = requirements();
      input.models!.fallback = null;
      input.requiredSkills = missing === 'listed skill' ? input.requiredSkills : [];
      if (missing === 'models') input.models = null;
      app.adapters.taskPlanningEvidence = {
        observe: async (id, supplied) => ({
          repository: missing === 'repository' ? null : evidence(id, supplied).repository,
          skills: [],
        }),
      };
      await save(input);
      const publication = await submit();
      const reviewed = await app.reviewTaskPublication('owner', publication.id);
      const issue = missing === 'models' ? 'models.allowed (MISSING)' : missing === 'repository'
        ? 'repository (NOT_OBSERVED)' : 'requiredSkills[0] (NOT_OBSERVED)';
      expect(reviewed.review).toMatchObject({
        status: 'CHANGES_REQUESTED',
        findings: expect.arrayContaining([expect.objectContaining({
          severity: 'blocking', detail: expect.stringContaining(issue),
        })]),
      });
      expect(reviewed.status).toBe('SUBMITTED');
      await expect(app.openVote('owner', publication.proposalId)).rejects.toMatchObject({
        code: 'INVALID_STATE',
      });
    },
  );
  it('refuses a save when the permitted models changed while sources were read', async () => {
    const revision = task.revision;
    const shown = (await app.getTaskPlanningRequirements('owner', task.id)).task.modelRequirement;
    const changed = { allowed: [{ provider: 'fixture-a', model: 'model-a', minEffort: 'high' as const }], note: null };
    app.adapters.taskPlanningEvidence = {
      observe: async (id, input) => {
        await app.setTaskModelRequirement('owner', task.id, changed, shown);
        return evidence(id, input);
      },
    };
    await expect(
      app.setTaskPlanningRequirements('owner', task.id, requirements(), revision, shown),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    const current = (await app.getTaskPlanningRequirements('owner', task.id)).task;
    expect(current.revision).toBe(revision);
    expect(current.planningRequirements).toBeNull();
    expect(current.modelRequirement).toEqual(changed);
    app.adapters.taskPlanningEvidence = { observe: async (id, input) => evidence(id, input) };
    const saved = await app.setTaskPlanningRequirements('owner', task.id, requirements(), revision, changed);
    expect(saved.revision).toBe(revision + 1);
  });
  it('rejects stale saves and concurrent edits without overwriting the winning ordered workflow', async () => {
    const revision = task.revision;
    const other = requirements();
    other.acceptanceWorkflow = ['A distinct accepted editing attempt.'];
    const results = await Promise.allSettled([
      save(requirements(), revision),
      save(other, revision),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({
      reason: { code: 'CONFLICT' },
    });
    const read = await app.getTaskPlanningRequirements('owner', task.id);
    expect(read.task.revision).toBe(revision + 1);
    await expect(save(null, revision)).rejects.toMatchObject({ code: 'CONFLICT' });
  });
  it('requires task.create for reads and writes and rejects an unrelated repository connection', async () => {
    await expect(app.getTaskPlanningRequirements('member', task.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(
      app.setTaskPlanningRequirements('member', task.id, null, task.revision),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const input = requirements();
    input.repository!.connectionId = 'unconnected';
    await expect(save(input)).rejects.toMatchObject({ code: 'INVALID_INPUT', message: expect.stringContaining('repository.connectionId from tanduna.projects.get') });
  });
  it('preserves an unchanged save as a no-op and requires an explicit expected revision', async () => {
    const saved = await save();
    expect((await save(requirements(), saved.revision)).revision).toBe(saved.revision);
    await expect(save(null, 0)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });
  it('refuses edits after build-slot history, preserving that history and original task', async () => {
    const slot = {
      id: 'historical_slot',
      projectId,
      title: 'Finished historical slot',
      status: 'COMPLETED' as const,
      taskId: task.id,
      createdAt: 1,
    };
    if (app instanceof MultiplayerApp) app.db.buildSlots.push(slot);
    else
      await ownerTestPool()!.query(
        'INSERT INTO build_slots(id,project_id,title,status,task_id,created_at) VALUES($1,$2,$3,$4,$5,1)',
        [slot.id, projectId, slot.title, slot.status, task.id],
      );
    await expect(save()).rejects.toMatchObject({ code: 'INVALID_STATE' });
    expect(
      (await app.getTaskPlanningRequirements('owner', task.id)).task.planningRequirements,
    ).toBeNull();
  });
  it('freezes requirements and observations in V3, rejects frozen edits and copies both into correction drafts', async () => {
    await save();
    const publication = await submit();
    expect(publication.request.snapshot.schemaVersion).toBe(3);
    const selected = publication.request.snapshot.tasks[0]!;
    expect(selected).toMatchObject({
      planningRequirements: requirements(),
      planningSourceEvidence: evidence(projectId, requirements()),
    });
    await expect(
      save(null, (await app.getTaskPlanningRequirements('owner', task.id)).task.revision),
    ).rejects.toMatchObject({ code: 'INVALID_STATE' });
    app.adapters.taskPublicationReview = {
      mode: 'responses',
      review: async (request) => ({
        requestId: request.requestId,
        snapshotHash: request.snapshotHash,
        scope: 'TEXTUAL_PREPUBLICATION_REVIEW',
        status: 'CHANGES_REQUESTED',
        startedAt: 1,
        summary: 'Clarify the expected result.',
        limitations: ['Fixture only'],
        findings: [
          {
            taskId: task.id,
            category: 'acceptance',
            severity: 'blocking',
            detail: 'Record the missing-role recovery outcome.',
          },
        ],
        evidence: {
          kind: 'fixture',
          responseId: 'fixture',
          requestedModel: 'fixture',
          model: 'fixture',
          providerCreatedAtSeconds: 1,
          receivedAt: 2,
          usage: null,
        },
      }),
    };
    const reviewed = await app.reviewTaskPublication('owner', publication.id);
    const result = await app.createTaskPublicationCorrectionDraft('owner', slug, {
      sourcePublicationId: reviewed.id,
      expected: {
        requestId: reviewed.request.requestId,
        snapshotHash: reviewed.request.snapshotHash,
        reviewAttemptId: reviewed.reviewAttempt?.id ?? null,
        review: reviewed.review as CorrectionReview,
      },
      requestKey: 'copy-requirements',
      title: 'Corrected first session',
    });
    const copied = await app.getTaskPlanningRequirements(
      'owner',
      result.draft.plan.correctionSource!.taskIds[0]!.draftId,
    );
    expect(copied.task.planningRequirements).toEqual(requirements());
    expect(copied.task.planningSourceEvidence).toEqual(evidence(projectId, requirements()));
    expect(copied.task.revision).toBe(1);
    expect(await app.getTaskPublication(slug, reviewed.id, 'owner')).toEqual(reviewed);
  });
  it('overrides a fixture pass with concrete missing source observations and keeps vote gates closed', async () => {
    delete app.adapters.taskPlanningEvidence;
    await save();
    const publication = await submit();
    const reviewed = await app.reviewTaskPublication('owner', publication.id);
    expect(reviewed.status).toBe('SUBMITTED');
    expect(reviewed.review).toMatchObject({
      status: 'CHANGES_REQUESTED',
      findings: expect.arrayContaining([
        expect.objectContaining({
          taskId: task.id,
          severity: 'blocking',
          detail: expect.stringContaining('NOT_OBSERVED'),
        }),
      ]),
    });
    expect(planningPublicationFindings(reviewed.request)).toHaveLength(1);
    await expect(app.openVote('owner', publication.proposalId)).rejects.toMatchObject({
      code: 'INVALID_STATE',
    });
  });
  it.skipIf(process.env.TEST_PG === '1')(
    'durable file failure exposes no saved metadata, and reload retains exact successful result',
    async () => {
      const memory = app as MultiplayerApp,
        dir = await mkdtemp(path.join(tmpdir(), 'requirements-persist-')),
        file = path.join(dir, 'fixture.json');
      try {
        registerTaskPublicationPersistence(memory, async () => {
          throw new Error('save failed');
        });
        await expect(save()).rejects.toThrow('save failed');
        expect(task.planningRequirements).toBeUndefined();
        registerTaskPublicationPersistence(memory, async (db, commit) => {
          await persistDatabase(db, file);
          commit();
        });
        const saved = await save();
        const reload = await loadDatabase(file);
        expect(reload.tasks.find((row) => row.id === saved.id)).toEqual({
          ...saved,
          supersession: null,
        });
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  );
  it.skipIf(process.env.TEST_PG === '1')(
    'reconstructs existing V1 and V2 hashes byte-for-byte without adding V3 fields',
    async () => {
      const memory = app as MultiplayerApp,
        poll = await app.createProposal('owner', projectId, 'Legacy plan', 'Legacy body');
      for (const version of [1, 2] as const) {
        const input = {
          proposalId: poll.id,
          optionKey: 'yes',
          taskIds: [task.id],
          ...(version === 2
            ? { waves: [{ id: 'wave-legacy', name: 'Legacy wave', taskIds: [task.id] }] }
            : {}),
        };
        const snapshot = buildPublicationSnapshot(
            projectId,
            poll,
            memory.db.proposalOptions,
            [task],
            input,
            version,
          ),
          request = await createTaskPublicationReviewRequest('legacy-request', snapshot),
          before = JSON.stringify(request);
        const record = {
          id: 'legacy',
          projectId,
          proposalId: poll.id,
          optionKey: 'yes',
          status: 'SUBMITTED' as const,
          request,
          review: {
            requestId: request.requestId,
            snapshotHash: request.snapshotHash,
            scope: 'TEXTUAL_PREPUBLICATION_REVIEW' as const,
            status: 'PENDING' as const,
            reason: 'disabled' as const,
          },
          reviewAttempt: null,
          createdBy: 'owner',
          createdAt: 1,
          publishedAt: null,
        };
        requireCurrentPublicationSnapshot(record, poll, memory.db.proposalOptions, [task]);
        expect(await hashTaskPublicationSnapshot(snapshot)).toBe(request.snapshotHash);
        expect(JSON.stringify(request)).toBe(before);
        expect(request.snapshot.tasks[0]).not.toHaveProperty('planningRequirements');
        expect(planningPublicationFindings(request)).toEqual([]);
      }
    },
  );
  it.skipIf(process.env.TEST_PG !== '1')(
    'rejects a direct actor-bound metadata change without a revision and preserves the frozen row',
    async () => {
      const pool = ownerTestPool()!,
        client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('SET LOCAL ROLE app_user');
        await client.query("SELECT set_config('app.user_id','owner',true)");
        await expect(
          client.query('UPDATE tasks SET planning_requirements=$2::jsonb WHERE id=$1', [
            task.id,
            JSON.stringify(requirements()),
          ]),
        ).rejects.toMatchObject({ code: '22023' });
      } finally {
        await client.query('ROLLBACK');
        client.release();
      }
      expect(
        (await app.getTaskPlanningRequirements('owner', task.id)).task.planningRequirements,
      ).toBeNull();
    },
  );
  for (const operation of ['INSERT', 'UPDATE'] as const) {
    it.skipIf(process.env.TEST_PG !== '1').each([
      { label: 'missing version', version: undefined, allowed: false },
      { label: 'JSON null version', version: null, allowed: false },
      { label: 'string version 1', version: '1', allowed: false },
      { label: 'numeric version 2', version: 2, allowed: false },
      { label: 'SQL NULL metadata', version: undefined, allowed: true },
      { label: 'numeric version 1', version: 1, allowed: true },
    ])(`${operation} enforces the planning schema constraint for $label`, async (sample) => {
      // Give UPDATE a non-null starting value so SQL NULL proves that clearing is supported.
      if (operation === 'UPDATE') await save();
      const input =
        sample.label === 'SQL NULL metadata'
          ? null
          : JSON.stringify({ ...requirements(), schemaVersion: sample.version });
      const client = await ownerTestPool()!.connect();
      try {
        await client.query('BEGIN');
        await client.query('SET LOCAL ROLE app_user');
        await client.query("SELECT set_config('app.user_id','owner',true)");
        const result =
          operation === 'INSERT'
            ? client.query(
                `INSERT INTO tasks (id, project_id, title, status, revision, revision_id,
                revision_hash, fields, created_at, planning_requirements)
               SELECT id || '_constraint', project_id, title, status, 1,
                revision_id || '_constraint', revision_hash, fields, created_at, $2::jsonb
               FROM tasks WHERE id = $1 RETURNING planning_requirements`,
                [task.id, input],
              )
            : client.query(
                `UPDATE tasks SET planning_requirements = $2::jsonb, revision = revision + 1,
                revision_id = revision_id || '_constraint'
               WHERE id = $1 RETURNING planning_requirements`,
                [task.id, input],
              );
        if (sample.allowed) {
          expect((await result).rows).toEqual([
            { planning_requirements: input === null ? null : JSON.parse(input) },
          ]);
        } else {
          await expect(result).rejects.toMatchObject({
            code: '23514',
            constraint: 'task_planning_requirements_shape',
          });
        }
      } finally {
        await client.query('ROLLBACK');
        client.release();
      }
    });
  }
  it.skipIf(process.env.TEST_PG !== '1')(
    'applies 0041 over populated 0040 rows without changing old task fields or review request bytes',
    async () => {
      const pool = ownerTestPool()!,
        publication = await submit();
      const source = publication.request
        .snapshot as import('../src/task-publication-review.js').TaskPublicationSnapshotV3;
      const legacySnapshot = {
        ...source,
        schemaVersion: 2 as const,
        tasks: source.tasks.map(
          ({ planningRequirements: _requirements, planningSourceEvidence: _evidence, ...legacy }) =>
            legacy,
        ),
      };
      const legacyRequest = await createTaskPublicationReviewRequest(
        'retained-v2-review',
        legacySnapshot,
      );
      const legacyReview = {
        requestId: legacyRequest.requestId,
        snapshotHash: legacyRequest.snapshotHash,
        scope: 'TEXTUAL_PREPUBLICATION_REVIEW',
        status: 'PENDING',
        reason: 'disabled',
      };
      // Populate an old-format historical fixture; never rewrite an actual publication through AppContract.
      await pool.query('DELETE FROM task_publication_entries WHERE publication_id=$1', [
        publication.id,
      ]);
      await pool.query('DELETE FROM task_publications WHERE id=$1', [publication.id]);
      await pool.query(
        "INSERT INTO task_publications(id,project_id,proposal_id,option_key,status,request,review,created_by,created_at) VALUES($1,$2,$3,'yes','SUBMITTED',$4::jsonb,$5::jsonb,'owner',1)",
        [
          publication.id,
          projectId,
          publication.proposalId,
          JSON.stringify(legacyRequest),
          JSON.stringify(legacyReview),
        ],
      );
      const before = await pool.query('SELECT request::text FROM task_publications WHERE id=$1', [
        publication.id,
      ]);
      const oldTask = await pool.query(
        "SELECT to_jsonb(t)-'planning_requirements'-'planning_source_evidence' AS task FROM tasks t WHERE id=$1",
        [task.id],
      );
      await pool.query(
        "DROP TRIGGER tasks_planning_requirements_guard ON tasks; DROP FUNCTION guard_task_planning_requirements(); ALTER TABLE tasks DROP COLUMN planning_requirements, DROP COLUMN planning_source_evidence; DELETE FROM _migrations WHERE id='0041_task_planning_requirements.sql'",
      );
      const { migrate } = await import('@multiplayer/db');
      await migrate(pool);
      expect(
        (
          await pool.query('SELECT request::text FROM task_publications WHERE id=$1', [
            publication.id,
          ])
        ).rows,
      ).toEqual(before.rows);
      const after = await pool.query(
        "SELECT to_jsonb(t)-'planning_requirements'-'planning_source_evidence' AS task, planning_requirements, planning_source_evidence FROM tasks t WHERE id=$1",
        [task.id],
      );
      expect(after.rows[0].task).toEqual(oldTask.rows[0].task);
      expect(after.rows[0].planning_requirements).toBeNull();
      expect(after.rows[0].planning_source_evidence).toBeNull();
    },
  );
});
