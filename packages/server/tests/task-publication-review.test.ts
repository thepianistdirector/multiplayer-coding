import { describe, expect, it, vi } from 'vitest';
import {
  createTaskPublicationReviewAdapter,
  createTaskPublicationReviewRequest,
  hashTaskPublicationSnapshot,
  hasProviderPassedTaskPublicationReview,
  TASK_PUBLICATION_REVIEW_SCOPE,
  type TaskPublicationReviewRequest,
  type TaskPublicationReviewState,
  type TaskPublicationSnapshot,
  type TaskPublicationSnapshotV1,
} from '../src/task-publication-review.js';
import type { PollAnalysisFetch } from '../src/poll-analysis.js';

function snapshot(): TaskPublicationSnapshotV1 {
  const fields = {
    title: 'Explain membership',
    goal: 'Explain how a person joins',
    body: 'Add the approved help copy.',
    acceptanceCriteria: ['Copy describes joining', 'Copy fits the narrow layout'],
    repositoryId: null,
    baseSha: null,
    allowedPaths: ['apps/web/help'],
    prohibitedPaths: [],
    requiredCommands: ['pnpm test'],
    networkPolicy: 'none' as const,
    secretScope: [],
    maxExecutionPermissions: [],
    expectedArtifactType: 'draft_pull_request',
  };
  return {
    schemaVersion: 1,
    projectId: 'project-1',
    approval: {
      proposalId: 'poll-1',
      proposalRevision: 2,
      optionKey: 'help',
      title: 'Improve help',
      body: 'Document joining.',
    },
    tasks: [
      {
        taskId: 'task-1',
        revisionId: 'revision-1',
        revision: 1,
        fields,
        modelRequirement: {
          allowed: [{ provider: 'fixture-provider', model: 'fixture-model', minEffort: 'medium' }],
          note: null,
        },
        dependsOnTaskIds: [],
      },
      {
        taskId: 'task-2',
        revisionId: 'revision-2',
        revision: 1,
        fields: { ...fields, title: 'Check help copy' },
        modelRequirement: null,
        dependsOnTaskIds: ['task-1'],
      },
    ],
  };
}

function output(request: TaskPublicationReviewRequest) {
  return {
    requestId: request.requestId,
    snapshotHash: request.snapshotHash,
    scope: TASK_PUBLICATION_REVIEW_SCOPE,
    verdict: 'PASSED',
    reviewedTaskIds: request.snapshot.tasks.map((task) => task.taskId),
    summary: 'The supplied plan describes the approved help copy.',
    limitations: ['Textual fixture review only; no code was executed or verified.'],
    findings: [] as { taskId: string | null; category: string; severity: string; detail: string }[],
  };
}

function payload(value: unknown) {
  return {
    id: 'fixture-response-1',
    model: 'fixture-observed-model',
    created_at: 1_700_000_000,
    status: 'completed',
    output: [
      {
        type: 'message',
        role: 'assistant',
        status: 'completed',
        content: [{ type: 'output_text', text: JSON.stringify(value) }],
      },
    ],
    usage: { input_tokens: 10, output_tokens: 20, total_tokens: 30 },
  };
}

function adapter(fetch: PollAnalysisFetch, timeoutMs = 1_000) {
  return createTaskPublicationReviewAdapter({
    mode: 'responses',
    endpoint: 'https://fixture.invalid/v1/responses',
    apiKey: 'fixture-only',
    model: 'fixture-requested-model',
    maxOutputTokens: 1200,
    timeoutMs,
    fetch,
    now: () => 1_700_000_001_000,
  });
}

describe('ordinary task publication review', () => {
  it('defaults to pending without invoking a provider or announcing running', async () => {
    const request = await createTaskPublicationReviewRequest('request-1', snapshot());
    const onRunning = vi.fn();
    const result = await createTaskPublicationReviewAdapter().review(request, { onRunning });
    expect(result).toEqual({
      requestId: request.requestId,
      snapshotHash: request.snapshotHash,
      scope: TASK_PUBLICATION_REVIEW_SCOPE,
      status: 'PENDING',
      reason: 'disabled',
    });
    expect(onRunning).not.toHaveBeenCalled();
    expect(hasProviderPassedTaskPublicationReview(request, result)).toBe(false);
  });

  it('binds every task field, approval, model requirement, order and dependency without normalization', async () => {
    const original = snapshot();
    const hash = await hashTaskPublicationSnapshot(original);
    const changes: ((value: TaskPublicationSnapshot) => void)[] = [
      (value) => {
        value.projectId += '-changed';
      },
      (value) => {
        value.approval.body += ' ';
      },
      (value) => {
        value.approval.proposalRevision++;
      },
      (value) => {
        value.approval.optionKey = null;
      },
      (value) => {
        value.tasks.reverse();
      },
      (value) => {
        value.tasks[1]!.dependsOnTaskIds = [];
      },
      (value) => {
        value.tasks[0]!.revision++;
      },
      (value) => {
        value.tasks[0]!.revisionId += '-changed';
      },
      (value) => {
        value.tasks[0]!.modelRequirement!.allowed[0]!.model += '-changed';
      },
      (value) => {
        value.tasks[0]!.modelRequirement!.allowed[0]!.minEffort = 'high';
      },
      (value) => {
        value.tasks[0]!.modelRequirement!.note = 'Consider latency.';
      },
    ];
    for (const key of Object.keys(
      original.tasks[0]!.fields,
    ) as (keyof (typeof original.tasks)[0]['fields'])[]) {
      changes.push((value) => {
        const fields = value.tasks[0]!.fields as unknown as Record<string, unknown>;
        const current = fields[key];
        fields[key] = Array.isArray(current)
          ? [...current, 'additional value']
          : key === 'networkPolicy'
            ? 'restricted'
            : current === null
              ? 'new value'
              : `${current} `;
      });
    }
    for (const change of changes) {
      const changed = structuredClone(original);
      change(changed);
      expect(await hashTaskPublicationSnapshot(changed)).not.toBe(hash);
    }
    const reorderedKeys = {
      tasks: original.tasks,
      approval: original.approval,
      projectId: original.projectId,
      schemaVersion: original.schemaVersion,
    };
    expect(await hashTaskPublicationSnapshot(reorderedKeys)).toBe(hash);
    const criteria = structuredClone(original);
    criteria.tasks[0]!.fields.acceptanceCriteria = [
      ...criteria.tasks[0]!.fields.acceptanceCriteria,
    ].reverse();
    expect(await hashTaskPublicationSnapshot(criteria)).not.toBe(hash);
  });

  it('freezes a detached snapshot before its first await', async () => {
    const original = snapshot();
    const pending = createTaskPublicationReviewRequest('request-1', original);
    original.tasks[0]!.fields.title = 'Later edit';
    const request = await pending;
    expect(request.snapshot.tasks[0]!.fields.title).toBe('Explain membership');
    expect(Object.isFrozen(request.snapshot.tasks[0]!.fields.acceptanceCriteria)).toBe(true);
    expect(Object.isFrozen(request.snapshot.tasks[0]!.modelRequirement!.allowed[0])).toBe(true);
    expect(() => {
      (request.snapshot.tasks[0]!.fields as { title: string }).title = 'Changed';
    }).toThrow();
  });

  it.each([
    'extra-field',
    'missing-field',
    'duplicate-task',
    'missing-dependency',
    'invalid-model',
    'empty-criteria',
    'sparse-criteria',
  ])('rejects malformed complete snapshots: %s', async (kind) => {
    const value = snapshot();
    if (kind === 'extra-field')
      Object.assign(value.tasks[0]!.fields, { untrackedText: 'cannot be silently dropped' });
    if (kind === 'missing-field')
      delete (value.tasks[0]!.fields as Partial<(typeof value.tasks)[0]['fields']>).goal;
    if (kind === 'duplicate-task') value.tasks[1]!.taskId = 'task-1';
    if (kind === 'missing-dependency') value.tasks[1]!.dependsOnTaskIds = ['missing'];
    if (kind === 'invalid-model')
      Object.assign(value.tasks[0]!.modelRequirement!.allowed[0]!, { minEffort: 'unknown' });
    if (kind === 'empty-criteria') value.tasks[0]!.fields.acceptanceCriteria = [];
    if (kind === 'sparse-criteria')
      value.tasks[0]!.fields.acceptanceCriteria = new Array<string>(1);
    await expect(createTaskPublicationReviewRequest('request-1', value)).rejects.toThrow(
      'Invalid task publication snapshot',
    );
  });

  it('sends exact frozen content after running is persisted and retains observed fixture evidence', async () => {
    const request = await createTaskPublicationReviewRequest('request-1', snapshot());
    const events: string[] = [];
    let sent: Record<string, unknown> = {};
    const fetch: PollAnalysisFetch = vi.fn(async (_url, init) => {
      events.push('fetch');
      sent = JSON.parse(init.body) as Record<string, unknown>;
      expect(init.signal.aborted).toBe(false);
      return { status: 200, json: async () => payload(output(request)) };
    });
    const states: TaskPublicationReviewState[] = [];
    const result = await adapter(fetch).review(request, {
      onRunning: async (state) => {
        states.push(state);
        events.push('running');
      },
    });
    expect(events).toEqual(['running', 'fetch']);
    expect(states[0]).toMatchObject({
      status: 'RUNNING',
      requestId: request.requestId,
      snapshotHash: request.snapshotHash,
    });
    expect(Object.isFrozen(states[0])).toBe(true);
    const inputs = sent.input as { role: string; content: string }[];
    expect(inputs[0]!.content).toContain('fallback: null means no fallback is permitted');
    expect(inputs[0]!.content).toContain('requiredSkills: [] means no mandatory skills');
    expect(inputs[0]!.content).toContain('Missing models, repository observations, or observations for listed skills remain blocking.');
    expect(JSON.parse(inputs[1]!.content)).toEqual(request);
    expect(sent).toMatchObject({
      store: false,
      max_output_tokens: 1200,
      text: {
        format: { type: 'json_schema', strict: true, schema: { additionalProperties: false } },
      },
    });
    expect(sent).not.toHaveProperty('tools');
    expect(result).toMatchObject({
      status: 'PASSED',
      evidence: {
        kind: 'fixture',
        responseId: 'fixture-response-1',
        requestedModel: 'fixture-requested-model',
        model: 'fixture-observed-model',
        providerCreatedAtSeconds: 1_700_000_000,
        receivedAt: 1_700_000_001_000,
        usage: { inputTokens: 10, outputTokens: 20, totalTokens: 30 },
      },
    });
    expect(Object.isFrozen(result)).toBe(true);
    expect(hasProviderPassedTaskPublicationReview(request, result)).toBe(false);
  });

  it('returns concrete changes requested with immutable findings', async () => {
    const request = await createTaskPublicationReviewRequest('request-1', snapshot());
    const value = output(request);
    value.verdict = 'CHANGES_REQUESTED';
    value.findings = [
      {
        taskId: 'task-2',
        category: 'acceptance',
        severity: 'blocking',
        detail: 'Specify which wording the second task checks.',
      },
    ];
    const result = await adapter(async () => ({
      status: 200,
      json: async () => payload(value),
    })).review(request);
    expect(result).toMatchObject({ status: 'CHANGES_REQUESTED', findings: value.findings });
    if (result.status !== 'CHANGES_REQUESTED') throw new Error('Expected findings');
    expect(Object.isFrozen(result.findings[0])).toBe(true);
  });

  it.each([
    'hash',
    'request',
    'scope',
    'task-order',
    'extra-output',
    'extra-finding',
    'foreign-task',
    'contradictory-pass',
    'empty-changes',
    'no-limitations',
  ])('rejects mismatched or malformed structured output: %s', async (kind) => {
    const request = await createTaskPublicationReviewRequest('request-1', snapshot());
    const value = output(request);
    if (kind === 'hash') value.snapshotHash = 'other-hash';
    if (kind === 'request') value.requestId = 'other-request';
    if (kind === 'scope') Object.assign(value, { scope: 'CODE_VERIFIED' });
    if (kind === 'task-order') value.reviewedTaskIds.reverse();
    if (kind === 'extra-output') Object.assign(value, { safe: true });
    if (kind === 'extra-finding')
      value.findings = [
        Object.assign(
          { taskId: null, category: 'clarity', severity: 'advisory', detail: 'Clarify wording.' },
          { inventedEvidence: true },
        ),
      ];
    if (kind === 'foreign-task')
      value.findings = [
        {
          taskId: 'missing',
          category: 'clarity',
          severity: 'advisory',
          detail: 'Clarify wording.',
        },
      ];
    if (kind === 'contradictory-pass')
      value.findings = [
        { taskId: null, category: 'scope', severity: 'blocking', detail: 'Plan exceeds approval.' },
      ];
    if (kind === 'empty-changes') value.verdict = 'CHANGES_REQUESTED';
    if (kind === 'no-limitations') value.limitations = [];
    const result = await adapter(async () => ({
      status: 200,
      json: async () => payload(value),
    })).review(request);
    expect(result).toMatchObject({
      status: 'FAILED',
      reason: 'invalid_output',
      snapshotHash: request.snapshotHash,
    });
  });

  it('rejects a request whose content no longer matches its binding without calling the provider', async () => {
    const request = structuredClone(
      await createTaskPublicationReviewRequest('request-1', snapshot()),
    );
    (request.snapshot.tasks[0]!.fields as { title: string }).title =
      'Changed after review was requested';
    const fetch = vi.fn<PollAnalysisFetch>();
    expect(await adapter(fetch).review(request)).toMatchObject({
      status: 'FAILED',
      reason: 'input',
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('keeps the submitted snapshot unchanged when the caller edits during running persistence', async () => {
    const request = structuredClone(
      await createTaskPublicationReviewRequest('request-1', snapshot()),
    );
    const fetch: PollAnalysisFetch = async (_url, init) => {
      const body = JSON.parse(init.body) as { input: { content: string }[] };
      const submitted = JSON.parse(body.input[1]!.content) as TaskPublicationReviewRequest;
      expect(submitted.snapshot.tasks[0]!.fields.title).toBe('Explain membership');
      return { status: 200, json: async () => payload(output(submitted)) };
    };
    expect(
      await adapter(fetch).review(request, {
        onRunning: async () => {
          (request.snapshot.tasks[0]!.fields as { title: string }).title = 'Later caller edit';
        },
      }),
    ).toMatchObject({ status: 'PASSED', snapshotHash: request.snapshotHash });
  });

  it('rejects missing configuration and malformed request input without a provider call', async () => {
    const request = await createTaskPublicationReviewRequest('request-1', snapshot());
    const fetch = vi.fn<PollAnalysisFetch>();
    const reviewer = createTaskPublicationReviewAdapter({
      mode: 'responses',
      endpoint: 'https://fixture.invalid/v1/responses',
      apiKey: '',
      model: 'fixture-model',
      maxOutputTokens: 100,
      fetch,
    });
    expect(await reviewer.review(request)).toMatchObject({
      status: 'FAILED',
      reason: 'configuration',
    });
    expect(await reviewer.review(null as unknown as TaskPublicationReviewRequest)).toMatchObject({
      status: 'FAILED',
      reason: 'input',
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('prevents a provider call after a running persistence failure and supports an explicit retry', async () => {
    const request = await createTaskPublicationReviewRequest('request-1', snapshot());
    const fetch = vi.fn<PollAnalysisFetch>(async () => ({
      status: 200,
      json: async () => payload(output(request)),
    }));
    const reviewer = adapter(fetch);
    expect(
      await reviewer.review(request, {
        onRunning: async () => {
          throw new Error('Fixture persistence failure');
        },
      }),
    ).toMatchObject({ status: 'FAILED', reason: 'lifecycle' });
    expect(fetch).not.toHaveBeenCalled();
    expect(await reviewer.review(request)).toMatchObject({
      status: 'PASSED',
      evidence: { kind: 'fixture' },
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    'network',
    'http',
    'incomplete',
    'refusal',
    'json',
    'missing-provenance',
    'usage',
    'unexpected-tool',
  ])('fails without a fallback on %s', async (kind) => {
    const request = await createTaskPublicationReviewRequest('request-1', snapshot());
    const response = payload(output(request));
    if (kind === 'incomplete') response.status = 'incomplete';
    if (kind === 'refusal') response.output[0]!.content = [{ type: 'refusal', text: 'Declined' }];
    if (kind === 'missing-provenance') response.model = '';
    if (kind === 'usage') response.usage.total_tokens = 31;
    if (kind === 'unexpected-tool')
      response.output.push({ ...response.output[0]!, type: 'function_call' });
    const fetch: PollAnalysisFetch = async () => {
      if (kind === 'network') throw new Error('Offline fixture');
      return {
        status: kind === 'http' ? 503 : 200,
        json: async () => {
          if (kind === 'json') throw new Error('Truncated fixture JSON');
          return response;
        },
      };
    };
    const reason =
      kind === 'http'
        ? 'provider'
        : kind === 'refusal'
          ? 'declined'
          : ['json', 'missing-provenance', 'usage', 'unexpected-tool'].includes(kind)
            ? 'invalid_output'
            : kind;
    expect(await adapter(fetch).review(request)).toMatchObject({ status: 'FAILED', reason });
  });

  it('cancels before starting and while an uncooperative transport is running', async () => {
    const request = await createTaskPublicationReviewRequest('request-1', snapshot());
    const controller = new AbortController();
    const fetch = vi.fn<PollAnalysisFetch>(async () => new Promise(() => {}));
    controller.abort();
    expect(await adapter(fetch).review(request, { signal: controller.signal })).toMatchObject({
      status: 'FAILED',
      reason: 'cancelled',
    });
    expect(fetch).not.toHaveBeenCalled();
    const running = new AbortController();
    const secondFetch: PollAnalysisFetch = async () => {
      running.abort();
      return new Promise(() => {});
    };
    expect(await adapter(secondFetch).review(request, { signal: running.signal })).toMatchObject({
      status: 'FAILED',
      reason: 'cancelled',
    });
  });

  it('times out an uncooperative transport and never promotes its late response', async () => {
    const request = await createTaskPublicationReviewRequest('request-1', snapshot());
    let release!: (value: { status: number; json(): Promise<unknown> }) => void;
    const fetch: PollAnalysisFetch = async () =>
      new Promise((resolve) => {
        release = resolve;
      });
    const result = await adapter(fetch, 5).review(request);
    expect(result).toMatchObject({ status: 'FAILED', reason: 'timeout' });
    release({ status: 200, json: async () => payload(output(request)) });
    await Promise.resolve();
    expect(result.status).toBe('FAILED');
    expect(hasProviderPassedTaskPublicationReview(request, result)).toBe(false);
  });

  it('also bounds response-body reading when transport does not finish JSON', async () => {
    const request = await createTaskPublicationReviewRequest('request-1', snapshot());
    const fetch: PollAnalysisFetch = async () => ({
      status: 200,
      json: async () => new Promise(() => {}),
    });
    expect(await adapter(fetch, 5).review(request)).toMatchObject({
      status: 'FAILED',
      reason: 'timeout',
    });
  });
});
