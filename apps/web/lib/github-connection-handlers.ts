import { isDomainError } from '@multiplayer/domain';
import type { AppContract, GitHubConnectionPurpose, GitHubRepositoryCandidateRecord, ProjectRepositoryConnection } from '@multiplayer/server';
import { buildGitHubAppInstallUrl } from './github-project-connection';
import { assertSameOrigin, OriginError } from './origin';
import { AUTH_REQUEST_BODY_BYTES, RequestBodyError, readBoundedJson } from './request-body';

type SaveApp = (app: AppContract) => Promise<void>;

function privateJson(data: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set('Cache-Control', 'private, no-store');
  return Response.json(data, { ...init, headers });
}

function privateRedirect(location: string): Response {
  return new Response(null, {
    status: 303,
    headers: { Location: location, 'Cache-Control': 'private, no-store' },
  });
}

function reportRepositorySelectionFailure(error: unknown): void {
  if (isDomainError(error) || error instanceof OriginError) return;
  const value = error as { name?: unknown; code?: unknown; status?: unknown; message?: unknown } | null;
  const code = typeof value?.code === 'string' && /^[A-Z0-9_]{1,48}$/.test(value.code) ? value.code : null;
  const status = typeof value?.status === 'number' && Number.isInteger(value.status) && value.status >= 100 && value.status <= 599 ? value.status : null;
  const kind = value?.name === 'GitHubApiError' || value?.name === 'GitHubUserApiError'
    ? 'provider_http'
    : value?.name === 'AbortError' || value?.name === 'TimeoutError'
      ? 'provider_timeout'
      : typeof value?.message === 'string' && value.message.startsWith('Malformed GitHub ')
        ? 'provider_response_shape'
        : 'runtime';
  // Record only bounded categories/codes, never provider bodies, credentials or request content.
  console.warn('Tanduna repository selection failed', { kind, code, status });
}

function errorResponse(error: unknown): Response {
  if (error instanceof OriginError) {
    return privateJson({ error: { code: 'INVALID_ORIGIN', message: 'Invalid origin' } }, { status: 403 });
  }
  if (isDomainError(error)) {
    const status =
      error.code === 'UNAUTHORIZED'
        ? 401
        : error.code === 'FORBIDDEN' || error.code === 'PRIVATE_PROJECT' || error.code === 'NOT_FOUND'
          ? 404
          : error.code === 'INVALID_INPUT'
            ? 400
            : error.code === 'CONFLICT' || error.code === 'INVALID_STATE'
              ? 409
              : 400;
    const message = status === 404 ? 'Not found' : error.message;
    return privateJson({ error: { code: error.code, message, reason: 'repository' } }, { status });
  }
  return privateJson(
    { error: { code: 'PROVIDER_ERROR', message: 'GitHub request failed', reason: 'repository' } },
    { status: 502 },
  );
}

async function actorId(app: AppContract, sessionToken: string | null): Promise<string> {
  const actor = await app.sessionUser(sessionToken);
  if (!actor) throw Object.assign(new Error('Sign in required'), { responseStatus: 401 });
  return actor.id;
}

function unauthenticated(error: unknown): Response | null {
  return (error as { responseStatus?: unknown } | null)?.responseStatus === 401
    ? privateJson(
        { error: { code: 'UNAUTHORIZED', message: 'Sign in required' } },
        { status: 401 },
      )
    : null;
}

async function jsonObject(request: Request): Promise<Record<string, unknown>> {
  try {
    const value = await readBoundedJson(request, AUTH_REQUEST_BODY_BYTES);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value as Record<string, unknown>;
  } catch (error) {
    if (error instanceof RequestBodyError) {
      throw Object.assign(error, { responseStatus: error.status });
    }
    throw Object.assign(new Error('Invalid JSON body'), { responseStatus: 400 });
  }
}

function badRequest(error: unknown): Response | null {
  const status = (error as { responseStatus?: unknown } | null)?.responseStatus;
  return status === 400 || status === 413
    ? privateJson(
        {
          error: {
            code: status === 413 ? 'PAYLOAD_TOO_LARGE' : 'INVALID_INPUT',
            message: status === 413 ? 'Request body is too large' : 'Invalid request body',
          },
        },
        { status },
      )
    : null;
}

function requiredString(value: unknown): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw Object.assign(new Error('Required string missing'), { responseStatus: 400 });
  }
  return value.trim();
}

function wantsJson(request: Request): boolean {
  return new URL(request.url).searchParams.get('format') === 'json' ||
    (request.headers.get('accept') ?? '').split(',').some((value) =>
      value.trim().toLowerCase().startsWith('application/json'),
    );
}

/** The server issues `<prefix>_<base64url>` states; only such a value travels back to the browser as `attempt`. */
const ATTEMPT_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * The state of the callback being answered, bounded, or null. It is carried to
 * the browser as correlation only: the creation page matches it against the
 * per-tab record it stored before leaving, and decides nothing else from it.
 */
function boundedAttempt(url: URL): string | null {
  const states = url.searchParams.getAll('state');
  if (states.length !== 1) return null;
  const state = states[0];
  return state !== undefined && ATTEMPT_PATTERN.test(state) ? state : null;
}

/**
 * The one state of this callback, or a 400. The core only ever issues bounded
 * states, so a missing, repeated or out-of-bounds value can never complete or
 * cancel anything; it is refused here before the core is asked, so a repeated
 * parameter cannot consume a valid state while the browser is sent on without it.
 */
function boundedState(url: URL): string {
  const state = boundedAttempt(url);
  if (state === null) throw Object.assign(new Error('Malformed state'), { responseStatus: 400 });
  return state;
}

function connectionErrorPath(attempt: string | null): string {
  return attempt ? `/github/connection-error?attempt=${encodeURIComponent(attempt)}` : '/github/connection-error';
}

function returnPath(
  purpose: GitHubConnectionPurpose,
  projectSlug: string | null,
  status: 'connected' | 'cancelled' | 'install_required',
  attempt: string | null,
) {
  if (purpose === 'project_creation') {
    // A creation may have started from the personal or an organization New route; the
    // personal route resolves which from the attempt and its own per-tab record. Without
    // the marker that route must not show a form, so the generic error page is used.
    if (!attempt) return connectionErrorPath(null);
    return `/app/projects/new?github=${status}&attempt=${encodeURIComponent(attempt)}`;
  }
  const path = projectSlug ? `/p/${encodeURIComponent(projectSlug)}` : '/app';
  return `${path}?github=${status}`;
}

function installationUrl(env: NodeJS.Dict<string>): string | null {
  const appSlug = env.GITHUB_APP_SLUG?.trim();
  return appSlug ? buildGitHubAppInstallUrl(appSlug) : null;
}

export function publicRepositoryConnection(connection: ProjectRepositoryConnection | null) {
  if (!connection) return null;
  return {
    id: connection.id,
    provider: connection.provider,
    repositoryId: connection.providerRepositoryId,
    repositoryNodeId: connection.repositoryNodeId,
    ownerLogin: connection.ownerLogin,
    name: connection.name,
    fullName: connection.fullName,
    htmlUrl: connection.htmlUrl,
    defaultBranch: connection.defaultBranch,
    visibility: connection.visibility,
    license: connection.licenseKey
      ? {
          key: connection.licenseKey,
          name: connection.licenseName,
          spdxId: connection.licenseSpdx,
          htmlUrl: connection.licenseHtmlUrl,
          path: connection.licensePath,
        }
      : null,
    refreshedAt: connection.refreshedAt,
  };
}

export function publicRepositoryCandidate(candidate: GitHubRepositoryCandidateRecord) {
  return {
    id: candidate.id,
    fullName: candidate.fullName,
    visibility: candidate.visibility,
    defaultBranch: candidate.defaultBranch,
    htmlUrl: candidate.htmlUrl,
    installationAccount: candidate.installationAccountLogin,
    expiresAt: candidate.expiresAt,
  };
}

export async function handleGitHubConnectionStart(
  request: Request,
  app: AppContract,
  sessionToken: string | null,
  save: SaveApp,
): Promise<Response> {
  try {
    assertSameOrigin(request);
    const body = await jsonObject(request);
    const projectSlug =
      body.projectSlug === undefined || body.projectSlug === null
        ? null
        : requiredString(body.projectSlug);
    const purpose = body.purpose === undefined
      ? undefined
      : body.purpose === 'identity' || body.purpose === 'project_creation' || body.purpose === 'project_connection'
        ? body.purpose
        : (() => { throw Object.assign(new Error('Invalid purpose'), { responseStatus: 400 }); })();
    const result = await app.beginGitHubRepositoryConnection(
      await actorId(app, sessionToken),
      projectSlug,
      purpose,
    );
    await save(app);
    return privateJson(result, { status: 201 });
  } catch (error) {
    return unauthenticated(error) ?? badRequest(error) ?? errorResponse(error);
  }
}

export async function handleGitHubConnectionCallback(
  request: Request,
  app: AppContract,
  sessionToken: string | null,
  save: SaveApp,
  env: NodeJS.Dict<string> = process.env,
): Promise<Response> {
  // Read before anything can throw, so every browser destination below can carry it.
  const attempt = boundedAttempt(new URL(request.url));
  try {
    const url = new URL(request.url);
    const actor = await actorId(app, sessionToken);
    const state = boundedState(url);
    if (url.searchParams.get('error') === 'access_denied') {
      const cancelled = await app.cancelGitHubRepositoryConnection(actor, state);
      await save(app);
      if (wantsJson(request)) {
        return privateJson({ status: 'cancelled', ...cancelled });
      }
      return privateRedirect(returnPath(cancelled.purpose, cancelled.projectSlug, 'cancelled', attempt));
    }
    if (url.searchParams.has('error')) {
      if (!wantsJson(request)) return privateRedirect(connectionErrorPath(attempt));
      return privateJson(
        { error: { code: 'INVALID_INPUT', message: 'GitHub authorization failed' } },
        { status: 400 },
      );
    }
    const result = await app.completeGitHubRepositoryConnection(
      actor,
      {
        state,
        code: requiredString(url.searchParams.get('code')),
        signal: request.signal,
      },
    );
    await save(app);
    const needsInstallation = result.purpose !== 'identity' && result.candidates.length === 0;
    const installUrl = result.purpose !== 'identity' ? installationUrl(env) : null;
    if (wantsJson(request)) {
      return privateJson({ status: 'connected', ...result, installationUrl: installUrl });
    }
    return privateRedirect(
      returnPath(
        result.purpose,
        result.projectSlug,
        needsInstallation ? 'install_required' : 'connected',
        attempt,
      ),
    );
  } catch (error) {
    if (!wantsJson(request)) return privateRedirect(connectionErrorPath(attempt));
    return unauthenticated(error) ?? badRequest(error) ?? errorResponse(error);
  }
}

export async function handleGitHubConnectionIdentity(
  app: AppContract,
  sessionToken: string | null,
): Promise<Response> {
  try {
    const identity = await app.getSourceControlIdentity(await actorId(app, sessionToken));
    return privateJson({ identity });
  } catch (error) {
    return unauthenticated(error) ?? errorResponse(error);
  }
}

export async function handleGitHubConnectionCandidates(
  request: Request,
  app: AppContract,
  sessionToken: string | null,
  env: NodeJS.Dict<string> = process.env,
): Promise<Response> {
  try {
    const rawProjectSlug = new URL(request.url).searchParams.get('projectSlug');
    const projectSlug = rawProjectSlug === null ? null : requiredString(rawProjectSlug);
    const candidates = await app.listGitHubRepositoryCandidates(
      await actorId(app, sessionToken),
      projectSlug,
    );
    return privateJson({
      projectSlug,
      candidates: candidates.map(publicRepositoryCandidate),
      installationUrl: installationUrl(env),
    });
  } catch (error) {
    return unauthenticated(error) ?? badRequest(error) ?? errorResponse(error);
  }
}

export async function handleGitHubConnectionSelect(
  request: Request,
  app: AppContract,
  sessionToken: string | null,
  save: SaveApp,
): Promise<Response> {
  return (await handleGitHubConnectionSelectWithResult(request, app, sessionToken, save)).response;
}

export async function handleGitHubConnectionSelectWithResult(
  request: Request,
  app: AppContract,
  sessionToken: string | null,
  save: SaveApp,
): Promise<{ response: Response; projectSlug: string | null }> {
  try {
    assertSameOrigin(request);
    const body = await jsonObject(request);
    const projectSlug = requiredString(body.projectSlug);
    const connection = await app.connectGitHubRepository(await actorId(app, sessionToken), {
      projectSlug,
      candidateId: requiredString(body.candidateId),
    });
    await save(app);
    return {
      response: privateJson({ connection: publicRepositoryConnection(connection) }),
      projectSlug,
    };
  } catch (error) {
    reportRepositorySelectionFailure(error);
    return {
      response: unauthenticated(error) ?? badRequest(error) ?? errorResponse(error),
      projectSlug: null,
    };
  }
}

export async function handleProjectGitHubConnection(
  app: AppContract,
  projectSlug: string,
  sessionToken: string | null,
): Promise<Response> {
  try {
    const actor = await app.sessionUser(sessionToken);
    const connection = await app.getProjectRepositoryConnection(projectSlug, actor?.id ?? null);
    return privateJson({ connection: publicRepositoryConnection(connection) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handleGitHubConnectionVerify(
  request: Request,
  app: AppContract,
  sessionToken: string | null,
): Promise<Response> {
  try {
    assertSameOrigin(request);
    const body = await jsonObject(request);
    if (Object.keys(body).some((key) => key !== 'candidateId')) {
      throw Object.assign(new Error('Unexpected request field'), { responseStatus: 400 });
    }
    const candidate = await app.verifyGitHubRepositoryCandidate(
      await actorId(app, sessionToken), requiredString(body.candidateId),
    );
    return privateJson({ candidate: publicRepositoryCandidate(candidate) });
  } catch (error) {
    const inputError = unauthenticated(error) ?? badRequest(error);
    if (inputError) return inputError;
    reportRepositorySelectionFailure(error);
    return errorResponse(error);
  }
}
