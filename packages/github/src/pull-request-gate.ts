/**
 * Provider port for the Gauntlet (Tanduna's pre-review gate). The server reads a
 * pull request's facts and publishes one check run through this port; nothing
 * GitHub-shaped leaks past it. GitHub stays authoritative: a verdict is only
 * reported as published after GitHub returns the check run.
 */
import type { GitHubAppClient, GitHubCheckRun } from './app-client.js';

export interface PullRequestRepositoryRef {
  installationId: number;
  /** "owner/name" as GitHub reports it. */
  fullName: string;
  providerRepositoryId: string;
}

export interface PullRequestFileFact {
  path: string;
  previousPath: string | null;
  additions: number;
  deletions: number;
}

export interface PullRequestCheckFact {
  name: string;
  /** Provider status; anything other than "completed" is still running. */
  status: string;
  conclusion: string | null;
}

export interface PullRequestFacts {
  providerRepositoryId: string;
  number: number;
  title: string;
  body: string;
  htmlUrl: string;
  state: 'open' | 'closed' | 'merged';
  draft: boolean;
  headRef: string;
  headSha: string;
  author: { providerUserId: string; login: string } | null;
  files: PullRequestFileFact[];
  /** The provider stopped listing files; the fence and size cannot be trusted. */
  filesTruncated: boolean;
  /** Check runs and commit statuses on the head commit, the Gauntlet's own excluded. */
  checks: PullRequestCheckFact[];
  /**
   * The Gauntlet's own latest check run for this pull request on the head commit: written by this App
   * and carrying this pull request's `gateCheckExternalId`. Lets a verdict update that run instead of
   * adding another when no run id is stored (a lost row or a restart). Two pull requests can share a
   * head commit, so the external id, not the commit, decides which run belongs to which.
   */
  ownCheckRunId: string | null;
  /** That same run as GitHub shows it now: what it concluded, when, and the quest link it carries. */
  ownCheckRun: OwnCheckRunFact | null;
  /** When GitHub merged the pull request (epoch ms), or null while it is not merged. */
  mergedAt: number | null;
}

export interface OwnCheckRunFact {
  id: string;
  status: string;
  conclusion: string | null;
  /** Epoch ms, or null while the run is not completed. */
  completedAt: number | null;
  detailsUrl: string | null;
}

/** Facts a test or fixture supplies; the run fields are derived from the gate's own writes. */
export type PullRequestFactsInput = Omit<PullRequestFacts, 'ownCheckRunId' | 'ownCheckRun' | 'mergedAt'> & { mergedAt?: number | null };

function epochMs(value: string | null): number | null {
  if (value === null) return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) throw new Error('Malformed GitHub timestamp');
  return ms;
}

export interface GateCheckPublication {
  name: string;
  headSha: string;
  /** The check run already published for this head commit, to update instead of duplicating. */
  existingCheckRunId: string | null;
  status: 'in_progress' | 'completed';
  conclusion: 'success' | 'failure' | null;
  title: string;
  summary: string;
  text: string;
  detailsUrl: string | null;
  externalId: string;
  /**
   * When the facts behind this verdict were read (epoch ms). A completed run carries it as its completion
   * time, so the time never follows a token wait or a slow write: a verdict read after a merge never
   * publishes, and one read before it describes the commit as it was merged.
   */
  factsReadAt?: number;
}

export interface PullRequestGatePort {
  readPullRequest(repository: PullRequestRepositoryRef, number: number, ownCheckName: string): Promise<PullRequestFacts>;
  publishCheck(repository: PullRequestRepositoryRef, publication: GateCheckPublication): Promise<{ checkRunId: string }>;
}

export interface GateWebhookTrigger {
  providerRepositoryId: string;
  /** Pull requests the event names; empty for fork pull requests and commit statuses. */
  pullNumbers: number[];
  /** Head commit the event is about, to find stored pull requests when no number is given. */
  headSha: string | null;
  /** The pull request was closed or merged: record it, do not publish. */
  closed: boolean;
  /**
   * For pull request events: the fields that name a quest, so unrelated pull requests are never read, and who
   * opened it. An insider is never asked to name one.
   */
  link: { headRef: string; body: string; authorProviderUserId: string; insider: boolean } | null;
  /** A maintainer pressed Re-run on the Gauntlet's check (or Re-run all checks): write a new check run even if nothing changed. */
  rerun: boolean;
}

/** The stable id a Gauntlet check run carries, one per pull request, so its run can be found again. */
export function gateCheckExternalId(providerRepositoryId: string, number: number): string {
  return `github:${providerRepositoryId}#${number}`;
}

const PULL_ACTIONS = new Set(['opened', 'reopened', 'synchronize', 'edited', 'ready_for_review', 'converted_to_draft', 'closed']);

const obj = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
const sha = (value: unknown): string | null => (typeof value === 'string' && /^[0-9a-f]{40}$/.test(value) ? value : null);
const numbers = (value: unknown): number[] =>
  Array.isArray(value)
    ? value.map((item) => obj(item)?.number).filter((item): item is number => Number.isSafeInteger(item) && (item as number) > 0)
    : [];

/**
 * Which pull requests an incoming webhook asks the Gauntlet to look at again.
 * Returns null for events the Gauntlet ignores. Its own writes echo back as
 * check_run created/completed and as check_suite completed for its own suite;
 * all of them are ignored, because re-reading on an echo made concurrent
 * deliveries write duplicate check runs (14 on one pull request in the first
 * live run). CI completion arrives as check_run completed for the CI's own runs
 * and as commit statuses, so a completed check suite matters only when it waits
 * for an approval: it has no run, and the Gauntlet's own never concludes that way.
 */
/** GitHub's `author_association` for the repository's own people. */
const INSIDERS = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);
/** The bots that keep dependencies and releases up to date. Any other bot, a coding agent's included, is an outsider. */
const UPKEEP_BOTS = new Set(['dependabot[bot]', 'renovate[bot]', 'github-actions[bot]']);

export function gateTriggerFromWebhook(event: string, payload: unknown, ownCheckName: string): GateWebhookTrigger | null {
  const body = obj(payload);
  const repositoryId = obj(body?.repository)?.id;
  if (!body || !Number.isSafeInteger(repositoryId)) return null;
  const providerRepositoryId = String(repositoryId);
  const action = typeof body.action === 'string' ? body.action : null;
  if (event === 'pull_request') {
    const pull = obj(body.pull_request);
    const number = Number(body.number ?? pull?.number);
    if (!action || !PULL_ACTIONS.has(action) || !Number.isSafeInteger(number) || number <= 0) return null;
    const headRef = obj(pull?.head)?.ref;
    const user = obj(pull?.user);
    const insider = INSIDERS.has(String(pull?.author_association)) || (user?.type === 'Bot' && UPKEEP_BOTS.has(String(user.login)));
    return {
      providerRepositoryId,
      pullNumbers: [number],
      headSha: sha(obj(pull?.head)?.sha),
      closed: action === 'closed' || pull?.state === 'closed',
      link:
        typeof headRef === 'string'
          ? { headRef, body: typeof pull?.body === 'string' ? pull.body : '', authorProviderUserId: Number.isSafeInteger(user?.id) ? String(user!.id) : '', insider }
          : null,
      rerun: false,
    };
  }
  if (event === 'check_suite') {
    // GitHub sends rerequested only to the App that owns the suite: someone pressed "Re-run all checks".
    const suite = obj(body.check_suite);
    const rerun = action === 'rerequested';
    if (!suite || !(rerun || (action === 'completed' && suite.conclusion === 'action_required'))) return null;
    return { providerRepositoryId, pullNumbers: numbers(suite.pull_requests), headSha: sha(suite.head_sha), closed: false, link: null, rerun };
  }
  if (event === 'check_run') {
    const run = obj(body.check_run);
    if (!run) return null;
    const own = run.name === ownCheckName;
    // Our own run completing is our write echoing back; a re-run request on it is a maintainer asking again.
    if (own ? action !== 'rerequested' : action !== 'completed') return null;
    return { providerRepositoryId, pullNumbers: numbers(run.pull_requests), headSha: sha(run.head_sha), closed: false, link: null, rerun: own };
  }
  if (event === 'status') {
    const state = body.state;
    if (state === 'pending') return null;
    return { providerRepositoryId, pullNumbers: [], headSha: sha(body.sha), closed: false, link: null, rerun: false };
  }
  return null;
}

function latestOwnRun(runs: readonly GitHubCheckRun[], ownCheckName: string, ownAppId: number, externalId: string): GitHubCheckRun | null {
  const own = runs.filter((run) => run.name === ownCheckName && run.appId === ownAppId && run.externalId === externalId);
  if (own.length === 0) return null;
  return own.reduce((latest, run) => (run.id > latest.id ? run : latest));
}

function splitFullName(fullName: string): [string, string] {
  const [owner, name, ...rest] = fullName.split('/');
  if (!owner || !name || rest.length > 0) throw new Error(`Malformed repository name ${fullName}`);
  return [owner, name];
}

/**
 * The live port over the installation-scoped GitHub App client. `ownAppId` is the App's id: only a run
 * GitHub reports as owned by this App is adopted for an update or left out of CI, so a same-named
 * run of another App can neither be written to nor hide a failure.
 */
export function createGitHubPullRequestGate(client: GitHubAppClient, ownAppId: number): PullRequestGatePort {
  if (!Number.isSafeInteger(ownAppId) || ownAppId <= 0) throw new Error('The live Gauntlet needs the numeric GitHub App id');
  return {
    async readPullRequest(repository, number, ownCheckName) {
      const [owner, name] = splitFullName(repository.fullName);
      const pull = await client.getPullRequest(repository.installationId, owner, name, number);
      // Sequential on purpose: one installation's rate limit, and a stable order for replay.
      const { files, truncated } = await client.listPullRequestFiles(repository.installationId, owner, name, number);
      // Before the runs: a suite counted here with no run is held, and a run it gets later is in the list below.
      const suites = await client.listCheckSuites(repository.installationId, owner, name, pull.head.sha);
      const runs = await client.listCheckRuns(repository.installationId, owner, name, pull.head.sha);
      // Every run of this App's check on the commit: the default listing keeps only the newest per name, so
      // another pull request's run on a shared commit could hide this pull request's own.
      const ownRuns = await client.listCheckRuns(repository.installationId, owner, name, pull.head.sha, {
        checkName: ownCheckName,
        appId: ownAppId,
        filter: 'all',
      });
      const combined = await client.getCombinedStatus(repository.installationId, owner, name, pull.head.sha);
      const own = latestOwnRun(ownRuns, ownCheckName, ownAppId, gateCheckExternalId(repository.providerRepositoryId, pull.number));
      return {
        providerRepositoryId: repository.providerRepositoryId,
        number: pull.number,
        title: pull.title,
        body: pull.body,
        htmlUrl: pull.htmlUrl,
        state: pull.merged ? 'merged' : pull.state,
        draft: pull.draft,
        headRef: pull.head.ref,
        headSha: pull.head.sha,
        author: pull.author ? { providerUserId: String(pull.author.id), login: pull.author.login } : null,
        files: files.map((file) => ({ path: file.filename, previousPath: file.previousFilename, additions: file.additions, deletions: file.deletions })),
        filesTruncated: truncated,
        ownCheckRunId: own ? String(own.id) : null,
        ownCheckRun: own
          ? { id: String(own.id), status: own.status, conclusion: own.conclusion, completedAt: epochMs(own.completedAt), detailsUrl: own.detailsUrl }
          : null,
        mergedAt: pull.merged ? epochMs(pull.mergedAt) : null,
        // Only this App's own runs are left out of CI. Another App's run, or a commit status, that borrows the
        // Gauntlet's name still counts, so a failing impostor cannot be dropped. The Gauntlet never writes statuses.
        checks: [
          ...runs
            .filter((run) => !(run.name === ownCheckName && run.appId === ownAppId))
            .map((run) => ({ name: run.name, status: run.status, conclusion: run.conclusion })),
          ...combined.statuses.map((status) => ({
              name: status.context,
              status: status.state === 'pending' ? 'pending' : 'completed',
              conclusion: status.state === 'pending' ? null : status.state === 'error' ? 'failure' : status.state,
            })),
          // A workflow waiting for a maintainer's approval has a suite and no run yet, so it shows nowhere above.
          ...suites
            .filter((suite) => suite.conclusion === 'action_required' && suite.checkRunCount === 0 && suite.appId !== ownAppId)
            .map((suite) => ({ name: suite.appName ?? 'CI', status: 'completed', conclusion: 'action_required' })),
        ],
      };
    },
    async publishCheck(repository, publication) {
      const [owner, name] = splitFullName(repository.fullName);
      const write = {
        installationId: repository.installationId,
        owner,
        repository: name,
        name: publication.name,
        status: publication.status,
        conclusion: publication.conclusion,
        detailsUrl: publication.detailsUrl,
        externalId: publication.externalId,
        output: { title: publication.title, summary: publication.summary, text: publication.text },
        ...(publication.factsReadAt === undefined ? {} : { completedAt: new Date(publication.factsReadAt).toISOString() }),
      };
      const run = publication.existingCheckRunId
        ? await client.updateCheckRun({ ...write, checkRunId: Number(publication.existingCheckRunId) })
        : await client.createCheckRun({ ...write, headSha: publication.headSha });
      return { checkRunId: String(run.id) };
    },
  };
}

export interface MockPullRequestGate extends PullRequestGatePort {
  /** Pull requests the mock serves, keyed by `${providerRepositoryId}#${number}`. */
  pulls: Map<string, PullRequestFacts>;
  /** Every check run write, in order, as GitHub would have received it. */
  published: Array<GateCheckPublication & { providerRepositoryId: string; checkRunId: string; writtenAt: number }>;
  /** The mock's clock for write times; tests move it to order writes against a merge. */
  clock: () => number;
  /** The next read or publish fails with this error, once. */
  failNext: { read?: Error; publish?: Error };
  /** `ownCheckRunId` is derived from the mock's own writes, as GitHub would report it. */
  putPullRequest(facts: PullRequestFactsInput): void;
}

/** In-memory port used by the local fixture and tests. It never touches the network. */
export function createMockPullRequestGate(): MockPullRequestGate {
  let nextRun = 1;
  const gate: MockPullRequestGate = {
    pulls: new Map(),
    published: [],
    failNext: {},
    clock: () => Date.now(),
    putPullRequest(facts) {
      gate.pulls.set(`${facts.providerRepositoryId}#${facts.number}`, { ...structuredClone(facts), mergedAt: facts.mergedAt ?? null, ownCheckRunId: null, ownCheckRun: null });
    },
    async readPullRequest(repository, number, ownCheckName) {
      if (gate.failNext.read) {
        const error = gate.failNext.read;
        delete gate.failNext.read;
        throw error;
      }
      const facts = gate.pulls.get(`${repository.providerRepositoryId}#${number}`);
      if (!facts) throw new Error(`Pull request ${number} not found`);
      const copy = structuredClone(facts);
      copy.checks = copy.checks.filter((check) => check.name !== ownCheckName);
      // Like GitHub, the mock knows which runs it wrote on the head commit.
      const externalId = gateCheckExternalId(repository.providerRepositoryId, number);
      const own = gate.published.filter((run) => run.providerRepositoryId === repository.providerRepositoryId && run.headSha === copy.headSha && run.name === ownCheckName && run.externalId === externalId);
      copy.ownCheckRunId = own.length > 0 ? String(Math.max(...own.map((run) => Number(run.checkRunId)))) : null;
      // GitHub shows a run's latest write: an update replaces its conclusion and completion time.
      const last = copy.ownCheckRunId === null ? undefined : own.filter((run) => run.checkRunId === copy.ownCheckRunId).at(-1);
      copy.ownCheckRun = last
        ? {
            id: last.checkRunId,
            status: last.status,
            conclusion: last.conclusion,
            completedAt: last.status === 'completed' ? last.writtenAt : null,
            detailsUrl: last.detailsUrl,
          }
        : null;
      return copy;
    },
    async publishCheck(repository, publication) {
      if (gate.failNext.publish) {
        const error = gate.failNext.publish;
        delete gate.failNext.publish;
        throw error;
      }
      const checkRunId = publication.existingCheckRunId ?? String(nextRun++);
      // Like GitHub, a completed run never reopens: an in-progress write to it changes its output only.
      const previous = publication.existingCheckRunId ? gate.published.filter((run) => run.checkRunId === checkRunId).at(-1) : undefined;
      if (previous?.status === 'completed' && publication.status !== 'completed') {
        gate.published.push({ ...structuredClone(publication), status: 'completed', conclusion: previous.conclusion, providerRepositoryId: repository.providerRepositoryId, checkRunId, writtenAt: previous.writtenAt });
        return { checkRunId };
      }
      // Like GitHub, a completed run keeps the completion time the write states, else the write's own time.
      gate.published.push({ ...structuredClone(publication), providerRepositoryId: repository.providerRepositoryId, checkRunId, writtenAt: publication.factsReadAt ?? gate.clock() });
      return { checkRunId };
    },
  };
  return gate;
}
