import { describe, expect, it } from 'vitest';
import { defaultAdapters, type MultiplayerApp } from '../src/app.js';
import type { GitHubOAuthIdentity, OutgoingEmail } from '../src/auth/providers.js';
import type { AppContract } from '../src/contract.js';
import { withActor, type Pool } from '../src/pg/client.js';
import { createTestApp, ownerTestPool } from './helpers/test-app.js';

/**
 * Fix-round-3 pins. Every case here is reachable through the public contract
 * with no database credentials, and each one is a defect a review seat proved
 * against the previous tree. Runs on whichever backend the run is configured
 * for, so both implementations are held to it.
 */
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

function hostileProviderAdapters(email: string | null) {
  const { adapters, delivered } = capturingAdapters();
  return {
    delivered,
    adapters: {
    ...adapters,
    auth: {
      ...adapters.auth,
      github: {
        ...adapters.auth.github,
        async exchangeCode(): Promise<GitHubOAuthIdentity> {
          return {
            provider: 'github',
            providerUserId: 'gh-mock-hostile',
            login: 'hostile',
            email,
            displayName: 'Hostile',
          };
        },
      },
    },
    },
  };
}

function tokenFromBody(body: string): string {
  return body.split('token=')[1] ?? '';
}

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
  it('refuses to mint a magic link for a synthetic provider address, and to sign one up', async () => {
    const { adapters, delivered } = capturingAdapters();
    const app = await createTestApp({ adapters });
    // The synthetic namespace is not a sign-in surface at all, whether or not
    // the caller can guess a particular address in it.
    const squat = 'gh-gh-mock-ghosty@placeholder.invalid';
    await expect(app.beginMagicLink({ email: squat })).resolves.toEqual({ requested: true });
    expect(delivered).toHaveLength(0);
    await expect(
      app.createLocalUser({
        email: squat,
        username: 'squatter',
        displayName: 'Squatter',
        password: 'password123',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_STATE' });
  });

  it('adopts a provider address onto an account still holding a placeholder', async () => {
    const { adapters, delivered } = capturingAdapters();
    const app = await createTestApp({ adapters });
    const begun = await app.beginGitHubOAuth({});
    const first = await app.completeGitHubOAuth({
      code: 'mock-code:latebloom:noemail',
      state: begun.state,
    });
    expect(first.user.email).toMatch(/@placeholder\.invalid$/);
    expect(first.user.emailVerifiedAt ?? null).toBeNull();

    // Same provider identity, this time exposing a verified address. Without
    // adoption this account stayed unroutable forever, and the user's next
    // magic-link sign-in built a second account they could neither attach GitHub to
    // nor prove — a split two reviewers reported as unrecoverable.
    const again = await app.beginGitHubOAuth({});
    const second = await app.completeGitHubOAuth({
      code: 'mock-code:latebloom',
      state: again.state,
    });
    expect(second.user.id).toBe(first.user.id);
    expect(second.user.email).toBe('latebloom@users.github.mock.invalid');
    expect(typeof second.user.emailVerifiedAt).toBe('number');
    // Observed through sessionUser, not through the returned object: Postgres patches
    // emailVerifiedAt onto its return value when the provider address matches, so a
    // mutant that changed the address and skipped writing the proof left this pin
    // green — a reviewer found exactly that.
    const stored = await app.sessionUser(second.token);
    expect(stored?.email).toBe('latebloom@users.github.mock.invalid');
    expect(typeof stored?.emailVerifiedAt).toBe('number');

    // And the address now reaches that one account, rather than minting a rival.
    // Completed rather than merely requested: { requested: true } is also the answer
    // for an address nobody holds, so requesting alone observed nothing.
    await app.beginMagicLink({ email: 'latebloom@users.github.mock.invalid' });
    const redeemed = await app.completeMagicLink({
      token: tokenFromBody(delivered.at(-1)?.body ?? ''),
    });
    expect(redeemed.user.id).toBe(first.user.id);
    expect(redeemed.isNewUser).toBe(false);
  });

  it('discards a provider address in our own synthetic namespace', async () => {
    const app = await createTestApp();
    const begun = await app.beginGitHubOAuth({});
    const created = await app.completeGitHubOAuth({
      code: 'mock-code:selfadopt:noemail',
      state: begun.state,
    });
    const placeholder = created.user.email;
    expect(placeholder).toMatch(/@placeholder\.invalid$/);

    // The provider hands back the account's own synthetic address. What refuses it here
    // is the upstream rule that nulls any provider address in our namespace — mutating
    // the adoption guards alone leaves this green, so this pin is titled for the rule it
    // actually observes rather than for adoption.
    //
    // The adoption guard matters anyway, and is pinned at the SQL level in
    // tests/pg/auth.pg.test.ts: called directly, 0020 accepted the account's own
    // placeholder (it IS a placeholder, and no *other* account holds it), left the
    // address unchanged and stamped the proof — a synthetic address marked
    // mailbox-proven, the one state this suite asserts cannot exist. I found that while
    // checking a reviewer's neighbouring report.
    const again = await app.beginGitHubOAuth({});
    const second = await app.completeGitHubOAuth({
      code: `mock-code:selfadopt:as:${placeholder}`,
      state: again.state,
    });
    expect(second.user.id).toBe(created.user.id);
    const stored = await app.sessionUser(second.token);
    expect(stored?.email).toBe(placeholder);
    expect(stored?.emailVerifiedAt ?? null).toBeNull();
  });

  it('adopts on a step-up, not only on a sign-in', async () => {
    const app = await createTestApp();
    const begun = await app.beginGitHubOAuth({});
    const created = await app.completeGitHubOAuth({
      code: 'mock-code:stepup:noemail',
      state: begun.state,
    });
    expect(created.user.email).toMatch(/@placeholder\.invalid$/);

    // Step-up used to skip adoption, so a user already signed in on a placeholder who
    // then exposed an address on GitHub stayed synthetic — and their next magic-link
    // click built the rival account that can never be merged. A reviewer showed this
    // made the accepted split wider than the notes claimed.
    const stepUp = await app.beginGitHubOAuth({ reauthSessionToken: created.token });
    const finished = await app.completeGitHubOAuth({
      code: 'mock-code:stepup',
      state: stepUp.state,
    });
    // The completion's own result, not only the stored row. Postgres adopted the address
    // and then answered with the row it had read beforehand, so the caller was told the
    // account was still synthetic and unproven while the database said otherwise — the
    // same defect the sign-in arm had in round 11, in the copy I did not patch. Only
    // asserting sessionUser here is what let it through: a re-read hides a stale reply.
    expect(finished.user.email).toBe('stepup@users.github.mock.invalid');
    expect(typeof finished.user.emailVerifiedAt).toBe('number');
    const stored = await app.sessionUser(created.token);
    expect(stored?.email).toBe('stepup@users.github.mock.invalid');
    expect(typeof stored?.emailVerifiedAt).toBe('number');
  });

  it('reports platform flags as false for accounts the auth flows create', async () => {
    const { adapters, delivered } = capturingAdapters();
    const app = await createTestApp({ adapters });
    const begun = await app.beginGitHubOAuth({});
    const viaOAuth = await app.completeGitHubOAuth({
      code: 'mock-code:flagparity',
      state: begun.state,
    });
    // isJamHost was simply absent on in-memory rows here, so the field read undefined
    // on one backend and false on the other. Nothing branches on it yet, which is why
    // it went unnoticed until a reviewer diffed the two shapes.
    expect(viaOAuth.user.isPlatformAdmin).toBe(false);
    expect(viaOAuth.user.isJamHost).toBe(false);
    await app.beginMagicLink({ email: 'flagparity2@example.com' });
    const viaLink = await app.completeMagicLink({
      token: tokenFromBody(delivered.at(-1)?.body ?? ''),
    });
    expect(viaLink.user.isPlatformAdmin).toBe(false);
    expect(viaLink.user.isJamHost).toBe(false);
  });

  it('refuses to adopt an address another account already holds', async () => {
    const app = await createTestApp();
    await app.createLocalUser({
      email: 'taken@users.github.mock.invalid',
      username: 'incumbent',
      displayName: 'Incumbent',
      password: 'password123',
    });
    const begun = await app.beginGitHubOAuth({});
    const first = await app.completeGitHubOAuth({
      code: 'mock-code:taken:noemail',
      state: begun.state,
    });
    const again = await app.beginGitHubOAuth({});
    const second = await app.completeGitHubOAuth({
      code: 'mock-code:taken',
      state: again.state,
    });
    // Adoption is not a merge, and must never be a takeover: the incumbent keeps the
    // address, so this account stays on its placeholder and stays separate.
    expect(second.user.id).toBe(first.user.id);
    expect(second.user.email).toMatch(/@placeholder\.invalid$/);
    expect(second.user.emailVerifiedAt ?? null).toBeNull();
    const incumbent = await app.signIn('taken@users.github.mock.invalid', 'password123');
    expect(incumbent.user.username).toBe('incumbent');
  });

  it('keeps no-verified-email OAuth sign-in reachable and stable across repeats', async () => {
    const app = await createTestApp();
    const first = await app.beginGitHubOAuth({});
    const created = await app.completeGitHubOAuth({
      state: first.state,
      code: 'mock-code:ghosty:noemail',
    });
    expect(created.isNewUser).toBe(true);
    // The address must be in the synthetic namespace and must NOT be derivable
    // from public data: the recovery lookup below resolves accounts by this
    // address, so a guessable form let anyone pre-create the row and capture the
    // victim's sign-in. It is an HMAC under the server secret.
    expect(created.user.email).toMatch(/^gh-[0-9a-f]{32}@placeholder\.invalid$/);
    expect(created.user.email).not.toContain('ghosty');

    // Repeat sign-ins are stable. This does NOT cover address-based recovery: the
    // second completion resolves through the identity row, so the recovery lookup
    // could be deleted and this would stay green. That property is pinned on
    // Postgres in auth.pg.test.ts, where the identity is genuinely absent — and it is
    // what makes a partially-failed first attempt recoverable instead of permanently
    // wedged on the unique email index.
    const second = await app.beginGitHubOAuth({});
    const again = await app.completeGitHubOAuth({
      state: second.state,
      code: 'mock-code:ghosty:noemail',
    });
    expect(again.isNewUser).toBe(false);
    expect(again.user.id).toBe(created.user.id);
  });

  it('treats case-variant emails as one account', async () => {
    const { adapters, delivered } = capturingAdapters();
    const app = await createTestApp({ adapters });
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

    await app.beginMagicLink({ email: 'cASEy@LOCAL.TEST' });
    const completed = await app.completeMagicLink({
      token: tokenFromBody(delivered.at(-1)!.body),
    });
    expect(completed.isNewUser).toBe(false);
    expect(completed.user.id).toBe(created.id);
  });

  it('reports onboarding state through sessionUser', async () => {
    const app = await createTestApp();
    const started = await app.beginGitHubOAuth({});
    const signedIn = await app.completeGitHubOAuth({
      state: started.state,
      code: 'mock-code:onboarder:noemail',
    });
    // The onboarding gate reads this off sessionUser(); when the session read
    // path dropped the column, every user looked unclaimed forever.
    const before = await app.sessionUser(signedIn.token);
    expect(before?.usernameClaimedAt ?? null).toBeNull();
    await app.claimUsername(signedIn.token, 'onboarder');
    const after = await app.sessionUser(signedIn.token);
    expect(after?.usernameClaimedAt).toEqual(expect.any(Number));
    expect(after?.username).toBe('onboarder');
  });

  it('grants the personal plan on a first OAuth sign-in', async () => {
    const app = await createTestApp();
    const started = await app.beginGitHubOAuth({});
    const signedIn = await app.completeGitHubOAuth({
      state: started.state,
      code: 'mock-code:granted',
    });
    // Keyed on the resolved grant rather than a create-time flag: an attempt
    // that failed after the account was committed used to look like a returning
    // user on retry and never receive entitlements at all.
    const entitlements = await app.userEntitlements(signedIn.user.id);
    expect(entitlements.grants.some((grant) => grant.source === 'personal_plan')).toBe(true);
  });

  it('returns the default redirect for an off-allowlist target', async () => {
    const app = await createTestApp();
    // Titled for what it observes. It was called "whichever layer refuses it", which
    // claimed coverage of both the begin-time and the complete-time sanitizer, and a
    // reviewer pointed out that one call through the pair cannot distinguish them: if
    // begin stores the default, complete never sees a hostile value at all. The layer
    // split is covered in tests/redirects.test.ts.
    const started = await app.beginGitHubOAuth({ redirectTo: 'https://evil.example/steal' });
    const done = await app.completeGitHubOAuth({ state: started.state, code: 'mock-code:redir' });
    expect(done.redirectTo).toBe('/app');
  });

  it('keeps state retryable when the provider exchange fails', async () => {
    const app = await createTestApp();
    const started = await app.beginGitHubOAuth({});
    await expect(
      app.completeGitHubOAuth({ state: started.state, code: 'not-a-mock-code' }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await expect(
      app.completeGitHubOAuth({ state: started.state, code: 'mock-code:retry' }),
    ).resolves.toMatchObject({ user: { email: 'retry@users.github.mock.invalid' } });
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

  it('collapses unstorable addresses instead of leaking a driver error', async () => {
    const { adapters, delivered } = capturingAdapters();
    const app = await createTestApp({ adapters });
    // A NUL byte reached Postgres as invalid UTF-8 and surfaced a raw 22021 to
    // the caller, which is precisely the oracle the uniform response prevents.
    await expect(app.beginMagicLink({ email: 'alice@local.test\u0000evil' })).resolves.toEqual({
      requested: true,
    });
    await expect(
      app.beginMagicLink({ email: 'alice@local.test\r\nBcc: evil@x.test' }),
    ).resolves.toEqual({ requested: true });
    expect(delivered).toHaveLength(0);
    await expect(
      app.createLocalUser({
        email: 'nul@local.test\u0000',
        username: 'nuluser',
        displayName: 'Nul',
        password: 'password123',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_STATE' });
  });

  it('never accepts a provider-supplied address in the synthetic namespace', async () => {
    const adapters = defaultAdapters();
    const app = await createTestApp({
      adapters: {
        ...adapters,
        auth: {
          ...adapters.auth,
          github: {
            ...adapters.auth.github,
            async exchangeCode() {
              // A hostile or buggy provider claiming another user's recovery
              // address must not be able to aim the email-link arm at it.
              const identity: GitHubOAuthIdentity = {
                provider: 'github',
                providerUserId: '4242',
                login: 'impostor',
                displayName: 'Impostor',
                email: 'gh-777@placeholder.invalid',
              };
              return identity;
            },
          },
        },
      },
    });
    const started = await app.beginGitHubOAuth({});
    const completed = await app.completeGitHubOAuth({ state: started.state, code: 'x' });
    // Treated as "no email": the account gets its own derived address, keyed to
    // the identity that actually authenticated.
    expect(completed.user.email).toMatch(/^gh-[0-9a-f]{32}@placeholder\.invalid$/);
    expect(completed.user.email).not.toContain('4242');
    expect(completed.isNewUser).toBe(true);
  });
  it('refuses every route that maps an unproven address onto an account', async () => {
    const { adapters, delivered } = capturingAdapters();
    const app = await createTestApp({ adapters });
    // Registration proves nothing, so an address held by an unproven account
    // must not identify it. Round 4 fixed only OAuth sign-in; the same defect was
    // still reachable through OAuth reauth and magic-link completion, so this
    // pins the property on every arm at once.
    const squatter = await app.createLocalUser({
      email: 'target@users.github.mock.invalid',
      username: 'squatter',
      displayName: 'Squatter',
      password: 'password123',
    });

    // Arm 1: OAuth sign-in.
    const signIn = await app.beginGitHubOAuth({});
    await expect(
      app.completeGitHubOAuth({ state: signIn.state, code: 'mock-code:target' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    // Arm 2: OAuth reauth. The squatter holds a live session on the address, so
    // this is the step-up route to acquiring the identity — after which the real
    // owner's sign-in resolves through the identity into the squat.
    const session = await app.signIn('target@users.github.mock.invalid', 'password123');
    const reauth = await app.beginGitHubOAuth({ reauthSessionToken: session.token });
    await expect(
      app.completeGitHubOAuth({ state: reauth.state, code: 'mock-code:target' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    // Arm 3: magic-link reauth. The mint side refuses first, so this arm asserts
    // that nothing was delivered rather than guarding on a token that is now always
    // undefined — written as an `if`, it silently stopped testing anything.
    const beforeReauthMail = delivered.length;
    await app.beginMagicLink({
      email: 'target@users.github.mock.invalid',
      reauthSessionToken: session.token,
    });
    expect(delivered).toHaveLength(beforeReauthMail);

    // Nothing above may have linked an identity: the owner's later sign-in must
    // not land in the squat by any of those routes.
    delivered.length = 0;
    await app.beginMagicLink({ email: 'target@users.github.mock.invalid' });
    const proven = await app.completeMagicLink({
      token: delivered.at(-1)!.body.split('token=')[1]!,
    });
    expect(proven.user.id).toBe(squatter.id);
    // Proof transfers the account: the previous holder's password and sessions
    // are dead, so the two of them are not sharing it.
    await expect(
      app.signIn('target@users.github.mock.invalid', 'password123'),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(await app.sessionUser(session.token)).toBeNull();
    expect(await app.sessionUser(proven.token)).toMatchObject({ id: squatter.id });
  });

  it('stamps the OAuth email proof, so a provider-verified account is linkable', async () => {
    const app = await createTestApp();
    // This pin exists because a mutant that skipped the OAuth-side stamp survived
    // the whole suite: the magic-link stamp alone kept every other test green.
    const started = await app.beginGitHubOAuth({});
    const created = await app.completeGitHubOAuth({
      state: started.state,
      code: 'mock-code:casey',
    });
    // Asserted as a number, not merely "not null": the field is optional, and
    // `expect(undefined).not.toBeNull()` passes — which is exactly how the first
    // version of this pin let the mutant through.
    expect(typeof created.user.emailVerifiedAt).toBe('number');
    expect(typeof (await app.sessionUser(created.token))?.emailVerifiedAt).toBe('number');
  });
  it('does not record mailbox proof for an address the account does not hold', async () => {
    const app = await createTestApp();
    // First sign-in has no provider email, so the account gets a synthetic address.
    const first = await app.completeGitHubOAuth({
      state: (await app.beginGitHubOAuth({})).state,
      code: 'mock-code:driftr:noemail',
    });
    expect(first.user.emailVerifiedAt ?? null).toBeNull();
    // Same provider identity, now reporting an email. Round 11 made this an adoption
    // rather than a refusal — the account moves onto the address it can prove — so
    // what this pins is the invariant behind the old assertion: proof and stored
    // address never disagree. Stamping proof while the account still held the
    // synthetic address was the shape that mattered, because the email-link arm
    // trusts that flag.
    const second = await app.completeGitHubOAuth({
      state: (await app.beginGitHubOAuth({})).state,
      code: 'mock-code:driftr',
    });
    expect(second.user.id).toBe(first.user.id);
    expect(second.user.email).toBe('driftr@users.github.mock.invalid');
    expect(typeof second.user.emailVerifiedAt).toBe('number');
    const seen = await app.sessionUser(second.token);
    expect(seen?.email).toBe('driftr@users.github.mock.invalid');
    expect(typeof seen?.emailVerifiedAt).toBe('number');

    // The other half of the invariant: once the account holds a real address, a
    // provider reporting something else changes nothing. Adoption is a one-way exit
    // from the placeholder, not a channel for the provider to rename an account.
    const third = await app.completeGitHubOAuth({
      state: (await app.beginGitHubOAuth({})).state,
      code: 'mock-code:driftr:as:elsewhere@users.github.mock.invalid',
    });
    expect(third.user.id).toBe(first.user.id);
    expect(third.user.email).toBe('driftr@users.github.mock.invalid');
  });

  it('keeps beginMagicLink uniform when the mail transport fails', async () => {
    const adapters = defaultAdapters();
    const app = await createTestApp({
      adapters: {
        ...adapters,
        auth: {
          ...adapters.auth,
          email: {
            mode: 'mock' as const,
            async deliver() {
              throw new Error('smtp exploded');
            },
          },
        },
      },
    });
    await app.createLocalUser({
      email: 'transport@example.com',
      username: 'transport',
      displayName: 'Transport',
      password: 'password123',
    });
    // Registered and unregistered addresses must be indistinguishable, and that
    // includes the failure mode of the transport: an escaping error is an oracle,
    // and a differently-shaped one for a known address is a worse oracle.
    await expect(app.beginMagicLink({ email: 'transport@example.com' })).resolves.toEqual({
      requested: true,
    });
    await expect(app.beginMagicLink({ email: 'nobody@example.com' })).resolves.toEqual({
      requested: true,
    });
    if (process.env.TEST_PG === '1') {
      const rows = await ownerTestPool()!.query<{ sent_at: string | null }>(
        'SELECT sent_at FROM emails ORDER BY created_at, id',
      );
      expect(rows.rows).toHaveLength(2);
      expect(rows.rows.every((row) => row.sent_at == null)).toBe(true);
    }
  });
  it('reports mailbox proof on every result that returns a user', async () => {
    const app = await createTestApp();
    const completed = await app.completeGitHubOAuth({
      state: (await app.beginGitHubOAuth({})).state,
      code: 'mock-code:proofy',
    });
    // Callers that trust the contract return instead of re-reading sessionUser must
    // not see a just-verified account as unproven. Postgres reads these rows through
    // three different column lists, and dropping the column from any one of them
    // reintroduces the parity bug that already burned usernameClaimedAt once.
    expect(typeof completed.user.emailVerifiedAt).toBe('number');
    const claimed = await app.claimUsername(completed.token, 'proofy');
    expect(typeof claimed.emailVerifiedAt).toBe('number');
    expect(typeof (await app.sessionUser(completed.token))?.emailVerifiedAt).toBe('number');
    const refreshed = await app.refreshSession(completed.refreshToken);
    expect(typeof refreshed.user.emailVerifiedAt).toBe('number');
  });

  it('reports mailbox proof on completion and on the session it issued', async () => {
    const { adapters, delivered } = capturingAdapters();
    const app = await createTestApp({ adapters });
    await app.createLocalUser({
      email: 'proven@example.com',
      username: 'proven',
      displayName: 'Proven',
      password: 'password123',
    });
    await app.beginMagicLink({ email: 'proven@example.com' });
    const completed = await app.completeMagicLink({
      token: tokenFromBody(delivered[0]?.body ?? ''),
    });
    expect(typeof completed.user.emailVerifiedAt).toBe('number');
    // The password is gone, and this is the wave's sharpest tradeoff rather than an
    // oversight. Proof of the mailbox transfers the claim, which retires unproven
    // credentials — and nothing at completion time distinguishes the account's own
    // holder from somebody who pre-registered the address. Leaving the password
    // live would leave a squatter signed in alongside the mailbox owner.
    //
    // The cost lands on legitimate local accounts, which are unproven because
    // Wave 0/1 never verified signup addresses: one magic-link click retires a
    // working password and this wave has no reset. Pinned so the behaviour cannot
    // change silently, and recorded as the residual driving signup verification.
    await expect(app.signIn('proven@example.com', 'password123')).rejects.toThrow();
    // Proof still has to be readable through the sign-in column list, which is a
    // different one on Postgres. Read it where the account is reachable.
    expect(typeof (await app.sessionUser(completed.token))?.emailVerifiedAt).toBe('number');
  });
  it('mints no step-up link for an address whose control was never proven', async () => {
    const { adapters, delivered } = capturingAdapters();
    const app = await createTestApp({ adapters });
    const created = await app.createLocalUser({
      email: 'unproven@example.com',
      username: 'unproven',
      displayName: 'Unproven',
      password: 'password123',
    });
    const signedIn = await app.signIn('unproven@example.com', 'password123');
    expect(created.emailVerifiedAt ?? null).toBeNull();
    // Completion refuses step-up against an unproven address, so minting here only
    // ever produced a live link to a real inbox that 404s on redemption. The
    // response still has to be the uniform one.
    await expect(
      app.beginMagicLink({
        email: 'unproven@example.com',
        reauthSessionToken: signedIn.token,
      }),
    ).resolves.toEqual({ requested: true });
    expect(delivered).toHaveLength(0);
  });
  it('canonicalizes a padded provider address instead of minting a second account', async () => {
    // One app: the same store has to hold the proven account and then receive the
    // padded provider address, or the test proves nothing.
    const { adapters, delivered } = hostileProviderAdapters('  PADDED@example.com  ');
    const app = await createTestApp({ adapters });
    await app.createLocalUser({
      email: 'padded@example.com',
      username: 'padded',
      displayName: 'Padded',
      password: 'password123',
    });
    await app.beginMagicLink({ email: 'padded@example.com' });
    const proven = await app.completeMagicLink({
      token: tokenFromBody(delivered[0]?.body ?? ''),
    });

    // Storage lowercased while comparisons also trimmed, so a provider that padded
    // the address resolved to the proven account on one backend and minted a second
    // one on the other. Both now canonicalize before lookup and before insert.
    const viaPadded = await app.completeGitHubOAuth({
      state: (await app.beginGitHubOAuth({})).state,
      code: 'mock-code:hostile',
    });
    expect(viaPadded.isNewUser).toBe(false);
    expect(viaPadded.user.email).toBe('padded@example.com');
    expect(viaPadded.user.id).toBe(proven.user.id);
  });

  it('refuses a provider address carrying control characters', async () => {
    const app = await createTestApp({
      adapters: hostileProviderAdapters('nul@example.com\u0000').adapters,
    });
    // Reached the driver as a raw encoding error on Postgres and was stored as-is
    // in memory. Collapse it at the boundary instead: an uncollapsed driver error
    // is both a divergence and a leak of storage internals.
    await expect(
      app.completeGitHubOAuth({
        state: (await app.beginGitHubOAuth({})).state,
        code: 'mock-code:hostile',
      }),
    ).rejects.toThrow(/Unauthorized/);
  });
  it('lets an account prove its own address without losing its password', async () => {
    const { adapters, delivered } = capturingAdapters();
    const app = await createTestApp({ adapters });
    await app.createLocalUser({
      email: 'verifier@example.com',
      username: 'verifier',
      displayName: 'Verifier',
      password: 'password123',
    });
    const signedIn = await app.signIn('verifier@example.com', 'password123');
    await app.requestEmailVerification(signedIn.token);
    const verified = await app.completeEmailVerification({
      token: tokenFromBody(delivered.at(-1)?.body ?? ''),
      sessionToken: signedIn.token,
    });

    // This is the whole point of the feature: mailbox proof for an account that
    // already holds the session is not a transfer, so nothing is retired.
    expect(typeof verified.emailVerifiedAt).toBe('number');
    await expect(app.signIn('verifier@example.com', 'password123')).resolves.toBeTruthy();
    expect((await app.sessionUser(signedIn.token))?.id).toBe(verified.id);

    // And now proven, the account is immune to the transfer that would otherwise
    // retire its password the first time a magic link was used.
    await app.beginMagicLink({ email: 'verifier@example.com' });
    await app.completeMagicLink({ token: tokenFromBody(delivered.at(-1)?.body ?? '') });
    await expect(app.signIn('verifier@example.com', 'password123')).resolves.toBeTruthy();
  });

  it('requires both mailbox proof and possession of the account to verify', async () => {
    const { adapters, delivered } = capturingAdapters();
    const app = await createTestApp({ adapters });
    // The squat: registered at somebody else's address.
    await app.createLocalUser({
      email: 'victim@example.com',
      username: 'squatter',
      displayName: 'Squatter',
      password: 'password123',
    });
    const squatter = await app.signIn('victim@example.com', 'password123');
    await app.requestEmailVerification(squatter.token);
    const link = tokenFromBody(delivered.at(-1)?.body ?? '');

    // The real mailbox owner receives it. If one click were enough, the squat would
    // become a proven account at their address and would then capture their
    // provider sign-in — the takeover, bought with a single phished click.
    const other = await app.createLocalUser({
      email: 'bystander@example.com',
      username: 'bystander',
      displayName: 'Bystander',
      password: 'password123',
    });
    const otherSession = await app.signIn('bystander@example.com', 'password123');
    await expect(
      app.completeEmailVerification({ token: link, sessionToken: otherSession.token }),
    ).rejects.toThrow();
    expect(other.id).not.toBe(squatter.user.id);
    expect((await app.sessionUser(squatter.token))?.emailVerifiedAt ?? null).toBeNull();

    // The refusal above must not have spent the link. Postgres consumed it in its
    // own transaction and validated afterwards, so a wrong-account click burned a
    // stranger's verification — free denial of service, one click per attempt. The
    // pin missed it by minting a fresh token here instead of reusing this one.
    const sameToken = link;

    // Nor can a verification token be spent as a sign-in token, which would
    // transfer the claim.
    await expect(app.completeMagicLink({ token: sameToken })).rejects.toThrow();
    // The refusal must not burn the link, and a second signed-in device of the same
    // account must work: matching the originating session id would refuse the
    // ordinary "open the email on my phone" case while buying no protection, since
    // anyone holding any session for this account has already won.
    const secondDevice = await app.signIn('victim@example.com', 'password123');
    const stillValid = await app.completeEmailVerification({
      token: sameToken,
      sessionToken: secondDevice.token,
    });
    expect(typeof stillValid.emailVerifiedAt).toBe('number');

    // Once proven, asking again mails nothing.
    const before = delivered.length;
    await expect(app.requestEmailVerification(secondDevice.token)).resolves.toEqual({
      requested: true,
    });
    expect(delivered).toHaveLength(before);
  });
  it('revokes every password session the transfer did not authorize', async () => {
    const { adapters, delivered } = capturingAdapters();
    const app = await createTestApp({ adapters });
    await app.createLocalUser({
      email: 'raced@example.com',
      username: 'raced',
      displayName: 'Raced',
      password: 'password123',
    });
    await app.beginMagicLink({ email: 'raced@example.com' });
    const link = tokenFromBody(delivered.at(-1)?.body ?? '');

    // The previous holder hammers signIn while the mailbox owner redeems. What this
    // observes is the ordering and the post-lock hash re-read: the transfer runs
    // before the prover's session exists, so it revokes with no exemption, and a
    // sign-in whose hash changed under it is refused.
    //
    // It does NOT observe the row lock. Concurrency here is timing-dependent, and an
    // earlier version of this test stayed green with the lock deleted — it was cited
    // in the notes as evidence the lock was load-bearing, which it was not. The lock
    // is pinned deterministically in tests/pg/auth.pg.test.ts, by widening the window
    // inside the transfer function.
    const attempts: Array<Promise<{ token: string } | null>> = [];
    for (let index = 0; index < 12; index += 1) {
      attempts.push(
        app.signIn('raced@example.com', 'password123').catch((error: unknown) => {
          expect(error).toMatchObject({ code: expect.stringMatching(/^(UNAUTHORIZED|CONFLICT)$/) });
          return null;
        }),
      );
    }
    const [completed, ...raced] = await Promise.all([
      app.completeMagicLink({ token: link }),
      ...attempts,
    ]);

    expect(typeof completed.user.emailVerifiedAt).toBe('number');
    // Every session minted under the retired password must be dead, whichever
    // side of the transfer it landed on.
    for (const attempt of raced) {
      if (!attempt) continue;
      expect(await app.sessionUser(attempt.token)).toBeNull();
    }
    // And the prover keeps theirs.
    expect((await app.sessionUser(completed.token))?.id).toBe(completed.user.id);
  });

  it('keeps credential outcomes coherent when verification and a sign-in link overlap', async () => {
    const { adapters, delivered } = capturingAdapters();
    const app = await createTestApp({ adapters });
    await app.createLocalUser({
      email: 'both@example.com',
      username: 'bothways',
      displayName: 'Both',
      password: 'password123',
    });
    const signedIn = await app.signIn('both@example.com', 'password123');
    await app.requestEmailVerification(signedIn.token);
    const verifyToken = tokenFromBody(delivered.at(-1)?.body ?? '');
    // Anyone can mint this one: beginMagicLink is unauthenticated.
    await app.beginMagicLink({ email: 'both@example.com' });
    const signInLink = tokenFromBody(delivered.at(-1)?.body ?? '');

    // Both tokens prove the same mailbox, so both parties are equally entitled and the
    // order they arrive in decides which one lands: the transfer takes the user row and
    // then re-reads the proof column under it, so the two cannot interleave into a torn
    // state. Which one wins is not a property — this pin used to assert that the
    // verification did, and it held only because of how the two request paths happened
    // to be scheduled. Once the completion became one transaction (0022) the magic link
    // started winning, and the assertion was measuring the scheduler.
    //
    // What must be true either way: the account ends up proven, and it ends up with
    // exactly one of the two credentials — never neither. The consequence of the
    // transfer arm is recorded as a residual, because there is no password reset this
    // wave: the account is reachable by magic link only until Wave 3 ships one.
    //
    // Which arm runs is not left to a `.catch(() => null)`. A reviewer instrumented thirty
    // runs of the previous version: verification won every single time, the else branch
    // never executed, and the swallow meant a magic link broken in any way would still
    // have passed. Both calls are settled explicitly now, and an unexpected rejection from
    // either fails rather than disappearing.
    const [verification, completion] = await Promise.allSettled([
      app.completeEmailVerification({ token: verifyToken, sessionToken: signedIn.token }),
      app.completeMagicLink({ token: signInLink }),
    ]);
    expect(verification.status).toBe('fulfilled');
    if (completion.status === 'rejected') {
      // The only legitimate refusals: the link raced into a transferred account
      // (NOT_FOUND) or lost a lock (CONFLICT). Anything else is a defect, not an outcome.
      expect(['NOT_FOUND', 'CONFLICT']).toContain(
        (completion.reason as { code?: string }).code ?? 'none',
      );
    }
    const completionToken =
      completion.status === 'fulfilled' ? completion.value.token : null;

    const passwordStillWorks = await app
      .signIn('both@example.com', 'password123')
      .then(() => true)
      .catch(() => false);
    const oldSessionLive = (await app.sessionUser(signedIn.token)) != null;
    // The observed interleaving on both backends, every time: verification lands first,
    // the transfer finds the account already proven and leaves the password alone, and the
    // magic link then completes as an ordinary returning sign-in. The second branch is the
    // transfer-first ordering, which the guard makes coherent but which the scheduler does
    // not produce here — it is asserted, not observed. The `fulfilled` expectation above
    // makes it unreachable outright, so this is one outcome checked thoroughly, not a race
    // covered in both directions; the title used to say otherwise and a reviewer was right
    // to call it. Forcing the other ordering needs the database, and the Postgres twin
    // pins it there.
    if (passwordStillWorks) {
      expect(oldSessionLive).toBe(true);
      if (completionToken) {
        expect(await app.sessionUser(completionToken)).not.toBeNull();
      }
    } else {
      expect(completionToken).not.toBeNull();
      expect(await app.sessionUser(completionToken ?? '')).not.toBeNull();
      expect(oldSessionLive).toBe(false);
    }
    // Never neither: one of the two credentials is live, and exactly one arm above ran.
    expect(passwordStillWorks !== (completionToken != null && !oldSessionLive)).toBe(true);
    const proven = await app.sessionUser(completionToken ?? signedIn.token);
    expect(typeof proven?.emailVerifiedAt).toBe('number');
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
  it('addresses verification mail to the verify endpoint, not the sign-in one', async () => {
    const { adapters, delivered } = capturingAdapters();
    const app = await createTestApp({ adapters });
    await app.createLocalUser({
      email: 'routed@example.com',
      username: 'routed',
      displayName: 'Routed',
      password: 'password123',
    });
    const signedIn = await app.signIn('routed@example.com', 'password123');
    await app.requestEmailVerification(signedIn.token);
    const mail = delivered.at(-1);

    // Asserted through the mail, not the token, because that is where this broke:
    // verification reused the sign-in subject and the sign-in URL, and a handler
    // built to the spec sends /auth/magic-link/verify to completeMagicLink — which
    // refuses verify tokens. Every verification mail 404'd while the pins passed,
    // because they read the token out of the body and called the method directly.
    expect(mail?.subject).toBe('Confirm your Tanduna email address');
    expect(mail?.body).toContain('/auth/email/verify?token=');
    expect(mail?.body).not.toContain('/auth/magic-link/verify');

    // And a sign-in link still goes to the sign-in route.
    await app.beginMagicLink({ email: 'routed@example.com' });
    expect(delivered.at(-1)?.body).toContain('/auth/magic-link/verify?token=');
  });
  it('refuses a control-character provider address on the step-up arm too', async () => {
    let exchange = 0;
    const base = capturingAdapters().adapters;
    const app = await createTestApp({
      adapters: {
        ...base,
        auth: {
          ...base.auth,
          github: {
            ...base.auth.github,
            async exchangeCode() {
              exchange += 1;
              return {
                provider: 'github' as const,
                providerUserId: exchange === 1 ? 'gh-clean' : 'gh-second',
                login: 'padded',
                displayName: 'Padded',
                // The step-up arm compares with emailsEqual, which trims, so a
                // padded address matched the session user and would have bound a
                // second identity to the account. Postgres checked transport safety
                // only on the sign-in arm, while in-memory checked before both, so
                // the backends disagreed on a check added to stop control
                // characters.
                email: exchange === 1 ? 'padded@example.com' : 'padded@example.com\n',
              };
            },
          },
        },
      },
    });
    const begun = await app.beginGitHubOAuth({});
    const signedIn = await app.completeGitHubOAuth({
      state: begun.state,
      code: 'mock-code:padded',
    });
    const stepUp = await app.beginGitHubOAuth({ reauthSessionToken: signedIn.token });
    await expect(
      app.completeGitHubOAuth({ state: stepUp.state, code: 'mock-code:padded' }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });
  it('releases the username claim when the account transfers', async () => {
    const { adapters, delivered } = capturingAdapters();
    const app = await createTestApp({ adapters });
    // The squatter registered at somebody else's address and took a handle.
    await app.createLocalUser({
      email: 'handover@example.com',
      username: 'desirable',
      displayName: 'Squatter',
      password: 'password123',
    });
    const previousHolder = await app.signIn('handover@example.com', 'password123');
    const previousHolderToken = previousHolder.token;
    await app.beginMagicLink({ email: 'handover@example.com' });
    const link = tokenFromBody(delivered.at(-1)?.body ?? '');

    const owner = await app.completeMagicLink({ token: link });
    // The claim is released so the owner can rename: claimUsername refuses once
    // usernameClaimedAt is set, so inheriting a *claimed* handle left them
    // permanently named by their attacker.
    expect(owner.user.usernameClaimedAt ?? null).toBeNull();
    // The handle itself stays parked on the account. Round 11 also renamed the row to
    // pending-*, which freed 'desirable' for immediate re-registration by the party
    // who had just been signed out — a reviewer demonstrated it, and the owner then
    // met CONFLICT on the handle they were recovering.
    expect(owner.user.username).toBe('desirable');
    await expect(
      app.createLocalUser({
        email: 'notthesquatter@example.com',
        username: 'desirable',
        displayName: 'Third party',
        password: 'password123',
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    // Exclusive to the new holder. Releasing the claim is only a recovery if the
    // party who was just signed out cannot take it straight back — and they are the
    // one person who knows the user id, so an id-keyed claimUsername handed the
    // handle to exactly the wrong caller.
    await expect(app.claimUsername(previousHolderToken, 'desirable')).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
    // Keyed on the session, not on the account: passing the user id must not be
    // accepted as a token. Reverting claimUsername to an id parameter left the pin
    // above green, because a session token is not a user id either way.
    await expect(app.claimUsername(owner.user.id, 'desirable')).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });

    const claimed = await app.claimUsername(owner.token, 'rightful');
    expect(claimed.username).toBe('rightful');
    expect(typeof claimed.usernameClaimedAt).toBe('number');

    // The profile text is retired with the credentials. getPublicProfile serves both
    // fields verbatim and nothing in this wave can edit them, so the previous holder's
    // display name and bio were still being published under the new owner's account —
    // durably, for the rest of the wave. A reviewer pointed out the obvious use for a
    // bio nobody can remove and the mailbox owner cannot rewrite.
    const profile = await app.getPublicProfile('rightful');
    expect(profile.displayName).not.toBe('Squatter');
    expect(profile.bio).not.toContain('Squatter');
    expect(profile.displayName).toBe('rightful');
    expect(profile.bio).toBe('rightful on Tanduna');
  });
  it('still retires a parked profile written under the former product name', async () => {
    // Rows parked before the rename (and the account-transfer SQL functions) carry
    // "<handle> on MULTIPLAYER"; the claim must still treat that bio as the default.
    const { adapters, delivered } = capturingAdapters();
    const app = await createTestApp({ adapters });
    await app.createLocalUser({
      email: 'legacy@example.com',
      username: 'oldhandle',
      displayName: 'Squatter',
      password: 'password123',
    });
    await app.beginMagicLink({ email: 'legacy@example.com' });
    const owner = await app.completeMagicLink({ token: tokenFromBody(delivered.at(-1)?.body ?? '') });
    // Postgres parks through the transfer SQL, which still writes the former name;
    // the file backend writes the current one, so set the legacy text explicitly.
    if (process.env.TEST_PG === '1') {
      await ownerTestPool()!.query("UPDATE users SET bio = 'oldhandle on MULTIPLAYER' WHERE id = $1", [
        owner.user.id,
      ]);
    } else {
      (app as unknown as MultiplayerApp).db.users.find((user) => user.id === owner.user.id)!.bio =
        'oldhandle on MULTIPLAYER';
    }
    expect((await app.getPublicProfile('oldhandle')).bio).toBe('oldhandle on MULTIPLAYER');

    const claimed = await app.claimUsername(owner.token, 'renamed');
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
    const begun = await app.beginGitHubOAuth({});
    const viaProvider = await app.completeGitHubOAuth({
      code: 'mock-code:hashfree',
      state: begun.state,
    });
    // The field used to be required on User, so each of these carried a credential —
    // and not even the same one: in-memory returned the live scrypt hash, Postgres an
    // empty string it invented, because its read helper cannot select the column. One
    // route serializing a user would have published every hash it touched.
    //
    // Signup, sign-in, read, rotation and provider completion. The magic-link completion
    // and the username claim need an unclaimed account, so they are checked in the pin
    // below rather than left to a claim in the notes: an earlier version of this one
    // checked three of these and was described as covering all of them, and two reviewers
    // found separate paths still returning the stored row.
    for (const user of [created, signedIn.user, viewed, refreshed.user, viaProvider.user]) {
      expect(user).toBeTruthy();
      expect(Object.prototype.hasOwnProperty.call(user, 'passwordHash')).toBe(false);
      expect(JSON.stringify(user)).not.toContain('scrypt');
    }
    // Still the right account, and the credential still works.
    expect(viewed?.id).toBe(created.id);
    await expect(app.signIn('nohash@example.com', 'password123')).resolves.toBeTruthy();
  });

  it('hands out a copy of the account, not the row it keeps', async () => {
    const { adapters, delivered } = capturingAdapters();
    const app = await createTestApp({ adapters });
    await app.beginMagicLink({ email: 'copyheld@example.com' });
    const signedIn = await app.completeMagicLink({
      token: tokenFromBody(delivered[0]?.body ?? ''),
    });
    const held = await app.sessionUser(signedIn.token);
    // Rotating here because refresh returns a user too, and it was the one path still
    // handing back the live row. Its object must age the same way the others do.
    const refreshed = await app.refreshSession(signedIn.refreshToken);
    // First-time completion is where the account is born, and on Postgres it is built by
    // spreading a mapped row rather than by the reader the pin above walks.
    for (const user of [signedIn.user, held, refreshed.user]) {
      expect(Object.prototype.hasOwnProperty.call(user, 'passwordHash')).toBe(false);
    }
    // Captured as a string, deliberately. The earlier version compared two objects that
    // were both live — they move together, so the equality held whether or not either was
    // a copy, and a reviewer walked a proxy that forwarded username to the store straight
    // through it. A primitive read before the rename cannot be revised by the rename.
    const before = held?.username ?? '';
    expect(before).toMatch(/^pending-/);
    const claimed = await app.claimUsername(refreshed.token, 'copyheldrenamed');
    expect(claimed.username).toBe('copyheldrenamed');
    expect(Object.prototype.hasOwnProperty.call(claimed, 'passwordHash')).toBe(false);
    // An object already returned must not change underneath its holder. In-memory used to
    // return the live row, so these read as the new handle there and the old one on
    // Postgres — the same call, two rules about time.
    for (const user of [signedIn.user, held, refreshed.user]) {
      expect(user?.username).toBe(before);
      expect(user?.username).not.toBe('copyheldrenamed');
    }
    expect((await app.sessionUser(refreshed.token))?.username).toBe('copyheldrenamed');
  });
});
