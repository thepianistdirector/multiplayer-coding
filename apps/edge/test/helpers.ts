import type { ApiContext } from '../src/api.ts';
import type { AuthEnv } from '../src/auth.ts';
import { MOCK_PLATFORM_SEED_HEX } from '../src/crypto.ts';
import { MemoryStore } from '../src/memory.ts';
import type { ExecutionManifest } from '../src/types.ts';

export function testEnv(overrides: Partial<AuthEnv> = {}): AuthEnv {
  return {
    PLATFORM_API_TOKEN: 'test-platform-token',
    ALLOWED_ORIGINS: 'https://app.example.test,http://localhost:3000',
    ENVIRONMENT: 'development',
    MOCK_PLATFORM_SEED_HEX,
    ...overrides,
  };
}

export function testCtx(overrides: { env?: AuthEnv; store?: MemoryStore } = {}): ApiContext {
  return {
    store: overrides.store ?? new MemoryStore(),
    runs: new Map(),
    env: overrides.env ?? testEnv(),
  };
}

export function platformHeaders(ownerId = 'user-1', env: AuthEnv = testEnv()): HeadersInit {
  return {
    authorization: `Bearer ${env.PLATFORM_API_TOKEN ?? ''}`,
    'x-owner-id': ownerId,
    'content-type': 'application/json',
  };
}

const PUBLIC_KEY = 'd75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a';

export async function pairTestRunner(ctx: ApiContext, ownerId: string) {
  const { handleApi } = await import('../src/api.ts');
  const started = await handleApi(
    new Request('http://edge/v1/pair/start', {
      method: 'POST',
      headers: platformHeaders(ownerId, ctx.env),
      body: JSON.stringify({ kind: 'PERSONAL' }),
    }),
    ctx,
  );
  const startBody = (await started.json()) as { code: string; pairingId: string };
  const completed = await handleApi(
    new Request('http://edge/v1/pair/complete', {
      method: 'POST',
      headers: { authorization: `Bearer ${startBody.code}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        code: startBody.code,
        publicKeyHex: PUBLIC_KEY,
        device: { os: 'macos', arch: 'aarch64', runnerVersion: '0.1.0' },
      }),
    }),
    ctx,
  );
  const pairBody = (await completed.json()) as {
    runnerId: string;
    runnerToken: string;
    credential: { ownerId: string };
  };
  return { startBody, pairBody };
}

export async function issueTestLease(
  ctx: ApiContext,
  input: {
    runnerId: string;
    runnerToken?: string;
    runId: string;
    projectId?: string;
    claim?: boolean;
  },
) {
  const { handleApi } = await import('../src/api.ts');
  const manifest = { ...sampleManifest(), projectId: input.projectId ?? sampleManifest().projectId };
  const response = await handleApi(
    new Request('http://edge/v1/leases', {
      method: 'POST',
      headers: platformHeaders('platform-test', ctx.env),
      body: JSON.stringify({
        runnerId: input.runnerId,
        pledgeId: `pledge-${input.runId}`,
        runId: input.runId,
        manifest,
      }),
    }),
    ctx,
  );
  if (!response.ok) {
    throw new Error(`failed to issue test lease: ${response.status}`);
  }
  const lease = (await response.json()) as {
    leaseId: string;
    token: string;
    manifestDigest: string;
    runId: string;
  };
  if (input.claim !== false) {
    if (!input.runnerToken) {
      throw new Error('runnerToken is required to activate a test lease');
    }
    const claimed = await handleApi(
      new Request(`http://edge/v1/leases/${lease.leaseId}/claim`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${input.runnerToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          runnerId: input.runnerId,
          token: lease.token,
          manifestDigest: lease.manifestDigest,
        }),
      }),
      ctx,
    );
    if (!claimed.ok) {
      throw new Error(`failed to activate test lease: ${claimed.status}`);
    }
  }
  return { response, lease, manifest };
}

export function sampleManifest(): ExecutionManifest {
  return {
    protocolVersion: 1,
    manifestId: '11111111-1111-4111-8111-111111111111',
    manifestVersion: 1,
    taskId: '22222222-2222-4222-8222-222222222222',
    taskRevisionId: '33333333-3333-4333-8333-333333333333',
    taskRevisionHash: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    projectId: '44444444-4444-4444-8444-444444444444',
    repository: { host: 'github.com', owner: 'multiplayer', name: 'demo' },
    baseSha: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    allowedPaths: ['.'],
    prohibitedPaths: ['.ssh'],
    requiredTests: ['simulate'],
    commandPolicy: { allowedCategories: ['SAFE_READ', 'BUILD_TEST', 'GIT_WRITE'] },
    networkPolicy: { mode: 'NO_NETWORK', allowlistedDomains: [] },
    filesystemMode: 'WORKSPACE_WRITE',
    secretRefs: [],
    maxWallClockSeconds: 3600,
    maxAttempts: 1,
    checkpointIntervalSeconds: 1800,
    expectedArtifacts: ['draft-pr'],
    authorizingUserId: 'user-1',
    acceptedPledgeId: '55555555-5555-4555-8555-555555555555',
    createdAt: '2026-01-01T00:00:00Z',
    deployAllowed: false,
    autoMerge: false,
  };
}
