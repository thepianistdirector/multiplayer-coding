import { isDomainError } from '@multiplayer/domain';
import { createClerkClient } from '@clerk/backend';
import { clerkVerifiedIdentity, type AppContract, type User } from '@multiplayer/server';
import { clerkFrontendApiHost } from './security-headers';

/*
 * MCP clients (Claude Code, Codex and others) sign in with standard MCP authorization: the MCP
 * endpoint names Clerk as its authorization server, the client registers itself and runs the
 * PKCE code flow there, and every MCP request carries the resulting Clerk OAuth access token.
 */

export interface ClerkOAuthGateway {
  /**
   * The Clerk user behind a valid, unrevoked, unexpired OAuth access token, or null when Clerk
   * rejects it. Throws when Clerk cannot be reached, so the caller answers 503, not 401.
   */
  verifyAccessToken(token: string): Promise<{ userId: string; scopes: string[]; audiences: string[] } | null>;
  getUser(userId: string): Promise<unknown>;
}

export function configuredClerkOAuthGateway(env: NodeJS.Dict<string> = process.env): ClerkOAuthGateway {
  const secretKey = env.CLERK_SECRET_KEY ?? '';
  if (!secretKey) throw new Error('AUTH_MODE=clerk requires CLERK_SECRET_KEY');
  const client = createClerkClient({ secretKey });
  return {
    async verifyAccessToken(token) {
      // Clerk's Backend API checks signature, issuer, expiry and revocation.
      let data: Awaited<ReturnType<typeof client.idPOAuthAccessToken.verify>>;
      try {
        data = await client.idPOAuthAccessToken.verify(token);
      } catch (error) {
        const status = (error as { status?: unknown }).status;
        // 429 is Clerk throttling us, not a bad token: let it surface as 503.
        if ((typeof status === 'number' && status >= 400 && status < 500 && status !== 429) || (error as Error).name === 'TokenVerificationError') {
          return null;
        }
        throw error;
      }
      if (data.revoked || data.expired || !data.subject) return null;
      return { userId: data.subject, scopes: data.scopes ?? [], audiences: data.aud ?? [] };
    },
    async getUser(userId) {
      const user = await client.users.getUser(userId);
      return user.raw ?? user;
    },
  };
}

/** The account the token speaks for needs its verified email, which the email scope grants. */
const REQUIRED_SCOPE = 'email';

export async function resolveClerkBearerActor(
  request: Request,
  app: AppContract,
  gateway?: ClerkOAuthGateway,
): Promise<User | null> {
  const match = /^Bearer ([^\s]+)$/.exec(request.headers.get('authorization') ?? '');
  if (!match) return null;
  const clerk = gateway ?? configuredClerkOAuthGateway();
  const verified = await clerk.verifyAccessToken(match[1]!);
  if (!verified || !verified.scopes.includes(REQUIRED_SCOPE)) return null;
  // RFC 8707: a token bound to an audience must be bound to this MCP endpoint. Clients that send no
  // resource get a token without one; the Clerk instance issues tokens for no other resource.
  if (verified.audiences.length > 0 && !verified.audiences.includes(mcpResource(request))) return null;
  try {
    const identity = clerkVerifiedIdentity(await clerk.getUser(verified.userId));
    if (identity.subject !== verified.userId) return null;
    return await app.resolveSupabaseActor(identity);
  } catch (error) {
    if (isDomainError(error) && error.code === 'UNAUTHORIZED') return null;
    throw error;
  }
}

function appOrigin(request: Request, env: NodeJS.Dict<string>): string {
  try {
    return new URL(env.NEXT_PUBLIC_APP_URL ?? request.url).origin;
  } catch {
    return new URL(request.url).origin;
  }
}

function mcpResource(request: Request, env: NodeJS.Dict<string> = process.env): string {
  return `${appOrigin(request, env)}/api/mcp`;
}

/** RFC 9728 protected resource metadata for the MCP endpoint. */
export function protectedResourceMetadata(request: Request, env: NodeJS.Dict<string> = process.env): Response {
  const host = env.AUTH_MODE === 'clerk' ? clerkFrontendApiHost(env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY) : null;
  if (!host) return Response.json({ error: 'not_found' }, { status: 404 });
  return Response.json(
    {
      resource: mcpResource(request, env),
      authorization_servers: [`https://${host}`],
      scopes_supported: ['openid', 'profile', 'email'],
      bearer_methods_supported: ['header'],
      resource_name: 'Tanduna',
    },
    { headers: { 'Cache-Control': 'public, max-age=300', 'Access-Control-Allow-Origin': '*' } },
  );
}

/** The 401 challenge that points MCP clients at the metadata above. */
export function mcpAuthChallenge(request: Request, env: NodeJS.Dict<string> = process.env): string {
  if (env.AUTH_MODE !== 'clerk') return 'Bearer realm="Tanduna MCP"';
  const origin = appOrigin(request, env);
  return `Bearer realm="Tanduna MCP", resource_metadata="${origin}/.well-known/oauth-protected-resource/api/mcp", scope="openid profile email"`;
}
