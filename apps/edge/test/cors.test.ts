import { describe, expect, it } from 'vitest';
import { handleApi } from '../src/api.ts';
import { platformHeaders, testCtx } from './helpers.ts';

describe('CORS allowlist', () => {
  it('echoes access-control-allow-origin for an allowed origin', async () => {
    const response = await handleApi(
      new Request('http://edge/v1/pair/start', {
        method: 'POST',
        headers: {
          ...platformHeaders(),
          origin: 'https://app.example.test',
        },
        body: JSON.stringify({ kind: 'PERSONAL' }),
      }),
      testCtx(),
    );
    expect(response.headers.get('access-control-allow-origin')).toBe('https://app.example.test');
  });

  it('omits CORS headers for a foreign origin', async () => {
    const response = await handleApi(
      new Request('http://edge/v1/pair/start', {
        method: 'POST',
        headers: {
          ...platformHeaders(),
          origin: 'https://evil.example',
        },
        body: JSON.stringify({ kind: 'PERSONAL' }),
      }),
      testCtx(),
    );
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
    expect(response.headers.get('access-control-allow-methods')).toBeNull();
  });

  it('omits CORS headers on OPTIONS when the origin is not allowlisted', async () => {
    const response = await handleApi(
      new Request('http://edge/v1/leases', {
        method: 'OPTIONS',
        headers: { origin: 'https://evil.example' },
      }),
      testCtx(),
    );
    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('returns CORS headers on OPTIONS for an allowlisted origin', async () => {
    const response = await handleApi(
      new Request('http://edge/v1/leases', {
        method: 'OPTIONS',
        headers: { origin: 'http://localhost:3000' },
      }),
      testCtx(),
    );
    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-origin')).toBe('http://localhost:3000');
  });
});
