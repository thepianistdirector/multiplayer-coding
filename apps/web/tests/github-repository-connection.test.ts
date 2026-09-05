import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  GitHubRepositoryConnection,
  selectAndReadRepository,
  readRepositoryConnection,
} from '../components/tanduna/GitHubRepositoryConnection';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const saved = {
  id: 'connection-1',
  provider: 'github' as const,
  repositoryId: '42',
  repositoryNodeId: 'R_42',
  ownerLogin: 'owner',
  name: 'project',
  fullName: 'owner/project',
  htmlUrl: 'https://github.com/owner/project',
  defaultBranch: 'main',
  visibility: 'PUBLIC' as const,
  license: null,
  refreshedAt: 1,
};

describe('ordinary GitHub repository picker', () => {
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());
  it('confirms selection only after authoritative saved readback', async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ connection: saved }))
      .mockResolvedValueOnce(Response.json({ connection: saved }));
    await expect(selectAndReadRepository('project', 'candidate-42', request)).resolves.toEqual(
      saved,
    );
    expect(request.mock.calls[0]?.[1]?.body).toBe(
      JSON.stringify({ projectSlug: 'project', candidateId: 'candidate-42' }),
    );
    expect(request.mock.calls[1]).toEqual([
      '/api/v1/github/connections/project/project',
      { cache: 'no-store' },
    ]);
  });
  it('rejects a failed selection without claiming or attempting saved readback', async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        Response.json(
          { error: { message: 'Choice expired; find repositories again.' } },
          { status: 400 },
        ),
      );
    await expect(selectAndReadRepository('project', 'candidate-42', request)).rejects.toThrow(
      'Choice expired',
    );
    expect(request).toHaveBeenCalledTimes(1);
  });
  it('leaves failed or mismatched saved readback unconfirmed and permits the same selection retry', async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ connection: saved }))
      .mockRejectedValueOnce(new Error('Readback unavailable'))
      .mockResolvedValueOnce(Response.json({ connection: saved }))
      .mockResolvedValueOnce(Response.json({ connection: saved }));
    await expect(selectAndReadRepository('project', 'candidate-42', request)).rejects.toThrow(
      'Readback unavailable',
    );
    await expect(selectAndReadRepository('project', 'candidate-42', request)).resolves.toEqual(
      saved,
    );
    const mismatch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ connection: saved }))
      .mockResolvedValueOnce(Response.json({ connection: { ...saved, repositoryId: '43' } }));
    await expect(selectAndReadRepository('project', 'candidate-42', mismatch)).rejects.toThrow(
      'could not be confirmed',
    );
  });
  it('distinguishes finished authorization from a saved repository and states personal ownership', () => {
    const html = renderToStaticMarkup(
      createElement(GitHubRepositoryConnection, {
        projectSlug: 'project',
        initialConnection: null,
        canConnect: true,
        enabled: true,
        callbackStatus: 'connected',
      }),
    );
    expect(html).toContain('No repository connected.');
    expect(html).toContain('Choose a repository below to connect it');
    expect(html).toContain('Organization repositories');
    expect(html).not.toContain('Repository connection saved and confirmed.');
  });
  it('keeps unknown observed license distinct and configured availability truthful', () => {
    const html = renderToStaticMarkup(
      createElement(GitHubRepositoryConnection, {
        projectSlug: 'project',
        initialConnection: saved,
        canConnect: true,
        enabled: false,
      }),
    );
    expect(html).toContain('Observed repository license: Not established.');
    expect(html).toContain('does not enable pledges');
    expect(html).toContain('not configured yet');
    expect(html).not.toContain('Find my repositories');
  });
  it('recovers an uncertain selection by reading saved state without another POST', async () => {
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ connection: saved }))
      .mockRejectedValueOnce(new Error('Readback unavailable'))
      .mockResolvedValueOnce(Response.json({ connection: saved }));
    await expect(selectAndReadRepository('project', 'candidate-42', request)).rejects.toThrow('Readback unavailable');
    await expect(readRepositoryConnection('project', request)).resolves.toEqual(saved);
    expect(request.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1);
    expect(request.mock.calls[2]).toEqual(['/api/v1/github/connections/project/project', { cache: 'no-store' }]);
  });
  it('distinguishes an authoritative empty connection from missing or failed status', async () => {
    await expect(readRepositoryConnection('project', vi.fn().mockResolvedValue(Response.json({ connection: null })))).resolves.toBeNull();
    await expect(readRepositoryConnection('project', vi.fn().mockResolvedValue(Response.json({})))).rejects.toThrow('status could not be read');
    await expect(readRepositoryConnection('project', vi.fn().mockResolvedValue(Response.json({ error: { message: 'Status unavailable' } }, { status: 503 })))).rejects.toThrow('Status unavailable');
  });
});
