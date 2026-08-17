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
