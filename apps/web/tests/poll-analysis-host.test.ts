import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  PollAnalysisAdapter,
  PollAnalysisDraft,
  PollAnalysisRequest,
} from '@multiplayer/server';
import { createPollAnalysisHost, getPollAnalysisHost } from '../lib/poll-analysis-host';

const request: PollAnalysisRequest = {
  title: 'Choose the collaboration format',
  body: 'Compare the two scoped delivery options.',
  context: 'The proposal remains a human decision.',
  options: [
    {
      key: 'shared-session',
      label: 'Shared session',
      explanation: 'Build together in one scheduled session.',
      estimatedTokens: null,
      risks: ['Scheduling'],
    },
    {
      key: 'async-visits',
      label: 'Async visits',
      explanation: 'Review a saved project independently.',
      estimatedTokens: null,
      risks: ['Feedback delay'],
    },
  ],
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('poll analysis host', () => {
  it('is disabled by default and performs no HTTP request', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    const hosts = [getPollAnalysisHost(), createPollAnalysisHost()];

    for (const host of hosts) {
      expect(host.mode).toBe('disabled');
      await expect(host.analyzeDraft(request)).resolves.toEqual({ status: 'disabled' });
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('returns a review draft from an explicitly injected fixture', async () => {
    const draft: PollAnalysisDraft = {
      options: [
        {
          ...request.options[0]!,
          estimatedTokens: null,
          estimatedDeveloperMinutes: null,
        },
        {
          ...request.options[1]!,
          estimatedTokens: null,
          estimatedDeveloperMinutes: null,
        },
      ],
      advisory: null,
      conclusion: 'Keep the decision with the proposal author.',
      assumptions: ['No provider call was made.'],
      responseId: 'fixture-response',
      model: 'local-fixture',
      generatedAt: 1_788_480_000_000,
      usage: null,
    };
    const analyze = vi.fn<PollAnalysisAdapter['analyze']>().mockResolvedValue({
      status: 'ready',
      draft,
    });
    const adapter: PollAnalysisAdapter = { mode: 'responses', analyze };
    const controller = new AbortController();
    const host = createPollAnalysisHost({ adapter });

    await expect(host.analyzeDraft(request, controller.signal)).resolves.toEqual({
      status: 'ready',
      draft,
    });
    expect(analyze).toHaveBeenCalledOnce();
    expect(analyze).toHaveBeenCalledWith(request, controller.signal);
  });

  it('preserves typed adapter failures for the caller to present', async () => {
    const adapter: PollAnalysisAdapter = {
      mode: 'responses',
      async analyze() {
        return { status: 'failed', reason: 'timeout' };
      },
    };

    await expect(createPollAnalysisHost({ adapter }).analyzeDraft(request)).resolves.toEqual({
      status: 'failed',
      reason: 'timeout',
    });
  });
});
