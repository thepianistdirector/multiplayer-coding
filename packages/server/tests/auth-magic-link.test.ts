import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultAdapters } from '../src/app.js';
import { MAGIC_LINK_TTL_MS } from '../src/auth/constants.js';
import type { OutgoingEmail } from '../src/auth/providers.js';
import { createTestApp, ownerTestPool } from './helpers/test-app.js';

afterEach(() => {
  vi.useRealTimers();
});

function capturingAdapters() {
  const delivered: OutgoingEmail[] = [];
  const adapters = defaultAdapters();
  return {
    delivered,
    adapters: {
      ...adapters,
      auth: {
        ...adapters.auth,
        email: {
          mode: 'mock' as const,
          async deliver(email: OutgoingEmail) {
            delivered.push(email);
          },
        },
      },
    },
  };
}

function tokenFromBody(body: string): string {
  const match = /[?&]token=([^&\s]+)/.exec(body);
  if (!match?.[1]) throw new Error('magic-link token missing from email body');
  return match[1];
}

describe('magic link', () => {
  it('requests and completes a new-user sign-in from the captured email', async () => {
    const { adapters, delivered } = capturingAdapters();
    const app = await createTestApp({ adapters });
    const unknown = await app.beginMagicLink({ email: 'New@Local.test', redirectTo: '/ok' });
    expect(unknown).toEqual({ requested: true });
    expect(delivered.map((item) => item.toAddress).sort()).toEqual(['new@local.test']);
    expect(delivered[0]?.body).toContain('/auth/magic-link/verify?token=');

    const completed = await app.completeMagicLink({ token: tokenFromBody(delivered[0]!.body) });
    expect(completed.isNewUser).toBe(true);
    expect(completed.redirectTo).toBe('/ok');
    expect(completed.user.email).toBe('new@local.test');
    expect(completed.user.usernameClaimedAt).toBeNull();
    expect(await app.sessionUser(completed.token)).toMatchObject({ id: completed.user.id });
  });

  it('gives a first-time magic-link signup the same profile on both backends', async () => {
    const { adapters, delivered } = capturingAdapters();
    const app = await createTestApp({ adapters });
    await app.beginMagicLink({ email: 'FirstTime@Example.com' });
    const completed = await app.completeMagicLink({
      token: tokenFromBody(delivered.at(-1)?.body ?? ''),
    });
    expect(completed.isNewUser).toBe(true);
    // Derived from the address, on both backends. In memory this path used to fall
    // through the transfer helper to stamp its mailbox proof, and round 13 gave that
    // helper a profile scrub — so a first signup was named after its generated handle in
    // memory and after its address in Postgres. Durable, since nothing this wave edits
    // either field, and invisible to a test that only checked the email and the session.
    // The canonical form, not the form the caller typed: addresses are lowercased on the
    // way in (0014 onwards) so that one mailbox is one account, and the display name is
    // derived after that. Both backends agree on this; I expected the typed casing here
    // and was wrong about our own rule.
    expect(completed.user.displayName).toBe('firsttime');
    // Read back as well as returned: the divergence was in the stored row, and a
    // returned-object assertion alone would not have seen it.
    const profile = await app.getPublicProfile(completed.user.username);
    expect(profile.displayName).toBe('firsttime');
    expect(profile.bio).toBe('firsttime on MULTIPLAYER');
    expect(typeof completed.user.emailVerifiedAt).toBe('number');
  });

  it('signs a returning user into their existing account', async () => {
    const { adapters, delivered } = capturingAdapters();
    const app = await createTestApp({ adapters });
    const existing = await app.createLocalUser({
      email: 'return@local.test',
      username: 'returner',
      displayName: 'Returner',
      password: 'password123',
    });
    await app.beginMagicLink({ email: 'Return@Local.test' });
    const completed = await app.completeMagicLink({ token: tokenFromBody(delivered[0]!.body) });
    expect(completed.isNewUser).toBe(false);
    expect(completed.user.id).toBe(existing.id);
    expect(completed.token).not.toBe('');
    expect(await app.sessionUser(completed.token)).toMatchObject({ id: existing.id });

    // Same account, and the consequences that come with it. Asserting only the id
    // let two mutants through — keeping the username, and skipping the transfer
    // entirely — which meant the pin named "returning user" could not tell a
    // returning user from a stranger who had proven the address. That is the whole
    // question this flow answers.
    //
    // The address was never verified, so redeeming a link to it IS the transfer:
    // proof outranks an unproven claim. A user who wants to keep their password
    // verifies first, through requestEmailVerification.
    expect(typeof completed.user.emailVerifiedAt).toBe('number');
    // Read back from the store, not only off the returned object. A reviewer showed the
    // returned-value form could be satisfied by `emailVerifiedAt ?? at` in the mapper
    // while the row stayed unproven — and the stored value is what every later decision
    // reads.
    expect(typeof (await app.sessionUser(completed.token))?.emailVerifiedAt).toBe('number');
    expect(completed.user.usernameClaimedAt ?? null).toBeNull();
    // The claim is released, the handle is not (see the transfer pin in
    // auth-hardening: renaming freed the handle for immediate re-registration).
    expect(completed.user.username).toBe('returner');
    await expect(app.signIn('return@local.test', 'password123')).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
  });

  it('returns the same requested shape for an unknown email', async () => {
    const app = await createTestApp();
    await expect(app.beginMagicLink({ email: 'nobody@local.test' })).resolves.toEqual({
      requested: true,
    });
  });

  it('rejects expired and replayed tokens with the same NOT_FOUND', async () => {
    const { adapters, delivered } = capturingAdapters();
    const app = await createTestApp({ adapters });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    await app.beginMagicLink({ email: 'expire@local.test' });
    const token = tokenFromBody(delivered[0]!.body);
    if (process.env.TEST_PG === '1') {
      await ownerTestPool()!.query('UPDATE magic_link_tokens SET expires_at = 0');
    } else {
      vi.setSystemTime(new Date(Date.now() + MAGIC_LINK_TTL_MS + 1));
    }
    await expect(app.completeMagicLink({ token })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    vi.useRealTimers();

    delivered.length = 0;
    await app.beginMagicLink({ email: 'once@local.test' });
    const once = tokenFromBody(delivered[0]!.body);
    await app.completeMagicLink({ token: once });
    await expect(app.completeMagicLink({ token: once })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('only mints a reauth token for the requesting session user and marks only that session', async () => {
    const { adapters, delivered } = capturingAdapters();
    const app = await createTestApp({ adapters });
    await app.createLocalUser({
      email: 'a@local.test',
      username: 'usera',
      displayName: 'A',
      password: 'password123',
    });
    await app.createLocalUser({
      email: 'b@local.test',
      username: 'userb',
      displayName: 'B',
      password: 'password123',
    });
    // Step-up by magic link requires a proven address: otherwise an actor who
    // registered somebody else's address could sit on a session and use the real
    // owner's inbox as the oracle that steps it up. Signing in by magic link is
    // the ordinary way an address becomes proven.
    const signInByLink = async (email: string) => {
      await app.beginMagicLink({ email });
      return app.completeMagicLink({ token: tokenFromBody(delivered.at(-1)!.body) });
    };
    const sessionA = await signInByLink('a@local.test');
    const sessionB = await signInByLink('b@local.test');
    delivered.length = 0;

    await expect(
      app.beginMagicLink({ email: 'a@local.test', reauthSessionToken: sessionA.token }),
    ).resolves.toEqual({ requested: true });
    expect(delivered.length).toBe(1);
    const token = tokenFromBody(delivered[0]!.body);
    await expect(
      app.beginMagicLink({ email: 'a@local.test', reauthSessionToken: sessionB.token }),
    ).resolves.toEqual({ requested: true });
    expect(delivered.length).toBe(1);
    const reauthed = await app.completeMagicLink({ token });
    expect(reauthed.token).toBe('');
    await app.requireRecentReauth(sessionA.token);
    await expect(app.requireRecentReauth(sessionB.token)).rejects.toMatchObject({
      code: 'REAUTH_REQUIRED',
    });
  });
});
