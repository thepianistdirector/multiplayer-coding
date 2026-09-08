import { afterEach, describe, expect, it, vi } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import type { AppContract, GitHubRepositoryCandidateRecord } from '@multiplayer/server';
import { handleGitHubConnectionVerify } from '../lib/github-connection-handlers';
import { AUTH_REQUEST_BODY_BYTES } from '../lib/request-body';

const candidate = {
  id: 'choice', fullName: 'owner/repo', visibility: 'PUBLIC', installationAccountLogin: 'owner',
  defaultBranch: 'trunk', htmlUrl: 'https://github.com/owner/repo', expiresAt: 1_900_000_000_000,
  userId: 'private-owner-id', installationId: 123, permissions: { admin: true },
} as GitHubRepositoryCandidateRecord;
function fixture() {
  const verify = vi.fn(async () => candidate);
  const app = { sessionUser: vi.fn(async () => ({ id: 'actor' })), verifyGitHubRepositoryCandidate: verify } as unknown as AppContract;
  return { app, verify };
}
function request(body: unknown = { candidateId: 'choice' }) {
  return new Request('https://tanduna.test/api/v1/github/connections/verify', {
    method: 'POST', headers: { Origin: 'https://tanduna.test', 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
}
afterEach(() => vi.restoreAllMocks());
describe('repository candidate verification transport', () => {
  it('projects freshly verified App facts without private candidate fields', async () => {
    const { app, verify } = fixture();
    const response = await handleGitHubConnectionVerify(request(), app, 'session');
    expect(response.status).toBe(200);
    expect(verify).toHaveBeenCalledWith('actor', 'choice');
    expect(await response.json()).toEqual({ candidate: {
      id: 'choice', fullName: 'owner/repo', visibility: 'PUBLIC', installationAccount: 'owner',
      defaultBranch: 'trunk', htmlUrl: 'https://github.com/owner/repo', expiresAt: 1_900_000_000_000,
    } });
  });
  it('requires a session before reaching provider verification', async () => {
    const { app, verify } = fixture();
    vi.mocked(app.sessionUser).mockResolvedValue(null);
    const response = await handleGitHubConnectionVerify(request(), app, null);
    expect(response.status).toBe(401); expect(verify).not.toHaveBeenCalled();
  });
  it('rejects malformed input before provider verification', async () => {
    const { app, verify } = fixture();
    for (const input of [{ candidateId: '' }, { candidateId: 'choice', projectSlug: 'extra' }, []]) {
      expect((await handleGitHubConnectionVerify(request(input), app, 'session')).status).toBe(400);
    }
    expect(verify).not.toHaveBeenCalled();
  });
  it('rejects actual oversized bytes even when Content-Length lies', async () => {
    const { app, verify } = fixture();
    const oversized = new Request('https://tanduna.test/api/v1/github/connections/verify', {
      method: 'POST',
      headers: {
        Origin: 'https://tanduna.test',
        'Content-Type': 'application/json',
        'Content-Length': '1',
      },
      body: new Uint8Array(AUTH_REQUEST_BODY_BYTES + 1),
    });
    const response = await handleGitHubConnectionVerify(oversized, app, 'session');
    expect(response.status).toBe(413);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(verify).not.toHaveBeenCalled();
  });
  it('labels expired choices and changed repository conflicts as repository errors', async () => {
    const { app, verify } = fixture();
    for (const [code, status, message] of [
      ['INVALID_INPUT', 400, 'GitHub repository candidate is invalid or expired'],
      ['CONFLICT', 409, 'GitHub repository identity changed'],
    ] as const) {
      verify.mockRejectedValueOnce(new DomainError(code, message));
      const response = await handleGitHubConnectionVerify(request(), app, 'session');
      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ error: { code, message, reason: 'repository' } });
    }
  });
  it('returns a recoverable provider category without returning provider error details', async () => {
    const { app, verify } = fixture();
    const diagnostic = vi.spyOn(console, 'warn').mockImplementation(() => {});
    verify.mockRejectedValueOnce(new Error('provider body must remain private'));
    const response = await handleGitHubConnectionVerify(request(), app, 'session');
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: { code: 'PROVIDER_ERROR', message: 'GitHub request failed', reason: 'repository' } });
    expect(JSON.stringify(diagnostic.mock.calls)).not.toContain('provider body');
  });
});
