import { describe, expect, it, vi } from 'vitest';
import { MultiplayerApp } from '@multiplayer/server';
import {
  mcpAuthChallenge,
  protectedResourceMetadata,
  resolveClerkBearerActor,
  type ClerkOAuthGateway,
} from '../lib/clerk-mcp';

const userId = 'user_2NNEqL2nrIRdJ194ndJqAHwEfxC';
const clerkUser = {
  id: userId,
  primary_email_address_id: 'idn_primary',
  email_addresses: [{ id: 'idn_primary', email_address: 'builder@example.com', verification: { status: 'verified' } }],
  first_name: 'Example',
};
const env = {
  AUTH_MODE: 'clerk',
  NEXT_PUBLIC_APP_URL: 'https://tanduna.example',
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: `pk_live_${Buffer.from('clerk.tanduna.example$').toString('base64')}`,
};

function gateway(
  scopes = ['openid', 'profile', 'email'],
  overrides: Partial<ClerkOAuthGateway> = {},
  audiences: string[] = [],
): ClerkOAuthGateway {
  return {
    verifyAccessToken: vi.fn(async (token: string) => (token === 'oat_good' ? { userId, scopes, audiences } : null)),
    getUser: vi.fn(async () => clerkUser),
    ...overrides,
  };
}

function mcpRequest(token?: string): Request {
  return new Request('https://tanduna.example/api/mcp', {
    method: 'POST',
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
}

describe('MCP over Clerk OAuth', () => {
  it('acts as the Clerk user behind a valid access token, without minting a web session', async () => {
    const app = new MultiplayerApp();
    const actor = await resolveClerkBearerActor(mcpRequest('oat_good'), app, gateway());
    expect(actor).toMatchObject({ id: `usr_clerk_${userId}`, email: 'builder@example.com' });
    expect(app.db.sessions).toHaveLength(0);
  });

  it('refuses a missing, invalid or email-less token', async () => {
    const app = new MultiplayerApp();
    await expect(resolveClerkBearerActor(mcpRequest(), app, gateway())).resolves.toBeNull();
    await expect(resolveClerkBearerActor(mcpRequest('oat_forged'), app, gateway())).resolves.toBeNull();
    await expect(resolveClerkBearerActor(mcpRequest('oat_good'), app, gateway(['openid']))).resolves.toBeNull();
    expect(app.db.users).toHaveLength(0);
  });

  it('accepts a token bound to this MCP endpoint and refuses one bound elsewhere', async () => {
    const app = new MultiplayerApp();
    const here = `${new URL(mcpRequest().url).origin}/api/mcp`;
    await expect(resolveClerkBearerActor(mcpRequest('oat_good'), app, gateway(undefined, {}, [here]))).resolves.not.toBeNull();
    await expect(
      resolveClerkBearerActor(mcpRequest('oat_good'), app, gateway(undefined, {}, ['https://other.example/api'])),
    ).resolves.toBeNull();
  });

  it('reports an unreachable Clerk as a failure, not as a wrong token', async () => {
    const app = new MultiplayerApp();
    const failing = gateway(undefined, {
      verifyAccessToken: vi.fn(async () => {
        throw new Error('Clerk unreachable');
      }),
    });
    await expect(resolveClerkBearerActor(mcpRequest('oat_good'), app, failing)).rejects.toThrow('Clerk unreachable');
  });

  it('refuses a token whose user has no verified primary address', async () => {
    const app = new MultiplayerApp();
    const unverified = gateway(undefined, {
      getUser: vi.fn(async () => ({
        ...clerkUser,
        email_addresses: [{ id: 'idn_primary', email_address: 'builder@example.com', verification: { status: 'unverified' } }],
      })),
    });
    await expect(resolveClerkBearerActor(mcpRequest('oat_good'), app, unverified)).resolves.toBeNull();
  });

  it('points MCP clients at Clerk through protected resource metadata', async () => {
    const response = protectedResourceMetadata(new Request('https://tanduna.example/.well-known/oauth-protected-resource/api/mcp'), env);
    await expect(response.json()).resolves.toMatchObject({
      resource: 'https://tanduna.example/api/mcp',
      authorization_servers: ['https://clerk.tanduna.example'],
    });
    expect(mcpAuthChallenge(mcpRequest(), env)).toContain(
      'resource_metadata="https://tanduna.example/.well-known/oauth-protected-resource/api/mcp"',
    );
    expect(protectedResourceMetadata(new Request('https://tanduna.example/x'), { ...env, AUTH_MODE: 'supabase' }).status).toBe(404);
    expect(mcpAuthChallenge(mcpRequest(), { ...env, AUTH_MODE: 'supabase' })).toBe('Bearer realm="Tanduna MCP"');
  });
});
