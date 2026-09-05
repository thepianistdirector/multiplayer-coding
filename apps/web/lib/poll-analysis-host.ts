import {
  createPollAnalysisAdapter,
  type PollAnalysisAdapter,
  type PollAnalysisRequest,
  type PollAnalysisResult,
} from '@multiplayer/server';

export interface PollAnalysisHost {
  readonly mode: PollAnalysisAdapter['mode'];
  analyzeDraft(
    request: PollAnalysisRequest,
    signal?: AbortSignal,
  ): Promise<PollAnalysisResult>;
}

export interface PollAnalysisHostOptions {
  /** Explicit injection point for a configured adapter or a local test fixture. */
  adapter?: PollAnalysisAdapter;
}

/**
 * Web composition boundary for review-only poll analysis.
 *
 * The omitted-adapter path deliberately constructs the disabled adapter. Live
 * provider configuration belongs to a future host-composition task and must be
 * supplied explicitly rather than discovered from environment variables here.
 */
export function createPollAnalysisHost(options: PollAnalysisHostOptions = {}): PollAnalysisHost {
  const adapter = options.adapter ?? createPollAnalysisAdapter();
  return {
    mode: adapter.mode,
    analyzeDraft(request, signal) {
      return adapter.analyze(request, signal);
    },
  };
}

const defaultPollAnalysisHost = createPollAnalysisHost();

/** Returns the process-local, disabled-by-default analysis host. */
export function getPollAnalysisHost(): PollAnalysisHost {
  return defaultPollAnalysisHost;
}
