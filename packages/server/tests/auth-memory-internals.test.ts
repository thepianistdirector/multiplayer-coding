import { describe, expect, it } from 'vitest';
import { defaultAdapters, hashPassword, MultiplayerApp } from '../src/app.js';

/**
 * White-box pins for in-memory auth states the contract cannot construct.
 *
 * The parameterized suites cover both backends through the contract, which is the right
 * default. It leaves a gap that a reviewer measured: the in-memory transfer retires the
 * previous holder's provider identities, and deleting that line left all 49 auth tests
 * green, because no contract sequence can attach a provider identity to an unproven
 * account in the first place (that refusal is itself pinned, several times). The Postgres
 * twin IS pinned, at SQL level, so without something here the two backends were one edit
 * apart with only one of them noticing.
 *
 * Seeding app.db directly is the only way in. That is acceptable for parity of a defence
 * whose reachable states are already covered, and not a licence to test through internals
 * generally.
 */
describe('in-memory auth internals', () => {
  it('marks outbound email sent only after the adapter confirms delivery', async () => {
    const delivered = new MultiplayerApp();
    await delivered.beginMagicLink({ email: 'delivered@example.com' });
    expect(delivered.db.emails).toHaveLength(1);
    expect(delivered.db.emails[0]?.sentAt).not.toBeNull();

    const adapters = defaultAdapters();
    const failed = new MultiplayerApp(undefined, {
      ...adapters,
      auth: {
        ...adapters.auth,
        email: {
          mode: 'mock',
          async deliver() {
            throw new Error('delivery failed');
          },
        },
      },
    });
    await failed.beginMagicLink({ email: 'failed@example.com' });
    expect(failed.db.emails).toHaveLength(1);
    expect(failed.db.emails[0]?.sentAt).toBeNull();
  });

  it('retires provider identities when an account transfers', async () => {
    const app = new MultiplayerApp();
    const at = 1_700_000_000_000;
    // A row in the state no contract call can produce: unproven address, and a GitHub
    // identity attached anyway. Migrated data and older code paths could both leave it.
    app.db.users.push({
      id: 'usr_squat',
      email: 'victim@example.com',
      username: 'squatter',
      displayName: 'Squatter',
      passwordHash: hashPassword('password123'),
      bio: 'Squatter on MULTIPLAYER',
      locale: 'en',
      isPlatformAdmin: false,
      isJamHost: false,
      createdAt: at,
      usernameClaimedAt: at,
      emailVerifiedAt: null,
    });
    app.db.oauthIdentities.push({
      id: 'oid_squat',
      userId: 'usr_squat',
      provider: 'github',
      providerUserId: 'gh-squat',
      login: 'squatter',
      createdAt: at,
    });

    await app.beginMagicLink({ email: 'victim@example.com' });
    const body = app.db.emails.at(-1)?.body ?? '';
    const token = body.split('token=')[1] ?? '';
    expect(token).toBeTruthy();
    const owner = await app.completeMagicLink({ token });
    expect(owner.user.id).toBe('usr_squat');

    // The identity is a credential, and the transfer is the one place that retires
    // credentials. Left attached, the party who was just signed out signs straight back
    // in through GitHub, because identity resolution runs before any address check.
    expect(app.db.oauthIdentities.filter((item) => item.userId === 'usr_squat')).toEqual([]);
    // And the profile text the previous holder wrote is gone with it: getPublicProfile
    // serves both fields verbatim and nothing this wave can edit them.
    const profile = await app.getPublicProfile('squatter');
    expect(profile.displayName).toBe('squatter');
    expect(profile.bio).not.toContain('Squatter');
  });

  it('retires the refresh rows the transfer orphans', async () => {
    const app = new MultiplayerApp();
    const at = 1_700_000_000_000;
    app.db.users.push({
      id: 'usr_prior',
      email: 'prior@example.com',
      username: 'prior',
      displayName: 'Prior',
      passwordHash: 'x',
      bio: 'Prior',
      locale: 'en',
      isPlatformAdmin: false,
      isJamHost: false,
      createdAt: at,
      usernameClaimedAt: at,
      emailVerifiedAt: null,
    });
    app.db.sessions.push({
      id: 'ses_prior',
      userId: 'usr_prior',
      token: 'hashed-prior',
      createdAt: at,
      expiresAt: at + 86_400_000,
      revokedAt: null,
      lastUsedAt: null,
      reauthenticatedAt: null,
      ip: null,
      userAgent: null,
    });
    app.db.refreshTokens.push({
      id: 'ref_prior',
      sessionId: 'ses_prior',
      tokenHash: 'hashed-refresh',
      createdAt: at,
      expiresAt: at + 2_592_000_000,
      consumedAt: null,
    });

    await app.beginMagicLink({ email: 'prior@example.com' });
    const token = (app.db.emails.at(-1)?.body ?? '').split('token=')[1] ?? '';
    await app.completeMagicLink({ token });

    // Postgres stamps consumed_at on these rows at the transfer. In-memory only revoked
    // the parent session, so both backends refused the old token but only one could say
    // afterwards when it stopped counting.
    const priorSession = app.db.sessions.find((row) => row.id === 'ses_prior');
    const priorRefresh = app.db.refreshTokens.find((row) => row.id === 'ref_prior');
    expect(priorSession?.revokedAt).not.toBeNull();
    expect(priorRefresh?.consumedAt).not.toBeNull();
  });
});
