import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppContract } from '@multiplayer/server';
import { handleGitHubConnectionSelect } from '../lib/github-connection-handlers';

describe('ordinary repository selection failure reporting', () => {
  afterEach(() => vi.restoreAllMocks());
  const request = () => new Request('https://tanduna.test/api/v1/github/connections/select', {
    method: 'POST', headers: { origin: 'https://tanduna.test', 'content-type': 'application/json' },
    body: JSON.stringify({ projectSlug: 'fixture', candidateId: 'saved-candidate' }),
  });
  const app = (error: unknown) => ({ sessionUser: async () => ({ id: 'fixture' }), connectGitHubRepository: async () => { throw error; } }) as unknown as AppContract;

  it('records a provider status when repository selection fails and keeps the failed response', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const save = vi.fn();
    const error = Object.assign(new Error('Ordinary provider fixture'), { name: 'GitHubApiError', status: 401 });
    const response = await handleGitHubConnectionSelect(request(), app(error), 'fixture', save);
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: { code: 'PROVIDER_ERROR', message: 'GitHub request failed', reason: 'repository' } });
    expect(warn).toHaveBeenCalledWith('Tanduna repository selection failed', { kind: 'provider_http', code: null, status: 401 });
    expect(save).not.toHaveBeenCalled();
  });

  it('distinguishes response-shape and runtime failures through fixed diagnostic fields', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await handleGitHubConnectionSelect(request(), app(new Error('Malformed GitHub repository selection response')), 'fixture', vi.fn());
    expect(warn).toHaveBeenLastCalledWith('Tanduna repository selection failed', { kind: 'provider_response_shape', code: null, status: null });
    await handleGitHubConnectionSelect(request(), app(Object.assign(new Error('Ordinary runtime fixture'), { code: '42501' })), 'fixture', vi.fn());
    expect(warn).toHaveBeenLastCalledWith('Tanduna repository selection failed', { kind: 'runtime', code: '42501', status: null });
  });
});
