import { describe, expect, it } from 'vitest';
import type { AppContract } from '../src/contract.js';
import { withActor, type Pool } from '../src/pg/client.js';
import { clerkIdentity } from './helpers/clerk.js';
import { createTestApp, ownerTestPool } from './helpers/test-app.js';

/**
 * Sign-in rules reachable through the public contract with no database
 * credentials. Each one is a defect a review found in an earlier version.
 */
describe('auth hardening', () => {
  it('maps idle transaction timeout as retryable contention without hiding privilege failures', async () => {
    const client = {
      async query() {
        return { rows: [], rowCount: 0 };
      },
      release() {},
    };
    const pool = { async connect() { return client; } } as unknown as Pool;
    await expect(
      withActor(pool, null, async () => {
        throw Object.assign(new Error('idle timeout'), { code: '25P03' });
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT', message: 'Please try again' });
    await expect(
      withActor(pool, null, async () => {
        throw Object.assign(new Error('privilege denied'), { code: '42501' });
      }),
    ).rejects.toMatchObject({ code: '42501', message: 'privilege denied' });
  });

  it('refuses to sign up a synthetic provider address', async () => {
    const app = await createTestApp();
    // Accounts the former GitHub sign-in created without an email still hold these.
    await expect(
      app.createLocalUser({
        email: 'gh-gh-mock-ghosty@placeholder.invalid',
        username: 'squatter',
        displayName: 'Squatter',
        password: 'password123',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_STATE' });
  });

  it('reports platform flags as false for accounts a Clerk sign-in creates', async () => {
    const app = await createTestApp();
    const signedIn = await app.completeClerkSignIn({ identity: clerkIdentity('flagparity') });
    expect(signedIn.user.isPlatformAdmin).toBe(false);
    expect(signedIn.user.isJamHost).toBe(false);
  });

  it('treats case and padding variants of an email as one account', async () => {
    const app = await createTestApp();
    const created = await app.createLocalUser({
      email: 'Casey@Local.test',
      username: 'caseyone',
      displayName: 'Casey',
      password: 'password123',
    });
    // Stored canonically, so a case variant is the same account, not a second.
    expect(created.email).toBe('casey@local.test');
    await expect(
      app.createLocalUser({
        email: 'CASEY@local.test',
        username: 'caseytwo',
        displayName: 'Casey Two',
        password: 'password123',
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    // A Clerk sign-in with a variant finds that account and is refused, not given a second one.
    await expect(
      app.completeClerkSignIn({
        identity: clerkIdentity('casey', { email: '  cASEy@LOCAL.TEST  ' }),
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('reports onboarding state through sessionUser', async () => {
    const app = await createTestApp();
    const signedIn = await app.completeClerkSignIn({ identity: clerkIdentity('onboarder') });
    // The onboarding gate reads this off sessionUser(); when the session read
    // path dropped the column, every user looked unclaimed forever.
    const before = await app.sessionUser(signedIn.token);
    expect(before?.usernameClaimedAt ?? null).toBeNull();
    await app.claimUsername(signedIn.token, 'onboarder');
    const after = await app.sessionUser(signedIn.token);
    expect(after?.usernameClaimedAt).toEqual(expect.any(Number));
    expect(after?.username).toBe('onboarder');
  });

  it('grants the personal plan on a first Clerk sign-in', async () => {
    const app = await createTestApp();
    const signedIn = await app.completeClerkSignIn({ identity: clerkIdentity('granted') });
    const entitlements = await app.userEntitlements(signedIn.user.id);
    expect(entitlements.grants.some((grant) => grant.source === 'personal_plan')).toBe(true);
  });

  it('signs in with the same mixed-case address it was registered with', async () => {
    const app = await createTestApp();
    // Canonicalizing stored addresses to lowercase (fix round 3) left the
    // password lookups exact-match, so the very string a user registered with
    // was rejected at sign-in. Hardening must not break the legitimate path.
    await app.createLocalUser({
      email: '  Casey@Local.Test ',
      username: 'casey',
      displayName: 'Casey',
      password: 'password123',
    });
    const exact = await app.signIn('  Casey@Local.Test ', 'password123');
    expect((await app.sessionUser(exact.token))?.email).toBe('casey@local.test');
    const canonical = await app.signIn('casey@local.test', 'password123');
    expect((await app.sessionUser(canonical.token))?.id).toBe(
      (await app.sessionUser(exact.token))?.id,
    );
  });

  it('reports the username claim on every session-bearing result', async () => {
    const app = await createTestApp();
    const created = await app.createLocalUser({
      email: 'claimed@local.test',
      username: 'claimed',
      displayName: 'Claimed',
      password: 'password123',
    });
    const signedIn = await app.signIn('claimed@local.test', 'password123');
    // signIn().user is the most common auth read path; the onboarding gate reads
    // usernameClaimedAt from it, and a null there sends a claimed user back
    // through onboarding forever.
    expect(signedIn.user.usernameClaimedAt).toBe(created.usernameClaimedAt);
    expect(signedIn.user.usernameClaimedAt).not.toBeNull();
    const refreshed = await app.refreshSession(signedIn.refreshToken);
    expect(refreshed.user.usernameClaimedAt).toBe(created.usernameClaimedAt);
    expect((await app.sessionUser(refreshed.token))?.usernameClaimedAt).toBe(
      created.usernameClaimedAt,
    );
  });

  it('refuses unstorable addresses instead of leaking a driver error', async () => {
    const app = await createTestApp();
    // A NUL byte reached Postgres as invalid UTF-8 and surfaced a raw 22021 to the caller.
    for (const email of ['nul@local.test\u0000', 'crlf@local.test\r\nBcc: evil@x.test']) {
      await expect(
        app.createLocalUser({
          email,
          username: 'nuluser',
          displayName: 'Nul',
          password: 'password123',
        }),
      ).rejects.toMatchObject({ code: 'INVALID_STATE' });
      await expect(
        app.completeClerkSignIn({ identity: clerkIdentity('nuluser', { email }) }),
      ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    }
  });

  it('reports mailbox proof on every result that returns a user', async () => {
    const app = await createTestApp();
    const completed = await app.completeClerkSignIn({ identity: clerkIdentity('proofy') });
    // Callers that trust the contract return instead of re-reading sessionUser must
    // not see a just-verified account as unproven. Postgres reads these rows through
    // different column lists, and dropping the column from any one of them
    // reintroduces the parity bug that already burned usernameClaimedAt once.
    expect(typeof completed.user.emailVerifiedAt).toBe('number');
    const claimed = await app.claimUsername(completed.token, 'proofy');
    expect(typeof claimed.emailVerifiedAt).toBe('number');
    expect(typeof (await app.sessionUser(completed.token))?.emailVerifiedAt).toBe('number');
    const refreshed = await app.refreshSession(completed.refreshToken);
    expect(typeof refreshed.user.emailVerifiedAt).toBe('number');
  });

  it('refuses to mint a platform administrator through signup', async () => {
    const app = await createTestApp();
    // Signup is public and unauthenticated. It used to take isPlatformAdmin on its
    // input, so a route spreading a request body into it would have honoured
    // `{"isPlatformAdmin": true}` from a stranger — self-service platform admin,
    // with no existing account needed.
    const created = await app.createLocalUser({
      email: 'escalate@example.com',
      username: 'escalate',
      displayName: 'Escalate',
      password: 'password123',
      ...({ isPlatformAdmin: true, isJamHost: true } as unknown as Record<string, never>),
    });
    expect(created.isPlatformAdmin).toBe(false);
    expect(created.isJamHost).toBe(false);
    const signedIn = await app.signIn('escalate@example.com', 'password123');
    expect((await app.sessionUser(signedIn.token))?.isPlatformAdmin).toBe(false);

    // Round 9 first moved the privilege fields to a createSeedUser method on
    // AppContract, which only relocated the door: every route handler is given an
    // AppContract, and a reviewer minted an administrator through it in one call.
    // Seeding now lives on a separate TrustedSeeding interface, so the restriction
    // is compiler-enforced rather than requested by a comment. Asserted at runtime
    // too, because a type-only guarantee disappears the moment somebody widens a
    // signature or casts.
    const asContract = app as unknown as Record<string, unknown>;
    const seeding = asContract['createSeedUser'];
    expect(typeof seeding === 'function').toBe(true);
    const contractSurface: AppContract = app;
    expect(contractSurface.createLocalUser).toBeTypeOf('function');
    // The absence is a type-level property and belongs in a type-level assertion. What
    // I wrote in round 10 — `'createSeedUser' in ({} as AppContract)` — tested an empty
    // object literal at runtime and was therefore false no matter what the interface
    // declared; a reviewer caught that it would have passed with the method still on
    // AppContract. The line below fails to COMPILE if the method is ever added back,
    // which is the only place that regression can be caught.
    const contractHasNoSeeding: 'createSeedUser' extends keyof AppContract ? never : true = true;
    expect(contractHasNoSeeding).toBe(true);
  });

  it('still retires a parked profile written under the former product name', async () => {
    // Accounts the former sign-in transferred are left with an unclaimed handle and, for
    // rows parked before the rename, "<handle> on MULTIPLAYER". The claim must still treat
    // that bio as the default.
    const app = await createTestApp();
    const created = await app.createLocalUser({
      email: 'legacy@example.com',
      username: 'oldhandle',
      displayName: 'Squatter',
      password: 'password123',
    });
    await ownerTestPool()!.query(
      `UPDATE users SET display_name = username, bio = 'oldhandle on MULTIPLAYER',
              username_claimed_at = NULL
        WHERE id = $1`,
      [created.id],
    );
    expect((await app.getPublicProfile('oldhandle')).bio).toBe('oldhandle on MULTIPLAYER');

    const signedIn = await app.signIn('legacy@example.com', 'password123');
    const claimed = await app.claimUsername(signedIn.token, 'renamed');
    expect(claimed.displayName).toBe('renamed');
    expect(claimed.bio).toBe('renamed on Tanduna');
  });

  it('reports mailbox proof as null on a fresh signup', async () => {
    const app = await createTestApp();
    const created = await app.createLocalUser({
      email: 'freshshape@example.com',
      username: 'freshshape',
      displayName: 'Fresh',
      password: 'password123',
    });
    // Explicitly null, not absent. Postgres omitted the field while in-memory
    // returned null, so `'emailVerifiedAt' in user` and JSON round-trips differed by
    // backend for a field the auth model branches on.
    expect(created.emailVerifiedAt).toBeNull();
    expect(Object.prototype.hasOwnProperty.call(created, 'emailVerifiedAt')).toBe(true);
    const signedIn = await app.signIn('freshshape@example.com', 'password123');
    expect(signedIn.user.emailVerifiedAt).toBeNull();
    expect((await app.sessionUser(signedIn.token))?.emailVerifiedAt).toBeNull();
  });

  it('never hands a password hash back through the contract', async () => {
    const app = await createTestApp();
    const created = await app.createLocalUser({
      email: 'nohash@example.com',
      username: 'nohash',
      displayName: 'No Hash',
      password: 'password123',
    });
    const signedIn = await app.signIn('nohash@example.com', 'password123');
    const viewed = await app.sessionUser(signedIn.token);
    const refreshed = await app.refreshSession(signedIn.refreshToken);
    const viaClerk = await app.completeClerkSignIn({ identity: clerkIdentity('hashfree') });
    const claimed = await app.claimUsername(viaClerk.token, 'hashfree');
    // The field used to be required on User, so each of these carried a credential.
    // One route serializing a user would have published every hash it touched.
    for (const user of [created, signedIn.user, viewed, refreshed.user, viaClerk.user, claimed]) {
      expect(user).toBeTruthy();
      expect(Object.prototype.hasOwnProperty.call(user, 'passwordHash')).toBe(false);
      expect(JSON.stringify(user)).not.toContain('scrypt');
    }
    // Still the right account, and the credential still works.
    expect(viewed?.id).toBe(created.id);
    await expect(app.signIn('nohash@example.com', 'password123')).resolves.toBeTruthy();
  });

  it('hands out a copy of the account, not the row it keeps', async () => {
    const app = await createTestApp();
    const signedIn = await app.completeClerkSignIn({ identity: clerkIdentity('copyheld') });
    const held = await app.sessionUser(signedIn.token);
    const refreshed = await app.refreshSession(signedIn.refreshToken);
    for (const user of [signedIn.user, held, refreshed.user]) {
      expect(Object.prototype.hasOwnProperty.call(user, 'passwordHash')).toBe(false);
    }
    // Captured as a string, deliberately: two live objects move together, so comparing
    // them holds whether or not either is a copy.
    const before = held?.username ?? '';
    expect(before).toMatch(/^pending-/);
    const claimed = await app.claimUsername(refreshed.token, 'copyheldrenamed');
    expect(claimed.username).toBe('copyheldrenamed');
    expect(Object.prototype.hasOwnProperty.call(claimed, 'passwordHash')).toBe(false);
    // An object already returned must not change underneath its holder.
    for (const user of [signedIn.user, held, refreshed.user]) {
      expect(user?.username).toBe(before);
    }
    expect((await app.sessionUser(refreshed.token))?.username).toBe('copyheldrenamed');
  });
});
