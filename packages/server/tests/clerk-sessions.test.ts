import { describe, expect, it } from 'vitest';
import { clerkAppUserId } from '../src/auth/clerk-provider.js';
import { createTestApp } from './helpers/test-app.js';

/*
 * Clerk only proves who the person is. The app keeps its own session (mp_session) and links each one
 * to the Clerk session that produced it, so a Clerk sign-out, revocation or account deletion ends
 * exactly the app sessions it backed.
 */

const subject = 'user_2NNEqL2nrIRdJ194ndJqAHwEfxC';

function identity(externalSessionId: string, overrides: Record<string, unknown> = {}) {
  return {
    subject,
    email: 'clerk-member@example.com',
    displayName: 'Clerk Member',
    source: 'github' as const,
    verifiedAt: Date.now() - 1000,
    externalSessionId,
    ...overrides,
  };
}

describe('Clerk identities', () => {
  it('keeps the Clerk user id exactly, case included', () => {
    expect(clerkAppUserId(subject)).toBe(`usr_clerk_${subject}`);
    expect(clerkAppUserId(subject)).not.toBe(clerkAppUserId(subject.toLowerCase()));
  });

  it('rejects anything that is not a Clerk user id', () => {
    for (const bad of ['', 'user_', 'usr_abc', 'user_abc/def', `user_${'a'.repeat(65)}`, ' user_abc']) {
      expect(() => clerkAppUserId(bad)).toThrow('Clerk user identity is invalid');
    }
  });
});

describe('Clerk-backed app sessions', () => {
  it('creates an unclaimed account with a lowercase pending username', async () => {
    const app = await createTestApp();
    const signed = await app.completeClerkSignIn({ identity: identity('sess_one') });
    expect(signed.user.id).toBe(`usr_clerk_${subject}`);
    expect(signed.user.username).toMatch(/^pending-[a-z0-9]{12}$/);
    expect(signed.isNewUser).toBe(true);
    expect(signed.redirectTo).toBe('/auth/onboarding');
  });

  it('a returning sign-in reuses the account and leaves earlier sessions usable', async () => {
    const app = await createTestApp();
    const verifiedAt = Date.parse('2026-09-05T12:00:00.000Z');
    const first = await app.completeClerkSignIn({ identity: identity('sess_one', { verifiedAt }) });
    const second = await app.completeClerkSignIn({ identity: identity('sess_two', { verifiedAt }) });
    expect(first.user).toMatchObject({ email: 'clerk-member@example.com', usernameClaimedAt: null });
    // Postgres dates the proof with its own clock (migration 0026); the file backend keeps Clerk's time.
    expect(first.user.emailVerifiedAt).toBe(first.user.createdAt);
    expect(second.user.emailVerifiedAt).toBe(first.user.emailVerifiedAt);
    expect(second.user.id).toBe(first.user.id);
    expect(second.isNewUser).toBe(false);
    await expect(app.sessionUser(first.token)).resolves.toMatchObject({ id: first.user.id });
    await expect(app.refreshSession(first.refreshToken)).resolves.toMatchObject({ user: { id: first.user.id } });
    await expect(app.sessionUser(second.token)).resolves.toMatchObject({ id: first.user.id });
  });

  it('refuses an identity without a verified email and leaves earlier sessions usable', async () => {
    const app = await createTestApp();
    const first = await app.completeClerkSignIn({ identity: identity('sess_one') });
    await expect(
      app.completeClerkSignIn({ identity: identity('sess_two', { verifiedAt: Number.NaN }) }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await expect(app.sessionUser(first.token)).resolves.toMatchObject({ id: first.user.id });
    await expect(app.refreshSession(first.refreshToken)).resolves.toMatchObject({ user: { id: first.user.id } });
  });

  it('a Clerk session revocation ends only the app sessions it backed, once', async () => {
    const app = await createTestApp();
    const one = await app.completeClerkSignIn({ identity: identity('sess_one') });
    const two = await app.completeClerkSignIn({ identity: identity('sess_two') });
    const refreshed = await app.refreshSession(one.refreshToken);

    await expect(app.revokeExternalSessions({ provider: 'clerk', externalSessionId: 'sess_one' })).resolves.toBe(1);
    await expect(app.sessionUser(refreshed.token)).resolves.toBeNull();
    await expect(app.refreshSession(refreshed.refreshToken)).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await expect(app.sessionUser(two.token)).resolves.toMatchObject({ id: two.user.id });

    await expect(app.revokeExternalSessions({ provider: 'clerk', externalSessionId: 'sess_one' })).resolves.toBe(0);
    await expect(app.revokeExternalSessions({ provider: 'clerk', externalSessionId: 'sess_unknown' })).resolves.toBe(0);
  });

  it('a Clerk user deletion ends every app session of that user and no one else', async () => {
    const app = await createTestApp();
    const one = await app.completeClerkSignIn({ identity: identity('sess_one') });
    const two = await app.completeClerkSignIn({ identity: identity('sess_two') });
    const other = await app.completeClerkSignIn({
      identity: identity('sess_other', { subject: 'user_2OtherPerson000000000000', email: 'other@example.com' }),
    });

    await expect(app.revokeExternalSessions({ provider: 'clerk', userSubject: subject })).resolves.toBe(2);
    await expect(app.sessionUser(one.token)).resolves.toBeNull();
    await expect(app.sessionUser(two.token)).resolves.toBeNull();
    await expect(app.sessionUser(other.token)).resolves.toMatchObject({ id: other.user.id });
  });

  it('a Clerk session that ended before its exchange finished never becomes an app session', async () => {
    const app = await createTestApp();
    await expect(app.revokeExternalSessions({ provider: 'clerk', externalSessionId: 'sess_late' })).resolves.toBe(0);
    await expect(app.completeClerkSignIn({ identity: identity('sess_late') })).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
    await expect(app.completeClerkSignIn({ identity: identity('sess_fresh') })).resolves.toMatchObject({
      user: { id: `usr_clerk_${subject}` },
    });
  });

  it('a deleted Clerk user cannot be signed in again, even before its first sign-in', async () => {
    const app = await createTestApp();
    await expect(app.revokeExternalSessions({ provider: 'clerk', userSubject: subject })).resolves.toBe(0);
    await expect(app.completeClerkSignIn({ identity: identity('sess_one') })).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
    // The refused sign-in created no account: a new Clerk user with that email signs in without CONFLICT.
    await expect(
      app.completeClerkSignIn({ identity: identity('sess_two', { subject: 'user_2Successor00000000000000' }) }),
    ).resolves.toMatchObject({ user: { email: 'clerk-member@example.com' } });
  });

  it('a deleted Clerk user resolved without a session (MCP) gets no account and keeps no email', async () => {
    const app = await createTestApp();
    await app.revokeExternalSessions({ provider: 'clerk', userSubject: subject });
    const { externalSessionId: _none, ...sessionless } = identity('unused');
    await expect(app.resolveClerkActor(sessionless)).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await expect(
      app.resolveClerkActor({ ...sessionless, subject: 'user_2Successor00000000000000' }),
    ).resolves.toMatchObject({ email: 'clerk-member@example.com' });
  });

  it('refuses a revocation that names both or neither target', async () => {
    const app = await createTestApp();
    await expect(app.revokeExternalSessions({ provider: 'clerk' })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(
      app.revokeExternalSessions({ provider: 'clerk', externalSessionId: 'sess_one', userSubject: subject }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('never links an email to a different Clerk user', async () => {
    const app = await createTestApp();
    await app.completeClerkSignIn({ identity: identity('sess_one') });
    await expect(
      app.completeClerkSignIn({ identity: identity('sess_two', { subject: 'user_2Impostor0000000000000000' }) }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('two first sign-ins at once end up in one account', async () => {
    const app = await createTestApp();
    const [one, two] = await Promise.all([
      app.completeClerkSignIn({ identity: identity('sess_one') }),
      app.completeClerkSignIn({ identity: identity('sess_two') }),
    ]);
    expect(two.user.id).toBe(one.user.id);
    expect([one.isNewUser, two.isNewUser].sort()).toEqual([false, true]);
  });

  it('refuses a Clerk sign-in without the Clerk session it came from', async () => {
    const app = await createTestApp();
    await expect(app.completeClerkSignIn({ identity: identity('') })).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await expect(
      app.completeClerkSignIn({ identity: identity('sess_one', { externalSessionId: undefined }) }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });
});
