import type {
  AppContract,
  PollAnalysisAdapter,
  PollAnalysisDraft,
  ScopedProposalView,
} from '@multiplayer/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as postDraft } from '../app/p/[projectSlug]/proposals/[proposalId]/analysis/draft/route';
import { createPollAnalysisHost, type PollAnalysisHost } from '../lib/poll-analysis-host';
import { requestPollAnalysisDraft } from '../lib/poll-analysis-draft';

const state = vi.hoisted(() => ({
  actor: { id: 'usr_author' },
  app: null as unknown,
  host: null as unknown,
  saveApp: vi.fn(),
}));

vi.mock('../lib/actor', () => ({
  requireActor: async () => state.actor,
}));

vi.mock('../lib/app-instance', () => ({
  getApp: async () => state.app,
  saveApp: (...args: unknown[]) => state.saveApp(...args),
}));

vi.mock('../lib/poll-analysis-host', async (importOriginal) => {
  const original = await importOriginal<typeof import('../lib/poll-analysis-host')>();
  return {
    ...original,
    getPollAnalysisHost: () => state.host,
  };
});

const view = {
  project: {
    id: 'prj_neon',
    slug: 'neon-colony',
    name: 'Neon Colony',
  },
  proposal: {
    id: 'prp_collaboration',
    authorUserId: 'usr_author',
    title: 'Choose the collaboration format',
    body: 'Compare the two scoped delivery options.',
    status: 'DISCUSSION',
    revision: 7,
    advisory: {
      recommendedOptionKey: 'async-visits',
      explanation: 'Start with the smaller saved-project review.',
      source: 'Maintainer review',
      model: 'Planning workshop',
      provenance: 'Proposal analysis revision 7',
    },
  },
  options: [
    {
      id: 'opt_shared',
      key: 'shared-session',
      label: 'Shared session',
      explanation: 'Build together in one scheduled session.',
      estimatedTokens: {
        min: 12_000,
        max: 18_000,
        basis: 'Implementation review',
        provenance: 'Maintainer estimate',
      },
      estimatedDeveloperMinutes: null,
      risks: ['Scheduling'],
      sortOrder: 0,
    },
    {
      id: 'opt_async',
      key: 'async-visits',
      label: 'Async visits',
      explanation: 'Review a saved project independently.',
      estimatedTokens: null,
      estimatedDeveloperMinutes: {
        min: 240,
        max: 360,
        basis: 'One implementation and review pass',
        provenance: 'Maintainer estimate',
      },
      risks: ['Feedback delay'],
      sortOrder: 1,
    },
  ],
  canMaintain: false,
} as ScopedProposalView;

const draft: PollAnalysisDraft = {
  options: view.options.map((option) => ({
    key: option.key,
    label: option.label,
    explanation: option.explanation,
    estimatedTokens: option.estimatedTokens,
    estimatedDeveloperMinutes: option.estimatedDeveloperMinutes,
    risks: [...option.risks],
  })),
  advisory: null,
  conclusion: 'Keep the recommendation reviewable.',
  assumptions: ['The saved proposal is the only source.'],
  responseId: 'fixture-response',
  model: 'local-fixture',
  generatedAt: 1_788_480_000_000,
  usage: null,
};

function fixture(result: Awaited<ReturnType<PollAnalysisAdapter['analyze']>>) {
  const analyze = vi.fn<PollAnalysisAdapter['analyze']>().mockResolvedValue(result);
  const host = createPollAnalysisHost({ adapter: { mode: 'responses', analyze } });
  return { analyze, host };
}

function reader() {
  const writes = {
    updateProposalAnalysis: vi.fn(),
    vote: vi.fn(),
    createTask: vi.fn(),
  };
  const savedView = structuredClone(view);
  const getScopedProposalView = vi.fn().mockResolvedValue(savedView);
  const app = { getScopedProposalView, ...writes } as unknown as AppContract;
  return { app, getScopedProposalView, savedView, writes };
}

beforeEach(() => {
  state.app = null;
  state.host = null;
  state.saveApp.mockReset();
});

describe('poll analysis draft request', () => {
  it('calls the host once with an independent snapshot of the saved proposal and performs no app writes', async () => {
    const { app, getScopedProposalView, savedView, writes } = reader();
    const { analyze, host } = fixture({ status: 'ready', draft });

    const result = await requestPollAnalysisDraft({
      app,
      host,
      projectSlug: 'neon-colony',
      proposalId: 'prp_collaboration',
      viewerId: 'usr_author',
    });

    expect(getScopedProposalView).toHaveBeenCalledOnce();
    expect(getScopedProposalView).toHaveBeenCalledWith(
      'neon-colony',
      'prp_collaboration',
      'usr_author',
    );
    expect(analyze).toHaveBeenCalledOnce();
    const [request] = analyze.mock.calls[0]!;
    expect(request).toEqual({
      title: view.proposal.title,
      body: view.proposal.body,
      context: expect.any(String),
      options: view.options.map((option) => ({
        key: option.key,
        label: option.label,
        explanation: option.explanation,
        estimatedTokens: option.estimatedTokens,
        estimatedDeveloperMinutes: option.estimatedDeveloperMinutes,
        risks: option.risks,
      })),
    });
    expect(JSON.parse(request.context!)).toEqual({
      source: 'saved-proposal',
      project: { id: 'prj_neon', slug: 'neon-colony', name: 'Neon Colony' },
      proposal: {
        id: 'prp_collaboration',
        revision: 7,
        status: 'DISCUSSION',
      },
      currentAnalysis: { advisory: view.proposal.advisory },
    });
    expect(request.options).not.toBe(savedView.options);
    expect(request.options[0]).not.toBe(savedView.options[0]);
    expect(request.options[0]!.estimatedTokens).not.toBe(savedView.options[0]!.estimatedTokens);
    expect(request.options[0]!.risks).not.toBe(savedView.options[0]!.risks);
    expect(result).toEqual({
      status: 'ready',
      draft,
      proposalRevision: 7,
      provenance: {
        source: 'saved-proposal',
        projectId: 'prj_neon',
        projectSlug: 'neon-colony',
        proposalId: 'prp_collaboration',
        proposalRevision: 7,
        optionKeys: ['shared-session', 'async-visits'],
      },
    });
    expect(writes.updateProposalAnalysis).not.toHaveBeenCalled();
    expect(writes.vote).not.toHaveBeenCalled();
    expect(writes.createTask).not.toHaveBeenCalled();
  });

  it.each([
    { adapter: { status: 'disabled' } as const, expected: { status: 'disabled' } },
    {
      adapter: { status: 'failed', reason: 'network' } as const,
      expected: { status: 'failed', reason: 'network' },
    },
  ])('preserves the $adapter.status status with its proposal revision', async ({ adapter, expected }) => {
    const { app } = reader();
    const { host } = fixture(adapter);

    await expect(
      requestPollAnalysisDraft({
        app,
        host,
        projectSlug: 'neon-colony',
        proposalId: 'prp_collaboration',
        viewerId: 'usr_author',
      }),
    ).resolves.toMatchObject({
      ...expected,
      proposalRevision: 7,
      provenance: {
        source: 'saved-proposal',
        proposalRevision: 7,
        optionKeys: ['shared-session', 'async-visits'],
      },
    });
  });

  it('forwards cancellation and preserves the typed cancelled result', async () => {
    const { app } = reader();
    const controller = new AbortController();
    controller.abort();
    const analyze = vi.fn<PollAnalysisAdapter['analyze']>(async (_request, signal) =>
      signal?.aborted
        ? { status: 'failed', reason: 'cancelled' }
        : { status: 'failed', reason: 'provider' },
    );
    const host = createPollAnalysisHost({ adapter: { mode: 'responses', analyze } });

    await expect(
      requestPollAnalysisDraft({
        app,
        host,
        projectSlug: 'neon-colony',
        proposalId: 'prp_collaboration',
        viewerId: 'usr_author',
        signal: controller.signal,
      }),
    ).resolves.toMatchObject({
      status: 'failed',
      reason: 'cancelled',
      proposalRevision: 7,
    });
    expect(analyze).toHaveBeenCalledWith(expect.any(Object), controller.signal);
  });

  it('exposes the typed draft result through the explicit POST route without saving the app', async () => {
    const { app } = reader();
    const { analyze, host } = fixture({ status: 'ready', draft });
    state.app = app;
    state.host = host;

    const response = await postDraft(
      new Request('http://localhost/p/neon-colony/proposals/prp_collaboration/analysis/draft', {
        method: 'POST',
      }),
      {
        params: Promise.resolve({
          projectSlug: 'neon-colony',
          proposalId: 'prp_collaboration',
        }),
      },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      status: 'ready',
      proposalRevision: 7,
      provenance: {
        proposalId: 'prp_collaboration',
        optionKeys: ['shared-session', 'async-visits'],
      },
    });
    expect(analyze).toHaveBeenCalledOnce();
    expect(state.saveApp).not.toHaveBeenCalled();
  });
});
