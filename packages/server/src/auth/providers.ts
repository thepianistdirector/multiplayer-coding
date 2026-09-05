import { DomainError } from '@multiplayer/domain';
import { OAUTH_PROVIDER_EXCHANGE_TIMEOUT_MS } from './constants.js';

export interface GitHubOAuthIdentity {
  provider: 'github';
  providerUserId: string;
  login: string;
  email: string | null;
  displayName: string;
}

export interface GitHubOAuthProvider {
  readonly mode: 'mock' | 'live';
  authorizeUrl(input: { state: string; redirectUri: string; codeChallenge: string }): string;
  /** Exchange the authorization code. Throws DomainError('UNAUTHORIZED') on any provider failure. */
  exchangeCode(input: {
    code: string;
    redirectUri: string;
    codeVerifier: string;
    signal: AbortSignal;
  }): Promise<GitHubOAuthIdentity>;
}

export async function exchangeGitHubCodeWithDeadline(
  provider: GitHubOAuthProvider,
  input: Omit<Parameters<GitHubOAuthProvider['exchangeCode']>[0], 'signal'>,
): Promise<GitHubOAuthIdentity> {
  const controller = new AbortController();
  let rejectDeadline!: (reason: DomainError) => void;
  const deadline = new Promise<never>((_resolve, reject) => {
    rejectDeadline = reject;
  });
  const onAbort = () => rejectDeadline(new DomainError('UNAUTHORIZED', 'Unauthorized'));
  controller.signal.addEventListener('abort', onAbort, { once: true });
  const expiresAt = Date.now() + OAUTH_PROVIDER_EXCHANGE_TIMEOUT_MS;
  const timeout = setTimeout(() => controller.abort(), OAUTH_PROVIDER_EXCHANGE_TIMEOUT_MS);
  try {
    const identity = await Promise.race([
      provider.exchangeCode({ ...input, signal: controller.signal }),
      deadline,
    ]);
    // A delayed event loop can deliver a completed fetch after its timer should
    // have fired. Never accept that late result as authority under an expired lease.
    if (Date.now() >= expiresAt) {
      controller.abort();
      throw new DomainError('UNAUTHORIZED', 'Unauthorized');
    }
    return identity;
  } finally {
    clearTimeout(timeout);
    controller.signal.removeEventListener('abort', onAbort);
  }
}

function isSafeProviderText(value: string, maxLength: number): boolean {
  // eslint-disable-next-line no-control-regex
  return value.length > 0 && value.length <= maxLength && !/[\u0000-\u001f\u007f]/.test(value);
}

/** Canonicalizes the only provider fields that may cross the durable OAuth boundary. */
export function normalizeGitHubOAuthIdentity(identity: GitHubOAuthIdentity): GitHubOAuthIdentity {
  const providerUserId = identity.providerUserId.trim();
  const login = identity.login.trim();
  const displayName = identity.displayName.trim() || login;
  if (
    identity.provider !== 'github' ||
    !isSafeProviderText(providerUserId, 255) ||
    !isSafeProviderText(login, 255) ||
    !isSafeProviderText(displayName, 255)
  ) {
    throw new DomainError('UNAUTHORIZED', 'Unauthorized');
  }
  return {
    provider: 'github',
    providerUserId,
    login,
    email: identity.email,
    displayName,
  };
}

export interface OutgoingEmail {
  toAddress: string;
  subject: string;
  body: string;
}

export interface EmailAdapter {
  readonly mode: 'mock' | 'live';
  deliver(email: OutgoingEmail): Promise<void>;
}

export function createMockGitHubOAuthProvider(): GitHubOAuthProvider {
  return {
    mode: 'mock',
    authorizeUrl(input) {
      const params = new URLSearchParams({
        state: input.state,
        redirect_uri: input.redirectUri,
        code_challenge: input.codeChallenge,
        code_challenge_method: 'S256',
      });
      return `https://github.mock.invalid/login/oauth/authorize?${params.toString()}`;
    },
    async exchangeCode(input) {
      if (input.signal.aborted) throw new DomainError('UNAUTHORIZED', 'Unauthorized');
      if (!input.codeVerifier) {
        throw new DomainError('UNAUTHORIZED', 'Unauthorized');
      }
      // mock-code:<login>:as:<email> — same identity, a different reported address.
      // Added because the grammar derived the address from the login, so there was no
      // way to exercise "the provider now reports something else" for an account that
      // already holds a real address. That is the case address adoption must refuse,
      // and it was untestable rather than passing.
      const rebound = /^mock-code:([^:]+):as:(.+)$/.exec(input.code);
      if (rebound?.[1] && rebound[2]) {
        const login = rebound[1];
        return {
          provider: 'github',
          providerUserId: `gh-mock-${login}`,
          login,
          email: rebound[2],
          displayName: login,
        };
      }
      const noEmail = /^mock-code:([^:]+):noemail$/.exec(input.code);
      if (noEmail?.[1]) {
        const login = noEmail[1];
        return {
          provider: 'github',
          providerUserId: `gh-mock-${login}`,
          login,
          email: null,
          displayName: login,
        };
      }
      const matched = /^mock-code:([^:]+)$/.exec(input.code);
      if (!matched?.[1]) {
        throw new DomainError('UNAUTHORIZED', 'Unauthorized');
      }
      const login = matched[1];
      return {
        provider: 'github',
        providerUserId: `gh-mock-${login}`,
        login,
        email: `${login}@users.github.mock.invalid`,
        displayName: login,
      };
    },
  };
}

export interface LiveGitHubOAuthConfig {
  clientId: string;
  clientSecret: string;
}

function readAccessToken(value: unknown): string | null {
  if (typeof value !== 'object' || value === null) return null;
  if (!('access_token' in value)) return null;
  const token = value.access_token;
  return typeof token === 'string' && token.length > 0 ? token : null;
}

function readGitHubUser(value: unknown): GitHubOAuthIdentity | null {
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.id !== 'number' && typeof record.id !== 'string') return null;
  if (typeof record.login !== 'string' || record.login.length === 0) return null;
  const name = typeof record.name === 'string' && record.name.length > 0 ? record.name : record.login;
  return {
    provider: 'github',
    providerUserId: String(record.id),
    login: record.login,
    // The profile email carries no verification flag; email is resolved
    // exclusively from /user/emails (verified entries only).
    email: null,
    displayName: name,
  };
}

function pickGitHubEmail(value: unknown): string | null {
  if (!Array.isArray(value)) return null;
  const emails: Array<{ email: string; primary: boolean; verified: boolean }> = [];
  for (const item of value) {
    if (typeof item !== 'object' || item === null) continue;
    const record = item as Record<string, unknown>;
    if (typeof record.email !== 'string' || record.email.length === 0) continue;
    emails.push({
      email: record.email,
      primary: record.primary === true,
      verified: record.verified === true,
    });
  }
  const primaryVerified = emails.find((item) => item.primary && item.verified);
  if (primaryVerified) return primaryVerified.email;
  const verified = emails.find((item) => item.verified);
  return verified?.email ?? null;
}

export function createLiveGitHubOAuthProvider(config: LiveGitHubOAuthConfig): GitHubOAuthProvider {
  if (!config.clientId || !config.clientSecret) {
    throw new Error('GitHub OAuth clientId and clientSecret are required');
  }
  const clientId = config.clientId;
  const clientSecret = config.clientSecret;
  return {
    mode: 'live',
    authorizeUrl(input) {
      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: input.redirectUri,
        state: input.state,
        scope: 'read:user user:email',
        code_challenge: input.codeChallenge,
        code_challenge_method: 'S256',
      });
      return `https://github.com/login/oauth/authorize?${params.toString()}`;
    },
    async exchangeCode(input) {
      let tokenRes: Response;
      try {
        tokenRes = await fetch('https://github.com/login/oauth/access_token', {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            client_id: clientId,
            client_secret: clientSecret,
            code: input.code,
            redirect_uri: input.redirectUri,
            code_verifier: input.codeVerifier,
          }),
          signal: input.signal,
        });
      } catch {
        throw new DomainError('UNAUTHORIZED', 'Unauthorized');
      }
      if (!tokenRes.ok) throw new DomainError('UNAUTHORIZED', 'Unauthorized');
      let tokenJson: unknown;
      try {
        tokenJson = await tokenRes.json();
      } catch {
        throw new DomainError('UNAUTHORIZED', 'Unauthorized');
      }
      const accessToken = readAccessToken(tokenJson);
      if (!accessToken) throw new DomainError('UNAUTHORIZED', 'Unauthorized');

      const headers = {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${accessToken}`,
      };
      let userRes: Response;
      try {
        userRes = await fetch('https://api.github.com/user', { headers, signal: input.signal });
      } catch {
        throw new DomainError('UNAUTHORIZED', 'Unauthorized');
      }
      if (!userRes.ok) throw new DomainError('UNAUTHORIZED', 'Unauthorized');
      let userJson: unknown;
      try {
        userJson = await userRes.json();
      } catch {
        throw new DomainError('UNAUTHORIZED', 'Unauthorized');
      }
      const identity = readGitHubUser(userJson);
      if (!identity) throw new DomainError('UNAUTHORIZED', 'Unauthorized');
      try {
        const emailsRes = await fetch('https://api.github.com/user/emails', {
          headers,
          signal: input.signal,
        });
        if (emailsRes.ok) {
          identity.email = pickGitHubEmail(await emailsRes.json());
        }
      } catch {
        if (input.signal.aborted) throw new DomainError('UNAUTHORIZED', 'Unauthorized');
        // Keep a null email: the app then creates a placeholder-email user and
        // never links by email, which fails safe for account linking.
      }
      return identity;
    },
  };
}

export function createMockEmailAdapter(): EmailAdapter {
  return {
    mode: 'mock',
    async deliver() {
      return;
    },
  };
}
