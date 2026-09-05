import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { hashToken } from '../../src/auth/tokens.js';
import { withActor, withService } from '../../src/pg/client.js';
import { insertUser, openPgHarness, PG_ENABLED, resetHarness, type PgHarness } from './harness.js';

describe('recoverable oauth migration source', () => {
  it('pins service-only staged completion and removes consume-before-exchange', async () => {
    const migration = await readFile(
      new URL('../../../db/migrations/0028_wave2_recoverable_oauth_completion.sql', import.meta.url),
      'utf8',
    );
    expect(migration).toContain('DROP FUNCTION IF EXISTS public.consume_oauth_state(text,bigint)');
    expect(migration).not.toMatch(/CREATE(?: OR REPLACE)? FUNCTION public\.consume_oauth_state\(/);
    for (const signature of [
      'claim_oauth_state(text,text)',
      'release_oauth_state_claim(text,text)',
      'stage_oauth_identity(text,text,text,text,text,text)',
      'consume_staged_oauth_state(text)',
    ]) {
      expect(migration).toContain(`GRANT EXECUTE ON FUNCTION public.${signature} TO app_service`);
      expect(migration).toContain(`REVOKE ALL ON FUNCTION public.${signature} FROM PUBLIC,app_user`);
    }
    expect(migration).toContain('code_verifier=NULL');
    expect(migration).not.toMatch(/access_token|refresh_token|session_token/i);

    const weakened = migration.replace(
      "IF session_user <> 'app_service' THEN",
      "IF false THEN",
    );
    expect(weakened).not.toBe(migration);
    expect(weakened).not.toContain(
      "IF session_user <> 'app_service' THEN\n    RAISE EXCEPTION 'oauth state claim requires app_service'",
    );
  });
});

describe.skipIf(!PG_ENABLED)('auth pg', () => {
  let harness: PgHarness;

  beforeAll(async () => {
    harness = await openPgHarness();
  });

  beforeEach(async () => {
    await resetHarness(harness);
  });

  afterAll(async () => {
    await harness?.close();
  });

  async function seedAuthUsers(): Promise<void> {
    await insertUser(harness.owner, {
      id: 'usr_owner',
      email: 'owner@local.test',
      username: 'owneruser',
    });
    await insertUser(harness.owner, {
      id: 'usr_out',
      email: 'out@local.test',
      username: 'outsider',
    });
  }

  async function waitForBlockedBackend(queryFragment: string): Promise<void> {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const waiting = await harness.owner.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM pg_stat_activity
          WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE $1`,
        [`%${queryFragment}%`],
      );
      if ((waiting.rows[0]?.n ?? 0) > 0) return;
      await new Promise<void>((resolve) => setTimeout(resolve, 10));
    }
    throw new Error(`backend did not block in ${queryFragment}`);
  }

  it('refuses to issue a session on an authorization that predates a transfer', async () => {
    await seedAuthUsers();
    const at = Date.now();
    // The transfer revokes every session for the account, but a completion that was
    // already in flight would insert its own afterwards: the lock only orders the
    // insert, it does not revalidate what the caller decided before it waited. A
    // reviewer reported the shape; I could not reach it through the contract (an
    // account holding an identity is always proven, and a proven account is never
    // transferred), so this pins the guard rather than a live path.
    await withService(harness.app.servicePool, null, (tx) =>
      tx.query('SELECT claim_unverified_account($1, $2, $3)', ['usr_owner', at, 'dead-hash']),
    );
    await expect(
      withActor(harness.app.servicePool, 'usr_owner', (tx) =>
        tx.query('SELECT issue_session($1, $2, $3, $4, $5, NULL, NULL, $6, $7, $8, $5)', [
          'sess_stale',
          'usr_owner',
          hashToken('tok_stale'),
          at + 1,
          at + 600_000,
          at - 1,
          'rft_stale',
          hashToken('rfr_stale'),
        ]),
      ),
      // Raised as 40001 rather than 42501, and so mapped to CONFLICT: a lost race is
      // retryable, and raising it as a permissions error meant the raw driver message
      // escaped to a caller who had done nothing wrong. Asserting the mapped code
      // discriminates well enough — the other ways this statement can fail here (the
      // actor guard, a duplicate id) do not map to CONFLICT — and if the fence is
      // removed the statement simply succeeds and this expectation fails.
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    const stale = await harness.owner.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM sessions WHERE id = 'sess_stale'",
    );
    expect(stale.rows[0]?.count).toBe('0');
    // A decision from a stranger at exactly the transfer instant is refused too. 0021
    // compared with strictly-greater, so a completion that started in the same
    // millisecond as the transfer walked through; the exemption is now the transaction
    // that performed the transfer, which is a fact rather than a clock reading.
    await expect(
      withActor(harness.app.servicePool, 'usr_owner', (tx) =>
        tx.query('SELECT issue_session($1, $2, $3, $4, $5, NULL, NULL, $6, $7, $8, $5)', [
          'sess_tie',
          'usr_owner',
          hashToken('tok_tie'),
          at + 1,
          at + 600_000,
          at,
          'rft_tie',
          hashToken('rfr_tie'),
        ]),
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    // And the completion that performed the transfer still gets its session, in the
    // transaction that earned it. Refusing this one would break the recovery the whole
    // wave is built on, and it is why the comparison could not simply become >=.
    await withService(harness.app.servicePool, 'usr_owner', async (tx) => {
      await tx.query('SELECT claim_unverified_account($1, $2, $3)', [
        'usr_out',
        at,
        'dead-hash-2',
      ]);
      await tx.query('SELECT set_config($1, $2, true)', ['app.user_id', 'usr_out']);
      await tx.query('SELECT issue_session($1, $2, $3, $4, $5, NULL, NULL, $6, $7, $8, $5)', [
        'sess_same_tx',
        'usr_out',
        hashToken('tok_same_tx'),
        at + 1,
        at + 600_000,
        at,
        'rft_same_tx',
        hashToken('rfr_same_tx'),
      ]);
    });
    const sameTx = await harness.owner.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM sessions WHERE id = 'sess_same_tx'",
    );
    expect(sameTx.rows[0]?.count).toBe('1');
    const live = await harness.owner.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM sessions WHERE user_id = 'usr_owner' AND revoked_at IS NULL",
    );
    expect(live.rows[0]?.count).toBe('0');
    // An omitted decision time is refused rather than waved through. This clause was
    // written in round 13 and described in three places, and a reviewer deleted it and
    // watched this test stay green: the fence is a comparison, and `transferred_at >= NULL`
    // is NULL, so a caller who passes nothing walks straight past it. No contract caller
    // can — they all pass Date.now() — but the guard is the last line for a direct SQL
    // caller, and a guard nothing observes is a guard nobody can safely edit.
    await expect(
      withActor(harness.app.servicePool, 'usr_owner', (tx) =>
        tx.query('SELECT issue_session($1, $2, $3, $4, $5, NULL, NULL, NULL, $6, $7, $5)', [
          'sess_null_decided',
          'usr_owner',
          hashToken('tok_null_decided'),
          at + 1,
          at + 600_000,
          'rft_null_decided',
          hashToken('rfr_null_decided'),
        ]),
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    const nullDecided = await harness.owner.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM sessions WHERE id = 'sess_null_decided'",
    );
    expect(nullDecided.rows[0]?.count).toBe('0');
  });

  it('retires the provider identity when an account transfers', async () => {
    await seedAuthUsers();
    const at = Date.now();
    await harness.owner.query(
      `INSERT INTO oauth_identities (id, user_id, provider, provider_user_id, login, created_at)
       VALUES ('oid_prev', 'usr_owner', 'github', 'gh-prev', 'prev', $1)`,
      [at],
    );
    // A provider identity is a credential, and the transfer is the one place that
    // retires credentials — it took the password and the sessions and left this. The
    // consequence is that the party who was just removed signs straight back in, since
    // identity resolution runs before any address check.
    const transferred = await withService(harness.app.servicePool, null, (tx) =>
      tx.query<{ claim_unverified_account: boolean }>(
        'SELECT claim_unverified_account($1, $2, $3) AS claim_unverified_account',
        ['usr_owner', at, 'dead-hash'],
      ),
    );
    expect(transferred.rows[0]?.claim_unverified_account).toBe(true);
    const remaining = await harness.owner.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM oauth_identities WHERE user_id = 'usr_owner'",
    );
    expect(remaining.rows[0]?.count).toBe('0');
    // And the handle stays parked on the account while the claim is released.
    const row = await harness.owner.query<{ username: string; username_claimed_at: string | null }>(
      "SELECT username, username_claimed_at FROM users WHERE id = 'usr_owner'",
    );
    expect(row.rows[0]?.username).toBe('owneruser');
    expect(row.rows[0]?.username_claimed_at).toBeNull();
  });

  it('never lets the login lock hand out a password hash', async () => {
    await seedAuthUsers();
    // 0020 returned the hash and granted EXECUTE to app_user, and its guard is
    // "current_app_user() IS NULL" — so the unauthenticated path was the *allowed* one,
    // and any credential holder could read an arbitrary account's hash by id and hold
    // its row open. A reviewer flagged both halves. The comparison now happens under
    // the lock and only a boolean comes back.
    const gone = await harness.owner.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM pg_proc
        WHERE proname = 'lock_user_password_hash'`,
    );
    expect(gone.rows[0]?.count).toBe('0');
    const wrong = await withService(harness.app.servicePool, null, (tx) =>
      tx.query<{ lock_user_login: boolean }>(
        'SELECT lock_user_login($1, $2) AS lock_user_login',
        ['usr_owner', 'not-the-hash'],
      ),
    );
    expect(wrong.rows[0]?.lock_user_login).toBe(false);
    // Still login-only: an actor holding a session cannot use it as a lock primitive.
    await expect(
      withService(harness.app.servicePool, 'usr_owner', (tx) =>
        tx.query('SELECT lock_user_login($1, $2)', ['usr_out', 'anything']),
      ),
    ).rejects.toThrow(/login-only|42501/i);
    // And app_user cannot reach either half of password login at all. Round 12 stopped
    // the function returning the hash and left it granted, so the lock-any-row-by-id
    // primitive survived — bounded by nothing, since lock_timeout bounds the waiter and
    // not the holder. Asserting has_function_privilege as well as the call, because a
    // guard that only raises still leaves the FOR UPDATE reachable if the guard is ever
    // relaxed, and 0017 taught me that a rejected call proves less than a missing grant.
    for (const fn of ['lock_user_login(text, text)', 'lookup_password_hash_for_login(text)']) {
      const granted = await harness.owner.query<{ ok: boolean }>(
        'SELECT has_function_privilege($1, $2, $3) AS ok',
        ['app_user', fn, 'EXECUTE'],
      );
      expect(granted.rows[0]?.ok).toBe(false);
    }
    await expect(
      withActor(harness.app.pool, null, (tx) =>
        tx.query('SELECT lookup_password_hash_for_login($1)', ['owner@example.com']),
      ),
    ).rejects.toThrow(/permission denied/i);
    // With the grant restored, the in-function guard is what refuses. Asserting only the
    // missing grant left that guard unobserved, so a careless GRANT in a later migration
    // would reopen both functions with nothing failing — which is exactly how 0020 shipped
    // the primitive in the first place. This is the check adopt_user_email already gets.
    for (const fn of [
      'lock_user_login(text, text)',
      'lookup_password_hash_for_login(text)',
    ] as const) {
      await harness.owner.query(`GRANT EXECUTE ON FUNCTION ${fn} TO app_user`);
    }
    try {
      await expect(
        withActor(harness.app.pool, null, (tx) =>
          tx.query('SELECT lock_user_login($1, $2)', ['usr_owner', 'anything']),
        ),
      ).rejects.toThrow(/requires app_service/i);
      await expect(
        withActor(harness.app.pool, 'usr_owner', (tx) =>
          tx.query('SELECT lookup_password_hash_for_login($1)', ['owner@local.test']),
        ),
      ).rejects.toThrow(/requires app_service/i);
    } finally {
      for (const fn of [
        'lock_user_login(text, text)',
        'lookup_password_hash_for_login(text)',
      ] as const) {
        await harness.owner.query(`REVOKE EXECUTE ON FUNCTION ${fn} FROM app_user`);
      }
    }
  });

  it('keeps a privilege flag through an ordinary profile write', async () => {
    await insertUser(harness.owner, {
      id: 'usr_host2',
      email: 'host2@local.test',
      username: 'hostuser',
      isJamHost: true,
      isPlatformAdmin: true,
    });
    await harness.owner.query("UPDATE users SET username_claimed_at = NULL WHERE id = 'usr_host2'");
    // 0019 restored these two from OLD on UPDATE. 0022 rewrote the trigger to add the
    // transfer columns and moved the flag assignment below the INSERT/UPDATE split, which
    // turned "app_user may not set these" into "app_user clears these on every write". A
    // reviewer found it in the catalog. claimUsername is the only app_user UPDATE on the
    // table, so an operator who flags a jam host before that person finishes onboarding
    // loses the flag the moment they claim their handle.
    await withActor(harness.app.pool, 'usr_host2', (tx) =>
      tx.query('UPDATE users SET username = $1, username_claimed_at = $2 WHERE id = $3', [
        'hostuser2',
        Date.now(),
        'usr_host2',
      ]),
    );
    const kept = await harness.owner.query<{ admin: boolean; host: boolean }>(
      "SELECT is_platform_admin AS admin, is_jam_host AS host FROM users WHERE id = 'usr_host2'",
    );
    expect(kept.rows[0]).toEqual({ admin: true, host: true });
    // Preserving OLD is not the same as permitting a write, and this is the half that must
    // not regress while the other is repaired: an explicit escalation is still refused by
    // the column grants, before the trigger is consulted at all.
    await expect(
      withActor(harness.app.pool, 'usr_host2', (tx) =>
        tx.query("UPDATE users SET is_platform_admin = true WHERE id = 'usr_host2'"),
      ),
    ).rejects.toThrow(/permission denied/i);
    // And a row app_user creates is still unprivileged, which is the case 0019 got right.
    // As the row's own actor, because the users INSERT policy only lets an actor create
    // its own row — the shape a signup request has.
    await withActor(harness.app.pool, 'usr_forged2', (tx) =>
      tx.query(
        `INSERT INTO users (id, email, username, display_name, password_hash, bio, locale,
           is_platform_admin, is_jam_host, created_at)
         VALUES ('usr_forged2', 'forged2@local.test', 'forged2', 'Forged', 'x', '', 'en',
           true, true, $1)`,
        [Date.now()],
      ),
    );
    const forged = await harness.owner.query<{ admin: boolean; host: boolean }>(
      "SELECT is_platform_admin AS admin, is_jam_host AS host FROM users WHERE id = 'usr_forged2'",
    );
    expect(forged.rows[0]).toEqual({ admin: false, host: false });
  });

  it('serializes every writer of an address on the same key', async () => {
    await seedAuthUsers();
    // adopt_user_email and insert_unclaimed_user take an advisory lock on the address;
    // createLocalUser did not, so signup was the one writer that could interleave with an
    // adoption instead of queueing behind it. A reviewer's interleaving: the adoption
    // reads "still a placeholder", signup commits the address, and the adoption then finds
    // it taken and leaves the provider account on its synthetic address for good.
    //
    // The key derivation now lives in lock_email_key and this asserts that the function
    // and the literal expression in 0021 contend for the SAME key — the failure mode of a
    // formula copied into a third place is a mutex that quietly stops being one, which no
    // behavioural test would notice.
    const holder = await harness.app.servicePool.connect();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT lock_email_key($1)', ['Mixed@Example.com']);
      await expect(
        withActor(harness.app.pool, null, async (tx) => {
          await tx.query('SET LOCAL lock_timeout = 150');
          await tx.query("SELECT pg_advisory_xact_lock(hashtext(lower('mixed@example.com'))::bigint)");
        }),
        // Contention specifically. `toBeTruthy` accepted any rejection at all, including
        // a typo in the expression under test, which a reviewer pointed out is the one
        // failure this pin exists to distinguish from a real wait. The raw 55P03 does not
        // reach here — client.ts maps it, along with the two serialization codes, to a
        // retryable domain error, which is the whole point of that mapping.
      ).rejects.toMatchObject({ code: 'CONFLICT' });
    } finally {
      await holder.query('ROLLBACK');
      holder.release();
    }
    // And the lock is transaction-scoped, so nothing is left held on the pooled connection.
    // Scoped to this database because pg_locks is instance-wide: unqualified, this counted
    // advisory locks held by every other database on the container and went red whenever a
    // second suite ran beside it. A reviewer proved that by holding a lock in a database
    // this test has never heard of and watching the count rise.
    const held = await harness.owner.query<{ count: string }>(
      `SELECT count(*)::text AS count
         FROM pg_locks
        WHERE locktype = 'advisory'
          AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`,
    );
    expect(held.rows[0]?.count).toBe('0');

    // Signup itself waits on the key. Asserting the formula matches is not the same as
    // asserting createLocalUser takes it, and it is the writer that did not — so this
    // holds the key and shows the insert queueing behind it rather than racing past.
    // The wait is bounded by the role's lock_timeout (3s from 0021), which surfaces as a
    // domain CONFLICT rather than a raw SQLSTATE.
    const blocker = await harness.app.servicePool.connect();
    try {
      await blocker.query('BEGIN');
      await blocker.query('SELECT lock_email_key($1)', ['queued@example.com']);
      await expect(
        harness.app.createLocalUser({
          email: 'queued@example.com',
          username: 'queued',
          displayName: 'Queued',
          password: 'password123',
        }),
      ).rejects.toMatchObject({ code: 'CONFLICT' });
    } finally {
      await blocker.query('ROLLBACK');
      blocker.release();
    }
    // Once the key is free the same signup succeeds, so what was observed is the wait and
    // not a signup that cannot work at all.
    const created = await harness.app.createLocalUser({
      email: 'queued@example.com',
      username: 'queued',
      displayName: 'Queued',
      password: 'password123',
    });
    expect(created.email).toBe('queued@example.com');
  }, 15000);

  it('keeps the transfer record out of reach of a forged write', async () => {
    await seedAuthUsers();
    const at = Date.now();
    // 0021 added transferred_at with a comment claiming the guard trigger did not need to
    // defend it, because app_user holds no column grant. Table-level INSERT covers columns
    // added later, so the comment was wrong twice: once for transferred_at (0022) and
    // again for transferred_xid, which is what the session fence actually compares. A
    // forged pair would exempt an attacker's own issuance from the fence.
    // As the row's own actor, because the users INSERT policy allows an actor to create
    // only its own row — which is exactly the shape a signup request has.
    await withActor(harness.app.pool, 'usr_forge', (tx) =>
      tx.query(
        `INSERT INTO users (id, email, username, display_name, password_hash, bio, locale,
                            is_platform_admin, is_jam_host, created_at, transferred_at,
                            transferred_xid)
         VALUES ('usr_forge', 'forge@example.com', 'forger', 'Forge', 'x', '', 'en',
                 false, false, $1, $1, 99999999)`,
        [at],
      ),
    );
    const forged = await harness.owner.query<{ at: string | null; xid: string | null }>(
      "SELECT transferred_at::text AS at, transferred_xid::text AS xid FROM users WHERE id = 'usr_forge'",
    );
    expect(forged.rows[0]?.at).toBeNull();
    expect(forged.rows[0]?.xid).toBeNull();
    // The UPDATE half is refused outright rather than silently stripped: app_user's UPDATE
    // on users is column-scoped, and neither column is in the list. Two independent
    // defences, and worth separating in the assertion — a grant that is absent is a
    // stronger statement than a trigger that overwrites, and the trigger is what covers
    // the INSERT above, where the grant IS table-level and therefore does reach a column
    // added two migrations later.
    await expect(
      withActor(harness.app.pool, 'usr_forge', (tx) =>
        tx.query(
          "UPDATE users SET transferred_at = $1, transferred_xid = 7 WHERE id = 'usr_forge'",
          [at],
        ),
      ),
    ).rejects.toThrow(/permission denied/i);
    const columns = await harness.owner.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM information_schema.column_privileges
        WHERE grantee = 'app_user' AND table_name = 'users' AND privilege_type = 'UPDATE'
          AND column_name IN ('transferred_at', 'transferred_xid')`,
    );
    expect(columns.rows[0]?.count).toBe('0');
  });

  it('does not hand app_user full DML on a table created after this wave', async () => {
    // 0002 set a default ACL granting app_user arwd on every future table in public, so
    // each new table has needed an explicit REVOKE to be safe and refresh_tokens arrived
    // with an UPDATE nobody chose to give it. 0022 removed the default; this asserts the
    // removal on a table that does not exist yet, which is the only way to observe it.
    await harness.owner.query('CREATE TABLE default_acl_probe (id text primary key)');
    try {
      for (const privilege of ['INSERT', 'UPDATE', 'DELETE', 'SELECT']) {
        const granted = await harness.owner.query<{ ok: boolean }>(
          'SELECT has_table_privilege($1, $2, $3) AS ok',
          ['app_user', 'default_acl_probe', privilege],
        );
        expect(granted.rows[0]?.ok).toBe(false);
      }
    } finally {
      await harness.owner.query('DROP TABLE default_acl_probe');
    }
  });

  it('keeps refresh consumption one-way and the token hash immutable', async () => {
    await seedAuthUsers();
    const at = Date.now();
    await harness.owner.query(
      `INSERT INTO sessions (id, user_id, token, created_at, expires_at)
       VALUES ('sess_rt', 'usr_owner', $1, $2, $3)`,
      [hashToken('tok_rt'), at, at + 600_000],
    );
    await harness.owner.query(
      `INSERT INTO refresh_tokens (id, session_id, token_hash, created_at, expires_at, consumed_at)
       VALUES ('rft_rt', 'sess_rt', 'hash_original', $1, $2, $3)`,
      [at, at + 600_000, at],
    );
    // Session revocation became one-way in 0016; refresh tokens stayed a plain grant.
    // A reviewer showed the consequence and I reproduced it: an actor could set
    // consumed_at back to NULL on its own row and overwrite token_hash with a value it
    // chose, which un-rotates the family and parks a known token beside a live session
    // — precisely the reuse the family revocation exists to detect.
    await expect(
      withActor(harness.app.pool, 'usr_owner', (tx) =>
        tx.query("UPDATE refresh_tokens SET consumed_at = NULL, token_hash = 'planted' WHERE id = 'rft_rt'"),
      ),
    ).rejects.toMatchObject({ code: '42501' });
    const row = await harness.owner.query<{ token_hash: string; consumed_at: string | null }>(
      "SELECT token_hash, consumed_at FROM refresh_tokens WHERE id = 'rft_rt'",
    );
    expect(row.rows[0]?.token_hash).toBe('hash_original');
    expect(row.rows[0]?.consumed_at).not.toBeNull();
  });

  it('keeps adopt_user_email guarded when EXECUTE is restored, and refuses synthetic targets', async () => {
    await seedAuthUsers();
    const at = Date.now();
    await harness.owner.query(
      `INSERT INTO users (id, email, username, display_name, password_hash, bio, locale,
                          is_platform_admin, created_at, username_claimed_at)
       VALUES ('usr_ph', $1, 'pending-adoptpin', 'PH', 'h', '', 'en', false, $2, NULL)`,
      ['gh-adoptpin@placeholder.invalid', at],
    );
    // Deny-by-grant proves only that the grant is missing today. The in-function guard
    // is what holds if a future migration widens EXECUTE, so it is asserted with the
    // grant restored — the same repair three earlier pins needed.
    await harness.owner.query('GRANT EXECUTE ON FUNCTION adopt_user_email(text, text, bigint) TO app_user');
    try {
      await expect(
        withActor(harness.app.pool, 'usr_ph', (tx) =>
          tx.query('SELECT adopt_user_email($1, $2, $3)', ['usr_ph', 'real@example.com', at]),
        ),
      ).rejects.toThrow(/requires app_service|42501/i);
    } finally {
      await harness.owner.query(
        'REVOKE EXECUTE ON FUNCTION adopt_user_email(text, text, bigint) FROM app_user',
      );
    }
    // Adopting the account's own synthetic address passed both of 0020's guards — it is
    // a placeholder, and no *other* account holds it — so the address stayed put and
    // the proof was stamped anyway: a synthetic address marked mailbox-proven.
    const self = await withService(harness.app.servicePool, null, (tx) =>
      tx.query<{ adopt_user_email: boolean }>(
        'SELECT adopt_user_email($1, $2, $3) AS adopt_user_email',
        ['usr_ph', 'gh-adoptpin@placeholder.invalid', at],
      ),
    );
    expect(self.rows[0]?.adopt_user_email).toBe(false);
    const row = await harness.owner.query<{ email: string; email_verified_at: string | null }>(
      "SELECT email, email_verified_at FROM users WHERE id = 'usr_ph'",
    );
    expect(row.rows[0]?.email).toBe('gh-adoptpin@placeholder.invalid');
    expect(row.rows[0]?.email_verified_at).toBeNull();
    // A DIFFERENT synthetic address, which is what actually observes the namespace guard.
    //
    // I claimed a mutation kill here and the claim was wrong: I removed the LIKE guard and
    // the self-equality guard in the same edit, so the failure I saw proved only that one
    // of the two was load-bearing, and the self case is caught by either. A reviewer
    // checked the diff. With a foreign synthetic target, self-equality does not fire and
    // the LIKE guard is the only thing standing between this and a proven placeholder.
    const foreign = await withService(harness.app.servicePool, null, (tx) =>
      tx.query<{ adopt_user_email: boolean }>(
        'SELECT adopt_user_email($1, $2, $3) AS adopt_user_email',
        ['usr_ph', 'gh-someone-else@placeholder.invalid', at],
      ),
    );
    expect(foreign.rows[0]?.adopt_user_email).toBe(false);
    const unmoved = await harness.owner.query<{ email: string; email_verified_at: string | null }>(
      "SELECT email, email_verified_at FROM users WHERE id = 'usr_ph'",
    );
    expect(unmoved.rows[0]?.email).toBe('gh-adoptpin@placeholder.invalid');
    expect(unmoved.rows[0]?.email_verified_at).toBeNull();
  });

  it('refuses to redeem a magic link minted for a synthetic address', async () => {
    await seedAuthUsers();
    const at = Date.now();
    // The contract-level pin next door asserts that beginMagicLink mints nothing for a
    // synthetic address and that signup refuses to register one. It does not redeem
    // anything, so the defence-in-depth check in completeMagicLink — for a token minted
    // before the reservation existed, or by a path that skipped the check — was never
    // observed. A reviewer was right that the title claimed the second half.
    //
    // Minting requires app_service (0013), so this is the only way to reach that guard.
    const token = 'tok_synthetic_probe';
    await withService(harness.app.servicePool, null, (tx) =>
      tx.query('SELECT insert_magic_link_token($1, $2, $3, $4, $5, $6, $7, $8, $9)', [
        'mlt_probe',
        'gh-probe@placeholder.invalid',
        null,
        'sign_in',
        null,
        '/',
        hashToken(token),
        at,
        at + 600_000,
      ]),
    );
    await expect(harness.app.completeMagicLink({ token })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    // The refusal is raised inside the transaction, so the consume rolls back and the row
    // is left unspent — the same shape as the verify-purpose guard, and deliberate: a
    // token that can never redeem is not worth burning, and rolling back keeps the two
    // guards behaving identically. It stays unredeemable on the second attempt, which is
    // the property that matters.
    const consumed = await harness.owner.query<{ consumed_at: string | null }>(
      "SELECT consumed_at FROM magic_link_tokens WHERE id = 'mlt_probe'",
    );
    expect(consumed.rows[0]?.consumed_at).toBeNull();
    await expect(harness.app.completeMagicLink({ token })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    // And nothing was created on the way to the refusal. The rollback assertion above is
    // what kills the mutant, but a reviewer noted this pin never checked the outcome it is
    // named for: a synthetic address must not end up owning an account or a session.
    const leftovers = await harness.owner.query<{ users: string; sessions: string }>(
      `SELECT (SELECT count(*)::text FROM users WHERE email = 'gh-probe@placeholder.invalid') AS users,
              (SELECT count(*)::text FROM sessions s JOIN users u ON u.id = s.user_id
                WHERE u.email = 'gh-probe@placeholder.invalid') AS sessions`,
    );
    expect(leftovers.rows[0]).toEqual({ users: '0', sessions: '0' });
  });

  it('does not spend a step-up link when the stamp cannot be written', async () => {
    const at = Date.now();
    await insertUser(harness.owner, {
      id: 'usr_step',
      email: 'step@local.test',
      username: 'stepuser',
      password: 'password123',
    });
    // A step-up only resolves for a proven address, so prove it the way verification would.
    await harness.owner.query('UPDATE users SET email_verified_at = $1 WHERE id = $2', [
      at,
      'usr_step',
    ]);
    const signedIn = await harness.app.signIn('step@local.test', 'password123');
    const sessionRow = await harness.owner.query<{ id: string }>(
      "SELECT id FROM sessions WHERE user_id = 'usr_step' AND revoked_at IS NULL",
    );
    const sessionId = sessionRow.rows[0]?.id;
    expect(sessionId).toBeTruthy();
    const token = 'tok_stepup_probe';
    await withService(harness.app.servicePool, null, (tx) =>
      tx.query('SELECT insert_magic_link_token($1, $2, $3, $4, $5, $6, $7, $8, $9)', [
        'mlt_stepup',
        'step@local.test',
        'usr_step',
        'reauth',
        sessionId,
        '/',
        hashToken(token),
        at,
        at + 600_000,
      ]),
    );
    // Sign-in became one transaction in round 13; step-up did not, and a reviewer held a
    // lock on sessions to show what that cost. The consume committed, the stamp timed out,
    // and the user was left signed in, not stepped up, holding a link that was already
    // spent — so their only route to a sensitive operation was to request another one.
    const holder = await harness.owner.connect();
    try {
      await holder.query('BEGIN');
      // This one row, not the table. Locking sessions outright reproduced the failure just
      // as well and made everything else that touches the table queue behind it until the
      // lock timeout, which turned one deliberate wait into a spray of unrelated failures.
      // The stamp updates one row by id, so that is the smallest thing that blocks it.
      await holder.query('SELECT id FROM sessions WHERE id = $1 FOR UPDATE', [sessionId]);
      await expect(harness.app.completeMagicLink({ token })).rejects.toMatchObject({
        code: 'CONFLICT',
      });
    } finally {
      await holder.query('ROLLBACK');
      holder.release();
    }
    const unspent = await harness.owner.query<{ consumed_at: string | null }>(
      "SELECT consumed_at FROM magic_link_tokens WHERE id = 'mlt_stepup'",
    );
    expect(unspent.rows[0]?.consumed_at).toBeNull();
    // And the same link works once the contention clears, which is the point of rolling
    // the consume back rather than merely reporting the failure.
    const stepped = await harness.app.completeMagicLink({ token });
    // A step-up returns no new credential — it stamps the session the caller already has,
    // which is why the token field is empty on this arm — so the session the sign-in
    // handed out is the thing to check.
    expect(stepped.token).toBe('');
    expect(stepped.user.id).toBe('usr_step');
    expect(await harness.app.sessionUser(signedIn.token)).toMatchObject({ id: 'usr_step' });
    const stamped = await harness.owner.query<{ reauthenticated_at: string | null }>(
      'SELECT reauthenticated_at FROM sessions WHERE id = $1',
      [sessionId],
    );
    expect(stamped.rows[0]?.reauthenticated_at).not.toBeNull();
  }, 20000);

  it('leaves no live credential behind after a transfer', async () => {
    await seedAuthUsers();
    const at = Date.now();
    await harness.owner.query('UPDATE users SET password_hash = $1 WHERE id = $2', [
      'x',
      'usr_owner',
    ]);
    await harness.owner.query(
      `INSERT INTO sessions (id, user_id, token, created_at, expires_at)
       VALUES ('sess_pre', 'usr_owner', $1, $2, $3)`,
      [hashToken('tok_pre'), at, at + 600_000],
    );
    await harness.owner.query(
      `INSERT INTO refresh_tokens (id, session_id, token_hash, created_at, expires_at)
       VALUES ('rft_pre', 'sess_pre', $1, $2, $3)`,
      [hashToken('rfr_pre'), at, at + 600_000],
    );
    await withService(harness.app.servicePool, null, (tx) =>
      tx.query('SELECT claim_unverified_account($1, $2, $3)', ['usr_owner', at, 'dead-hash']),
    );
    // Hygiene rather than a hole: consume_refresh_token re-reads the parent session and
    // refuses a revoked one, so these rows were already unusable — a reviewer walked the
    // hostile transfer and got UNAUTHORIZED from every one of them. The reason to close it
    // anyway is that the table said "live credential" about a credential that was not, and
    // a later reader believes the table.
    const rows = await harness.owner.query<{ id: string; consumed_at: string | null }>(
      `SELECT r.id, r.consumed_at FROM refresh_tokens r
        JOIN sessions s ON s.id = r.session_id WHERE s.user_id = 'usr_owner'`,
    );
    expect(rows.rows).toHaveLength(1);
    expect(rows.rows[0]?.consumed_at).not.toBeNull();
    await expect(harness.app.refreshSession('rfr_pre')).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
  });

  it('keeps one formula for the address key and no unused delete grant', async () => {
    // 0023 put the derivation in lock_email_key and I wrote that it now lived in one place
    // instead of three. A reviewer read the catalog and found the other two bodies still
    // carrying the literal expression from 0021. The keys agreed, so nothing was broken —
    // but the drift risk I had claimed was closed was still open, and only a catalog
    // assertion can hold that claim honest.
    const bodies = await harness.owner.query<{ proname: string; inlined: boolean }>(
      `SELECT proname, prosrc LIKE '%hashtext%' AS inlined FROM pg_proc
        WHERE proname IN ('adopt_user_email', 'insert_unclaimed_user', 'lock_email_key')
        ORDER BY proname`,
    );
    expect(bodies.rows).toEqual([
      { proname: 'adopt_user_email', inlined: false },
      { proname: 'insert_unclaimed_user', inlined: false },
      { proname: 'lock_email_key', inlined: true },
    ]);
    // And a grant nothing uses is gone. Both tables refuse a DELETE under FORCE ROW LEVEL
    // SECURITY today because neither has a DELETE policy, so this was inert — the cost
    // lands the day someone adds a policy for a good reason and inherits the grant.
    for (const table of ['join_requests', 'project_join_links'] as const) {
      const granted = await harness.owner.query<{ ok: boolean }>(
        'SELECT has_table_privilege($1, $2, $3) AS ok',
        ['app_user', table, 'DELETE'],
      );
      expect(granted.rows[0]?.ok).toBe(false);
    }
  });

  it('lets two first-time clicks on one address queue instead of colliding', async () => {
    // Both tabs consume their own token, both ask whether the address is taken, and both
    // decide to create the account. insert_unclaimed_user takes the address key, so the
    // writes were already serialized — but the *decision* was made before the key was
    // held, so the loser woke up inside a unique-violation on users_email_idx and the
    // caller got a raw 23505 with their own address in the DETAIL line. A reviewer
    // reproduced it by holding the key while two links were redeemed; unforced, the
    // synchronous key derivation usually serializes the two requests and hides it.
    //
    // The key is now taken before the lookup, so the second tab reads the account the
    // first one committed and signs in as a returning user.
    const at = Date.now();
    const rawTokens = ['tok_two_tabs_a', 'tok_two_tabs_b'];
    // Minted directly rather than through beginMagicLink, because the raw token only
    // exists in the delivered mail and this harness has no capture. The rows are identical
    // to what beginMagicLink writes; two live links for one address is ordinary (a second
    // request, or the same mail opened twice).
    await withService(harness.app.servicePool, null, async (tx) => {
      for (const [index, token] of rawTokens.entries()) {
        await tx.query('SELECT insert_magic_link_token($1, $2, $3, $4, $5, $6, $7, $8, $9)', [
          `mlt_two_tabs_${index}`,
          'twotabs@example.com',
          null,
          'sign_in',
          null,
          '/',
          hashToken(token),
          at + index,
          at + 600_000,
        ]);
      }
    });
    const holder = await harness.app.servicePool.connect();
    let settled: Array<PromiseSettledResult<unknown>>;
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT lock_email_key($1)', ['twotabs@example.com']);
      const inFlight = rawTokens.map((token) => harness.app.completeMagicLink({ token }));
      // Long enough for both to reach the key and block on it, which is the interleaving
      // being pinned; releasing before they block would test nothing.
      await new Promise((resolve) => setTimeout(resolve, 250));
      await holder.query('ROLLBACK');
      settled = await Promise.allSettled(inFlight);
    } finally {
      holder.release();
    }
    expect(settled.every((outcome) => outcome.status === 'fulfilled')).toBe(true);
    const results = settled.flatMap((outcome) =>
      outcome.status === 'fulfilled'
        ? [outcome.value as { isNewUser: boolean; user: { id: string } }]
        : [],
    );
    expect(results.map((result) => result.isNewUser).sort()).toEqual([false, true]);
    expect(new Set(results.map((result) => result.user.id)).size).toBe(1);
    // One account for one address, whichever way the two tabs interleaved.
    const accounts = await harness.owner.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM users WHERE email = 'twotabs@example.com'",
    );
    expect(accounts.rows[0]?.count).toBe('1');
  }, 20000);

  it('bounds lock waits on the role, not only on our pool, and reports contention as a domain error', async () => {
    await seedAuthUsers();
    // Round 11 set these as connection options in our pool and I then claimed a stuck
    // holder could no longer cause an outage. Wrong: options bind our own client, so
    // the bound wait applied to exactly the party that was not the threat.
    const config = await harness.owner.query<{ rolconfig: string[] | null }>(
      "SELECT rolconfig FROM pg_roles WHERE rolname = 'app_user'",
    );
    expect((config.rows[0]?.rolconfig ?? []).join(',')).toMatch(/lock_timeout=3s/);
    expect((config.rows[0]?.rolconfig ?? []).join(',')).toMatch(
      /idle_in_transaction_session_timeout=15s/,
    );

    // And the timeout must not escape as a driver error. A reviewer saw a legitimate
    // sign-in surface a raw 55P03 DatabaseError after three seconds; contention is not
    // something the caller can fix by changing their input.
    const blocker = await harness.owner.connect();
    try {
      await blocker.query('BEGIN');
      await blocker.query("SELECT 1 FROM users WHERE id = 'usr_owner' FOR UPDATE");
      await expect(
        withActor(harness.app.pool, 'usr_owner', (tx) =>
          tx.query("SELECT 1 FROM users WHERE id = 'usr_owner' FOR UPDATE"),
        ),
      ).rejects.toMatchObject({ code: 'CONFLICT' });
    } finally {
      await blocker.query('ROLLBACK');
      blocker.release();
    }
  }, 20_000);

  it('never leaves an account holding a provider identity without mailbox proof', async () => {
    // This is the invariant the whole transfer model rests on, and until now nothing
    // stated it. A transfer retires the credentials of an *unproven* account; a
    // reviewer's report about stale authorizations only becomes reachable if an
    // account can hold a provider identity while still unproven, because that is the
    // one combination where "transferable" and "has a live provider credential" would
    // overlap. Every flow that links an identity either proves the address in the same
    // statement or refuses — so the pair must be empty after exercising all of them.
    const begun = await harness.app.beginGitHubOAuth({});
    await harness.app.completeGitHubOAuth({ code: 'mock-code:inv1', state: begun.state });
    const noEmail = await harness.app.beginGitHubOAuth({});
    const placeholderUser = await harness.app.completeGitHubOAuth({
      code: 'mock-code:inv2:noemail',
      state: noEmail.state,
    });
    const adopting = await harness.app.beginGitHubOAuth({});
    await harness.app.completeGitHubOAuth({ code: 'mock-code:inv2', state: adopting.state });
    const stepUp = await harness.app.beginGitHubOAuth({
      reauthSessionToken: placeholderUser.token,
    });
    await harness.app.completeGitHubOAuth({ code: 'mock-code:inv2', state: stepUp.state });
    await harness.app.createLocalUser({
      email: 'invlocal@example.com',
      username: 'invlocal',
      displayName: 'Local',
      password: 'password123',
    });
    const linking = await harness.app.beginGitHubOAuth({});
    // This one must be refused, and with NOT_FOUND. A bare .catch(() => null) here meant
    // the pin passed whether the flow refused an unproven address (the property) or blew
    // up on a typo in the mock code (nothing at all) — a reviewer's point, and the same
    // mistake as a conditional assertion that silently skips.
    // The provider reports the LOCAL account's address (`:as:`), which is the case that
    // matters: an unproven address must not be handed a provider identity. My first
    // attempt at this assertion used a plain mock code, whose address is derived from the
    // login and therefore belongs to nobody — it created a fresh account and resolved,
    // which is how I learned the bare .catch() had been hiding the wrong flow, not just
    // an unasserted one.
    await expect(
      harness.app.completeGitHubOAuth({
        code: 'mock-code:invlocal:as:invlocal@example.com',
        state: linking.state,
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    const violations = await harness.owner.query<{ id: string; email: string }>(
      `SELECT u.id, u.email FROM users u
         JOIN oauth_identities o ON o.user_id = u.id
        WHERE u.email_verified_at IS NULL`,
    );
    expect(violations.rows).toEqual([]);
  });

  it('hides oauth_states and magic_link_tokens from every app_user actor', async () => {
    await seedAuthUsers();
    const at = Date.now();
    await harness.owner.query(
      `INSERT INTO oauth_states (
         id, state_hash, provider, purpose, session_id, redirect_to,
         code_verifier, created_at, expires_at, consumed_at
       ) VALUES ('ost_secret', 'hash_state', 'github', 'sign_in', NULL, '/app',
         'verifier', $1, $2, NULL)`,
      [at, at + 600_000],
    );
    await harness.owner.query(
      `INSERT INTO magic_link_tokens (
         id, email, user_id, purpose, session_id, redirect_to,
         token_hash, created_at, expires_at, consumed_at
       ) VALUES ('mlt_secret', 'owner@local.test', 'usr_owner', 'sign_in', NULL, '/app',
         'hash_mlt', $1, $2, NULL)`,
      [at, at + 900_000],
    );

    // The grant itself is the property. FORCE RLS with no policy returns an empty
    // set whether or not app_user holds SELECT, so asserting "no rows" passes for
    // the wrong reason and stays green if a later migration hands the privilege
    // back — which is the single accident 0017 exists to prevent. Assert the
    // catalog, then assert the read as well.
    for (const table of ['oauth_states', 'magic_link_tokens']) {
      const granted = await harness.owner.query<{ ok: boolean }>(
        "SELECT has_table_privilege('app_user', $1, 'SELECT') AS ok",
        [table],
      );
      expect(granted.rows[0]?.ok, `app_user must not hold SELECT on ${table}`).toBe(false);
    }
    const readAs = async (actor: string | null, table: string): Promise<string[]> => {
      try {
        const result = await withActor(harness.app.pool, actor, (tx) =>
          tx.query<{ id: string }>(`SELECT id FROM ${table} ORDER BY id`),
        );
        return result.rows.map((row) => row.id).sort();
      } catch (error) {
        expect(String(error)).toMatch(/permission denied|row-level security/);
        return [];
      }
    };
    for (const actor of [null, 'usr_out', 'usr_owner']) {
      expect(await readAs(actor, 'oauth_states')).toEqual([]);
      expect(await readAs(actor, 'magic_link_tokens')).toEqual([]);
    }
  });

  it('shows oauth_identities only to the owning user', async () => {
    await seedAuthUsers();
    const at = Date.now();
    await harness.owner.query(
      `INSERT INTO oauth_identities (id, user_id, provider, provider_user_id, login, created_at)
       VALUES
         ('oid_owner', 'usr_owner', 'github', 'gh-1', 'owneruser', $1),
         ('oid_out', 'usr_out', 'github', 'gh-2', 'outsider', $1)`,
      [at],
    );

    const ownerSees = await withActor(harness.app.pool, 'usr_owner', (tx) =>
      tx.query<{ id: string }>('SELECT id FROM oauth_identities ORDER BY id'),
    );
    expect(ownerSees.rows.map((row) => row.id).sort()).toEqual(['oid_owner']);

    const outsiderSees = await withActor(harness.app.pool, 'usr_out', (tx) =>
      tx.query<{ id: string }>('SELECT id FROM oauth_identities ORDER BY id'),
    );
    expect(outsiderSees.rows.map((row) => row.id).sort()).toEqual(['oid_out']);

    const anonSees = await withActor(harness.app.pool, null, (tx) =>
      tx.query<{ id: string }>('SELECT id FROM oauth_identities ORDER BY id'),
    );
    expect(anonSees.rows.map((row) => row.id).sort()).toEqual([]);
  });

  it('denies app_user INSERT into oauth_identities', async () => {
    await seedAuthUsers();
    // The privilege is the property. FORCE RLS with no INSERT policy refuses the
    // write whether or not app_user holds INSERT, so asserting only the refusal
    // passes for the wrong reason and would stay green if a migration handed the
    // grant back — on the table where INSERT is account takeover: bind a provider
    // identity to a victim, then sign in identity-first.
    const granted = await harness.owner.query<{ ok: boolean }>(
      "SELECT has_table_privilege('app_user', 'oauth_identities', 'INSERT') AS ok",
    );
    expect(granted.rows[0]?.ok).toBe(false);
    await expect(
      withActor(harness.app.pool, 'usr_owner', (tx) =>
        tx.query(
          `INSERT INTO oauth_identities (id, user_id, provider, provider_user_id, login, created_at)
           VALUES ('oid_hack', 'usr_owner', 'github', 'gh-hack', 'owneruser', $1)`,
          [Date.now()],
        ),
      ),
    ).rejects.toThrow(/permission denied|42501|row-level security/i);
  });

  it('returns zero rows when claiming expired or already-consumed auth flows', async () => {
    const at = Date.now();
    await harness.owner.query(
      `INSERT INTO oauth_states (
         id, state_hash, provider, purpose, session_id, redirect_to,
         code_verifier, created_at, expires_at, consumed_at
       ) VALUES
         ('ost_expired', $1, 'github', 'sign_in', NULL, '/app', 'v', $2, $3, NULL),
         ('ost_used', $4, 'github', 'sign_in', NULL, '/app', 'v', $2, $5, $2)`,
      [hashToken('oas_expired'), at - 1, at - 1, hashToken('oas_used'), at + 600_000],
    );
    await harness.owner.query(
      `INSERT INTO magic_link_tokens (
         id, email, user_id, purpose, session_id, redirect_to,
         token_hash, created_at, expires_at, consumed_at
       ) VALUES
         ('mlt_expired', 'a@local.test', NULL, 'sign_in', NULL, '/app', $1, $2, $3, NULL),
         ('mlt_used', 'a@local.test', NULL, 'sign_in', NULL, '/app', $4, $2, $5, $2)`,
      [hashToken('mlt_expired'), at - 1, at - 1, hashToken('mlt_used'), at + 900_000],
    );

    const expiredState = await withService(harness.app.servicePool, null, (tx) =>
      tx.query('SELECT id FROM claim_oauth_state($1, $2)', [
        hashToken('oas_expired'),
        hashToken('claim_expired'),
      ]),
    );
    expect(expiredState.rows).toHaveLength(0);
    const usedState = await withService(harness.app.servicePool, null, (tx) =>
      tx.query('SELECT id FROM claim_oauth_state($1, $2)', [
        hashToken('oas_used'),
        hashToken('claim_used'),
      ]),
    );
    expect(usedState.rows).toHaveLength(0);

    const expiredLink = await withActor(harness.app.servicePool, null, (tx) =>
      tx.query('SELECT id FROM consume_magic_link_token($1, $2)', [hashToken('mlt_expired'), at]),
    );
    expect(expiredLink.rows).toHaveLength(0);
    const usedLink = await withActor(harness.app.servicePool, null, (tx) =>
      tx.query('SELECT id FROM consume_magic_link_token($1, $2)', [hashToken('mlt_used'), at]),
    );
    expect(usedLink.rows).toHaveLength(0);
  });

  it('claims, stages, and consumes an OAuth state once', async () => {
    const at = Date.now();
    const stateHash = hashToken('oas_once');
    await harness.owner.query(
      `INSERT INTO oauth_states (
         id, state_hash, provider, purpose, session_id, redirect_to,
         code_verifier, created_at, expires_at, consumed_at
       ) VALUES ('ost_once', $1, 'github', 'sign_in', NULL, '/ok', 'v', $2, $3, NULL)`,
      [stateHash, at, at + 600_000],
    );
    const rawClaim = 'claim_once';
    const claimed = await withService(harness.app.servicePool, null, (tx) =>
      tx.query<{ id: string; redirect_to: string }>(
        'SELECT id, redirect_to FROM claim_oauth_state($1, $2)',
        [stateHash, rawClaim],
      ),
    );
    expect(claimed.rows.map((row) => row.id)).toEqual(['ost_once']);
    await withService(harness.app.servicePool, null, (tx) =>
      tx.query('SELECT stage_oauth_identity($1, $2, $3, $4, $5, $6)', [
        stateHash,
        rawClaim,
        'gh-once',
        'once',
        'once@example.com',
        'Once',
      ]),
    );
    const first = await withService(harness.app.servicePool, null, (tx) =>
      tx.query<{ id: string; redirect_to: string }>(
        'SELECT id, redirect_to FROM consume_staged_oauth_state($1)',
        [stateHash],
      ),
    );
    expect(first.rows.map((row) => row.id).sort()).toEqual(['ost_once']);
    expect(first.rows[0]?.redirect_to).toBe('/ok');
    const second = await withService(harness.app.servicePool, null, (tx) =>
      tx.query('SELECT id FROM consume_staged_oauth_state($1)', [stateHash]),
    );
    expect(second.rows).toHaveLength(0);
  });

  it('refuses a live OAuth claim and permits stale-lease takeover', async () => {
    const started = await harness.app.beginGitHubOAuth({});
    const stateHash = hashToken(started.state);
    const firstClaim = 'claim_first';
    const secondClaim = 'claim_second';
    const first = await withService(harness.app.servicePool, null, (tx) =>
      tx.query('SELECT phase FROM claim_oauth_state($1, $2)', [stateHash, firstClaim]),
    );
    expect(first.rows).toEqual([{ phase: 'pending' }]);
    const live = await withService(harness.app.servicePool, null, (tx) =>
      tx.query('SELECT phase FROM claim_oauth_state($1, $2)', [stateHash, secondClaim]),
    );
    expect(live.rows).toHaveLength(0);

    await harness.owner.query(
      'UPDATE oauth_states SET claim_expires_at=0 WHERE state_hash=$1',
      [stateHash],
    );
    const taken = await withService(harness.app.servicePool, null, (tx) =>
      tx.query('SELECT phase FROM claim_oauth_state($1, $2)', [stateHash, secondClaim]),
    );
    expect(taken.rows).toEqual([{ phase: 'pending' }]);
    const durable = await harness.owner.query<{ claim_hash: string }>(
      'SELECT claim_hash FROM oauth_states WHERE state_hash=$1',
      [stateHash],
    );
    expect(durable.rows[0]?.claim_hash).toBe(hashToken(secondClaim));
  });

  it('persists the magic-link email row and stores only the token hash', async () => {
    await seedAuthUsers();
    // Known and unknown addresses must both leave the same observable trail:
    // spec §9.2 requires the email row, and the raw token must never be at rest.
    for (const address of ['Owner@Local.test', 'Nobody@Local.test']) {
      await harness.app.beginMagicLink({ email: address });
    }

    const emails = await harness.owner.query<{
      to_address: string;
      body: string;
      sent_at: string | null;
    }>(
      'SELECT to_address, body, sent_at FROM emails ORDER BY created_at, id',
    );
    expect(emails.rows.map((row) => row.to_address)).toEqual([
      'owner@local.test',
      'nobody@local.test',
    ]);
    expect(emails.rows.every((row) => row.sent_at != null)).toBe(true);

    const tokens = await harness.owner.query<{ token_hash: string; email: string; user_id: string | null }>(
      'SELECT token_hash, email, user_id FROM magic_link_tokens ORDER BY created_at, id',
    );
    expect(tokens.rows).toHaveLength(2);
    // The unknown address still gets a row, with a null user_id, so the two
    // cases are indistinguishable to the caller.
    expect(tokens.rows.map((row) => row.email)).toEqual(['owner@local.test', 'nobody@local.test']);
    expect(tokens.rows[0]?.user_id).toBe('usr_owner');
    expect(tokens.rows[1]?.user_id).toBeNull();

    for (const [index, row] of emails.rows.entries()) {
      const raw = row.body.split('token=')[1];
      expect(raw).toMatch(/^mlt_/);
      // Hash at rest: the stored value is the hash of the token in the email,
      // and the raw token appears nowhere in the table.
      expect(tokens.rows[index]?.token_hash).toBe(hashToken(raw!));
      const leaked = await harness.owner.query(
        'SELECT id FROM magic_link_tokens WHERE token_hash = $1',
        [raw],
      );
      expect(leaked.rows).toHaveLength(0);
    }
  });

  it('reserves oauth_link_identity for app_service even with a consumed state', async () => {
    await seedAuthUsers();
    const at = Date.now();
    const stateHash = hashToken('oas_service_only');
    await withService(harness.app.servicePool, null, async (tx) => {
      await tx.query('SELECT insert_oauth_state($1, $2, $3, $4, $5, $6, $7, $8, $9)', [
        'ost_service_only',
        stateHash,
        'github',
        'sign_in',
        null,
        '/app',
        'verifier',
        at,
        at + 600_000,
      ]);
    });
    await harness.owner.query('UPDATE oauth_states SET consumed_at=$1 WHERE state_hash=$2', [
      at,
      stateHash,
    ]);

    await expect(
      withActor(harness.app.pool, 'usr_owner', (tx) =>
        tx.query('SELECT oauth_link_identity($1, $2, $3, $4, $5, $6, $7, $8)', [
          'usr_owner',
          'github',
          'gh-forged',
          'owneruser',
          'oid_forged',
          at,
          stateHash,
          at,
        ]),
      ),
    ).rejects.toThrow(/app_service|42501|permission denied/i);

    await withService(harness.app.servicePool, 'usr_owner', (tx) =>
      tx.query('SELECT oauth_link_identity($1, $2, $3, $4, $5, $6, $7, $8)', [
        'usr_owner',
        'github',
        'gh-service',
        'owneruser',
        'oid_service',
        at,
        stateHash,
        at,
      ]),
    );
    const linked = await harness.owner.query<{ user_id: string; provider_user_id: string }>(
      'SELECT user_id, provider_user_id FROM oauth_identities ORDER BY id',
    );
    expect(linked.rows).toEqual([{ user_id: 'usr_owner', provider_user_id: 'gh-service' }]);
  });

  it('keeps the in-function role guard load-bearing even if EXECUTE is re-granted', async () => {
    await seedAuthUsers();
    const at = Date.now();
    const stateHash = hashToken('oas_guard');
    await withService(harness.app.servicePool, null, async (tx) => {
      await tx.query('SELECT insert_oauth_state($1, $2, $3, $4, $5, $6, $7, $8, $9)', [
        'ost_guard',
        stateHash,
        'github',
        'sign_in',
        null,
        '/app',
        'verifier',
        at,
        at + 600_000,
      ]);
    });
    await harness.owner.query('UPDATE oauth_states SET consumed_at=$1 WHERE state_hash=$2', [
      at,
      stateHash,
    ]);

    // The grant and the guard are two independent layers. Testing only the
    // denial cannot tell them apart, so a future careless GRANT would silently
    // reopen the hole. Restore the grant and assert the guard still refuses.
    await harness.owner.query(
      'GRANT EXECUTE ON FUNCTION oauth_link_identity(text, text, text, text, text, bigint, text, bigint) TO app_user',
    );
    try {
      await expect(
        withActor(harness.app.pool, 'usr_owner', (tx) =>
          tx.query('SELECT oauth_link_identity($1, $2, $3, $4, $5, $6, $7, $8)', [
            'usr_owner',
            'github',
            'gh-guarded',
            'owneruser',
            'oid_guarded',
            at,
            stateHash,
            at,
          ]),
        ),
      ).rejects.toThrow(/requires app_service/i);
    } finally {
      await harness.owner.query(
        'REVOKE EXECUTE ON FUNCTION oauth_link_identity(text, text, text, text, text, bigint, text, bigint) FROM app_user',
      );
    }
    const rows = await harness.owner.query('SELECT id FROM oauth_identities');
    expect(rows.rows).toHaveLength(0);
  });

  it('denies app_user the minting and mailbox surfaces outright', async () => {
    await seedAuthUsers();
    const at = Date.now();
    const functionAcl = await harness.owner.query<{
      insert_state_user: boolean;
      claim_state_user: boolean;
      consume_staged_user: boolean;
      release_claim_user: boolean;
      stage_identity_user: boolean;
      mark_sent_user: boolean;
      insert_state_service: boolean;
      claim_state_service: boolean;
      consume_staged_service: boolean;
      release_claim_service: boolean;
      stage_identity_service: boolean;
      mark_sent_service: boolean;
    }>(`SELECT
      has_function_privilege('app_user',
        'insert_oauth_state(text,text,text,text,text,text,text,bigint,bigint)', 'EXECUTE')
        AS insert_state_user,
      has_function_privilege('app_user', 'claim_oauth_state(text,text)', 'EXECUTE')
        AS claim_state_user,
      has_function_privilege('app_user', 'consume_staged_oauth_state(text)', 'EXECUTE')
        AS consume_staged_user,
      has_function_privilege('app_user', 'release_oauth_state_claim(text,text)', 'EXECUTE')
        AS release_claim_user,
      has_function_privilege('app_user',
        'stage_oauth_identity(text,text,text,text,text,text)', 'EXECUTE')
        AS stage_identity_user,
      has_function_privilege('app_user', 'mark_email_sent(text)', 'EXECUTE') AS mark_sent_user,
      has_function_privilege('app_service',
        'insert_oauth_state(text,text,text,text,text,text,text,bigint,bigint)', 'EXECUTE')
        AS insert_state_service,
      has_function_privilege('app_service', 'claim_oauth_state(text,text)', 'EXECUTE')
        AS claim_state_service,
      has_function_privilege('app_service', 'consume_staged_oauth_state(text)', 'EXECUTE')
        AS consume_staged_service,
      has_function_privilege('app_service', 'release_oauth_state_claim(text,text)', 'EXECUTE')
        AS release_claim_service,
      has_function_privilege('app_service',
        'stage_oauth_identity(text,text,text,text,text,text)', 'EXECUTE')
        AS stage_identity_service,
      has_function_privilege('app_service', 'mark_email_sent(text)', 'EXECUTE')
        AS mark_sent_service`);
    expect(functionAcl.rows[0]).toEqual({
      insert_state_user: false,
      claim_state_user: false,
      consume_staged_user: false,
      release_claim_user: false,
      stage_identity_user: false,
      mark_sent_user: false,
      insert_state_service: true,
      claim_state_service: true,
      consume_staged_service: true,
      release_claim_service: true,
      stage_identity_service: true,
      mark_sent_service: true,
    });
    const signatures = await harness.owner.query<{
      legacy_consume: string | null;
      claim_state: string | null;
      release_claim: string | null;
      stage_identity: string | null;
      consume_staged: string | null;
    }>(`SELECT
      to_regprocedure('public.consume_oauth_state(text,bigint)')::text AS legacy_consume,
      to_regprocedure('public.claim_oauth_state(text,text)')::text AS claim_state,
      to_regprocedure('public.release_oauth_state_claim(text,text)')::text AS release_claim,
      to_regprocedure('public.stage_oauth_identity(text,text,text,text,text,text)')::text AS stage_identity,
      to_regprocedure('public.consume_staged_oauth_state(text)')::text AS consume_staged`);
    expect(signatures.rows[0]).toEqual({
      legacy_consume: null,
      claim_state: 'claim_oauth_state(text,text)',
      release_claim: 'release_oauth_state_claim(text,text)',
      stage_identity: 'stage_oauth_identity(text,text,text,text,text,text)',
      consume_staged: 'consume_staged_oauth_state(text)',
    });
    // Caller-chosen secrets are login mints: an app_user able to call these
    // could redeem a token whose plaintext it knows as any address.
    await expect(
      withActor(harness.app.pool, 'usr_owner', (tx) =>
        tx.query('SELECT insert_magic_link_token($1, $2, $3, $4, $5, $6, $7, $8, $9)', [
          'mlt_forged',
          'owner@local.test',
          'usr_owner',
          'sign_in',
          null,
          '/app',
          hashToken('mlt_attacker_knows'),
          at,
          at + 900_000,
        ]),
      ),
    ).rejects.toThrow(/permission denied|42501/i);
    await expect(
      withActor(harness.app.pool, 'usr_owner', (tx) =>
        tx.query('SELECT * FROM consume_staged_oauth_state($1)', [hashToken('oas_forged')]),
      ),
    ).rejects.toThrow(/permission denied|42501/i);
    await expect(
      withActor(harness.app.pool, 'usr_owner', (tx) =>
        tx.query("SELECT mark_email_sent('eml_forged')"),
      ),
    ).rejects.toThrow(/permission denied|42501/i);
    await expect(
      withActor(harness.app.pool, 'usr_owner', (tx) =>
        tx.query('SELECT insert_oauth_state($1, $2, $3, $4, $5, $6, $7, $8, $9)', [
          'ost_forged',
          'forged',
          'github',
          'sign_in',
          null,
          '/app',
          'v',
          at,
          at + 600_000,
        ]),
      ),
    ).rejects.toThrow(/permission denied|42501/i);

    // A hashed token table is pointless if the plaintext is one SELECT away:
    // beginMagicLink renders the raw token into the delivered body.
    await harness.app.beginMagicLink({ email: 'owner@local.test' });
    const stored = await harness.owner.query<{ n: string }>(
      'SELECT count(*)::text AS n FROM emails',
    );
    expect(Number(stored.rows[0]?.n)).toBeGreaterThan(0);
    await expect(
      withActor(harness.app.pool, null, (tx) => tx.query('SELECT body FROM emails')),
    ).rejects.toThrow(/permission denied|42501/i);
    // Stated as the catalog fact as well as the refusal: the refusal above would also
    // be produced by a missing table, and RLS on a granted table produces zero rows
    // rather than an error — so only this line distinguishes "revoked" from "empty".
    const granted = await harness.owner.query<{ granted: boolean }>(
      "SELECT has_table_privilege('app_user', 'emails', 'SELECT') AS granted",
    );
    expect(granted.rows[0]?.granted).toBe(false);
  });

  it('denies app_user self-stamping the step-up flag its own gate trusts', async () => {
    await seedAuthUsers();
    const signedIn = await harness.app.signIn('owner@local.test', 'password123');
    const before = await harness.owner.query<{ n: string }>(
      'SELECT count(*)::text AS n FROM sessions WHERE reauthenticated_at IS NOT NULL',
    );
    expect(before.rows[0]?.n).toBe('0');
    await expect(
      withActor(harness.app.pool, 'usr_owner', (tx) =>
        tx.query('UPDATE sessions SET reauthenticated_at = $1 WHERE user_id = $2', [
          Date.now(),
          'usr_owner',
        ]),
      ),
    ).rejects.toThrow(/permission denied|42501/i);
    // Rotation and revocation still need their columns, so the narrowed grant
    // must not have broken the legitimate session writes.
    const refreshed = await harness.app.refreshSession(signedIn.refreshToken);
    expect(refreshed.token).not.toBe(signedIn.token);
    const after = await harness.owner.query<{ n: string }>(
      'SELECT count(*)::text AS n FROM sessions WHERE reauthenticated_at IS NOT NULL',
    );
    expect(after.rows[0]?.n).toBe('0');
  });
  it('denies app_user every route to a stamped or foreign session row', async () => {
    await seedAuthUsers();
    const at = Date.now();
    // 0014 closed UPDATE ... SET reauthenticated_at. INSERT and DELETE were left
    // table-level, so an actor could insert an already-stamped live session (or
    // delete its own row and re-insert it stamped) and satisfy the step-up gate
    // with no password and no completed auth flow.
    await expect(
      withActor(harness.app.pool, 'usr_owner', (tx) =>
        tx.query(
          `INSERT INTO sessions (id, user_id, token, created_at, expires_at, reauthenticated_at)
           VALUES ('sess_stamped', 'usr_owner', $1, $2, $3, $2)`,
          [hashToken('tok_stamped'), at, at + 600_000],
        ),
      ),
    ).rejects.toThrow(/permission denied/i);

    // The replacement DEFINER hard-wires the trusted columns, so even the
    // sanctioned route cannot produce a pre-stamped session.
    await withActor(harness.app.servicePool, 'usr_owner', (tx) =>
      tx.query('SELECT issue_session($1, $2, $3, $4, $5, NULL, NULL, $4, $6, $7, $5)', [
        'sess_clean',
        'usr_owner',
        hashToken('tok_clean'),
        at,
        at + 600_000,
        'rft_clean',
        hashToken('rfr_clean'),
      ]),
    );
    const stamped = await harness.owner.query(
      'SELECT reauthenticated_at FROM sessions WHERE id = $1',
      ['sess_clean'],
    );
    expect(stamped.rows[0]).toMatchObject({ reauthenticated_at: null });

    // DELETE is gone too: otherwise delete-then-reissue is the same bypass.
    await expect(
      withActor(harness.app.pool, 'usr_owner', (tx) =>
        tx.query('DELETE FROM sessions WHERE id = $1', ['sess_clean']),
      ),
    ).rejects.toThrow(/permission denied/i);
  });

  it('denies app_user any route to asserting its own email verification', async () => {
    await seedAuthUsers();
    const at = Date.now();
    // A self-settable verification flag is not a verification: it would restore
    // the pre-registration takeover in one UPDATE. Two layers refuse it — the
    // column grant (0008 enumerates the writable profile columns) and, behind
    // that, the trigger for anything the grant would ever let through.
    await expect(
      withActor(harness.app.pool, 'usr_owner', (tx) =>
        tx.query('UPDATE users SET email_verified_at = $1 WHERE id = $2', [at, 'usr_owner']),
      ),
    ).rejects.toThrow(/permission denied/i);
    await harness.owner.query('GRANT UPDATE (email_verified_at) ON users TO app_user');
    try {
      await withActor(harness.app.pool, 'usr_owner', (tx) =>
        tx.query('UPDATE users SET email_verified_at = $1 WHERE id = $2', [at, 'usr_owner']),
      );
      const afterUpdate = await harness.owner.query(
        'SELECT email_verified_at FROM users WHERE id = $1',
        ['usr_owner'],
      );
      expect(afterUpdate.rows[0]).toMatchObject({ email_verified_at: null });
    } finally {
      await harness.owner.query('REVOKE UPDATE (email_verified_at) ON users FROM app_user');
    }

    await expect(
      withActor(harness.app.pool, 'usr_owner', (tx) =>
        tx.query('SELECT mark_email_verified($1, $2)', ['usr_owner', at]),
      ),
    ).rejects.toThrow(/permission denied|requires app_service/i);

    // Same for a fresh INSERT: the trigger strips the claim rather than trusting
    // an enumerated column grant that would drift as columns are added.
    await withActor(harness.app.pool, 'usr_self', (tx) =>
      tx.query(
        `INSERT INTO users (id, email, username, display_name, password_hash, bio, locale,
                            is_platform_admin, is_jam_host, created_at, email_verified_at)
         VALUES ('usr_self', 'self@local.test', 'selfclaim', 'Self', 'x', '', 'en',
                 false, false, $1, $1)`,
        [at],
      ),
    );
    const inserted = await harness.owner.query('SELECT email_verified_at FROM users WHERE id = $1', [
      'usr_self',
    ]);
    expect(inserted.rows[0]).toMatchObject({ email_verified_at: null });

    // The proof is tied to the address for trusted roles too. The old trigger wrapped
    // all of its logic in `session_user = app_user`, so an owner/service address change
    // could carry a proof for the previous mailbox onto the new one.
    await harness.owner.query(
      'UPDATE users SET email_verified_at = $1 WHERE id = $2',
      [at, 'usr_owner'],
    );
    await harness.owner.query(
      "UPDATE users SET email = 'owner-moved@local.test', email_verified_at = $1 WHERE id = $2",
      [at + 1, 'usr_owner'],
    );
    const moved = await harness.owner.query(
      'SELECT email, email_verified_at FROM users WHERE id = $1',
      ['usr_owner'],
    );
    expect(moved.rows[0]).toEqual({ email: 'owner-moved@local.test', email_verified_at: null });
  });

  it('keeps the minting guards load-bearing even if EXECUTE is re-granted', async () => {
    await seedAuthUsers();
    const at = Date.now();
    // Same grant-versus-guard split as oauth_link_identity: a deny test alone
    // cannot tell which layer is doing the work.
    const signatures = [
      'insert_magic_link_token(text, text, text, text, text, text, text, bigint, bigint)',
      'insert_oauth_state(text, text, text, text, text, text, text, bigint, bigint)',
      'mark_email_verified(text, bigint)',
    ];
    for (const signature of signatures) {
      await harness.owner.query(`GRANT EXECUTE ON FUNCTION ${signature} TO app_user`);
    }
    await harness.owner.query(
      'GRANT EXECUTE ON FUNCTION claim_oauth_state(text,text), consume_staged_oauth_state(text), mark_email_sent(text) TO app_user',
    );
    try {
      await expect(
        withActor(harness.app.pool, 'usr_owner', (tx) =>
          tx.query('SELECT insert_magic_link_token($1, $2, $3, $4, $5, $6, $7, $8, $9)', [
            'mlt_forged',
            'owner@local.test',
            null,
            'sign_in',
            null,
            '/app',
            hashToken('mlt_known'),
            at,
            at + 600_000,
          ]),
        ),
      ).rejects.toThrow(/requires app_service/i);
      await expect(
        withActor(harness.app.pool, 'usr_owner', (tx) =>
          tx.query('SELECT insert_oauth_state($1, $2, $3, $4, $5, $6, $7, $8, $9)', [
            'ost_forged',
            hashToken('oas_forged'),
            'github',
            'reauth',
            null,
            '/app',
            'verifier',
            at,
            at + 600_000,
          ]),
        ),
      ).rejects.toThrow(/requires app_service/i);
      await expect(
        withActor(harness.app.pool, 'usr_owner', (tx) =>
          tx.query('SELECT mark_email_verified($1, $2)', ['usr_owner', at]),
        ),
      ).rejects.toThrow(/requires app_service/i);
      await expect(
        withActor(harness.app.pool, 'usr_owner', (tx) =>
          tx.query('SELECT * FROM claim_oauth_state($1, $2)', [
            hashToken('oas_forged'),
            'claim_forged',
          ]),
        ),
      ).rejects.toThrow(/requires app_service/i);
      await expect(
        withActor(harness.app.pool, 'usr_owner', (tx) =>
          tx.query("SELECT mark_email_sent('eml_forged')"),
        ),
      ).rejects.toThrow(/requires app_service/i);
    } finally {
      for (const signature of signatures) {
        await harness.owner.query(`REVOKE EXECUTE ON FUNCTION ${signature} FROM app_user`);
      }
      await harness.owner.query(
        'REVOKE EXECUTE ON FUNCTION claim_oauth_state(text,text), consume_staged_oauth_state(text), mark_email_sent(text) FROM app_user',
      );
    }
    const minted = await harness.owner.query('SELECT id FROM magic_link_tokens');
    expect(minted.rows).toHaveLength(0);
  });

  it('recovers a no-email sign-in whose identity link never committed', async () => {
    const started = await harness.app.beginGitHubOAuth({});
    // `mock-code:noemail` is login "noemail" *with* an email — the no-email form
    // is `mock-code:<login>:noemail`. The original version of this pin used the
    // former, so it healed through the verified-email arm and never exercised the
    // synthetic-address recovery it is named for. Three review seats caught it by
    // deleting the recovery lookup and watching this test stay green.
    const first = await harness.app.completeGitHubOAuth({
      state: started.state,
      code: 'mock-code:ghosty:noemail',
    });
    expect(first.user.email).toMatch(/^gh-[0-9a-f]{32}@placeholder\.invalid$/);
    expect(first.user.emailVerifiedAt ?? null).toBeNull();
    // Simulate a legacy or externally damaged partial state: the row exists,
    // the identity does not. Without the deterministic-address lookup
    // this is a permanent lockout, and the previous pin could not see it because
    // the second attempt matched on oauth_identities instead.
    await harness.owner.query('DELETE FROM oauth_identities WHERE user_id = $1', [first.user.id]);
    const retryStart = await harness.app.beginGitHubOAuth({});
    const retry = await harness.app.completeGitHubOAuth({
      state: retryStart.state,
      code: 'mock-code:ghosty:noemail',
    });
    expect(retry.user.id).toBe(first.user.id);
    const users = await harness.owner.query('SELECT id FROM users WHERE email = $1', [
      first.user.email,
    ]);
    expect(users.rows).toHaveLength(1);
  });

  it('sanitizes a stored redirect at completion time, not just at begin', async () => {
    const started = await harness.app.beginGitHubOAuth({ redirectTo: '/app' });
    // Rewrite the stored target to something hostile. Sanitizing only at begin
    // would hand this straight back; the complete-time pass is the layer that
    // holds once a row can be tampered with.
    await harness.owner.query('UPDATE oauth_states SET redirect_to = $1', ['//evil.test/steal']);
    const completed = await harness.app.completeGitHubOAuth({
      state: started.state,
      code: 'mock-code:redirect',
    });
    expect(completed.redirectTo).toBe('/app');
  });
  it('keeps the step-up flag unobtainable even if table privileges are restored', async () => {
    await seedAuthUsers();
    const at = Date.now();
    // Round 4 defended this with grants alone, and the deny test could not tell a
    // missing grant from a real guard — so re-granting INSERT restored the bypass
    // wholesale. The trigger is the invariant; this asserts it survives the grant
    // being handed back.
    await harness.owner.query('GRANT INSERT, UPDATE, DELETE ON sessions TO app_user');
    try {
      await expect(
        withActor(harness.app.pool, 'usr_owner', (tx) =>
          tx.query(
            `INSERT INTO sessions (id, user_id, token, created_at, expires_at, reauthenticated_at)
             VALUES ('sess_regrant', 'usr_owner', $1, $2, $3, $2)`,
            [hashToken('tok_regrant'), at, at + 600_000],
          ),
        ),
      ).rejects.toThrow(/row-level security/i);
      expect(
        (await harness.owner.query("SELECT 1 FROM sessions WHERE id = 'sess_regrant'")).rowCount,
      ).toBe(0);
    } finally {
      await harness.owner.query('REVOKE INSERT, DELETE ON sessions FROM app_user');
      await harness.owner.query('REVOKE UPDATE ON sessions FROM app_user');
    }
  });

  it('reserves account transfer for app_service', async () => {
    await seedAuthUsers();
    const at = Date.now();
    await expect(
      withActor(harness.app.pool, 'usr_owner', (tx) =>
        tx.query('SELECT claim_unverified_account($1::text, $2::bigint, $3::text)', [
          'usr_owner',
          at,
          'dead-hash',
        ]),
      ),
    ).rejects.toThrow(/permission denied|requires app_service/i);
    await harness.owner.query(
      'GRANT EXECUTE ON FUNCTION claim_unverified_account(text, bigint, text) TO app_user',
    );
    try {
      await expect(
        withActor(harness.app.pool, 'usr_owner', (tx) =>
          tx.query('SELECT claim_unverified_account($1::text, $2::bigint, $3::text)', [
            'usr_owner',
            at,
            'dead-hash',
          ]),
        ),
      ).rejects.toThrow(/requires app_service/i);
    } finally {
      await harness.owner.query(
        'REVOKE EXECUTE ON FUNCTION claim_unverified_account(text, bigint, text) FROM app_user',
      );
    }
  });
  it('retries staged identity after local completion rollback without another exchange', async () => {
    const linkFn = 'oauth_link_identity(text, text, text, text, text, bigint, text, bigint)';
    const originalProvider = harness.app.adapters.auth.github;
    let exchanges = 0;
    harness.app.adapters.auth.github = {
      ...originalProvider,
      async exchangeCode(input) {
        exchanges += 1;
        return originalProvider.exchangeCode(input);
      },
    };
    const started = await harness.app.beginGitHubOAuth({});
    try {
      await harness.owner.query(`REVOKE EXECUTE ON FUNCTION ${linkFn} FROM app_service`);
      await expect(
        harness.app.completeGitHubOAuth({ state: started.state, code: 'mock-code:seamuser' }),
      ).rejects.toThrow();
      const leftover = await harness.owner.query(
        `SELECT u.id
           FROM users u
          WHERE u.email = 'seamuser@users.github.mock.invalid'
             OR EXISTS (SELECT 1 FROM sessions s WHERE s.user_id = u.id)`,
      );
      expect(leftover.rows).toHaveLength(0);
      const staged = await harness.owner.query(
        `SELECT consumed_at, code_verifier, claim_hash, staged_provider_user_id
           FROM oauth_states WHERE state_hash=$1`,
        [hashToken(started.state)],
      );
      expect(staged.rows[0]).toMatchObject({
        consumed_at: null,
        code_verifier: null,
        claim_hash: null,
        staged_provider_user_id: 'gh-mock-seamuser',
      });
    } finally {
      await harness.owner.query(`GRANT EXECUTE ON FUNCTION ${linkFn} TO app_service`);
    }

    try {
      const retry = await harness.app.completeGitHubOAuth({
        state: started.state,
        code: 'provider-code-is-not-used-for-staged-completion',
      });
      expect(retry.isNewUser).toBe(true);
      expect(exchanges).toBe(1);
      const identities = await harness.owner.query(
        'SELECT id FROM oauth_identities WHERE user_id = $1',
        [retry.user.id],
      );
      expect(identities.rows).toHaveLength(1);
    } finally {
      harness.app.adapters.auth.github = originalProvider;
    }
  });

  it('maps reauth-start revocation races to stable public outcomes', async () => {
    await insertUser(harness.owner, {
      id: 'usr_start_race',
      email: 'start-race@example.com',
      username: 'startrace',
      password: 'password123',
    });
    // Email step-up is intentionally minted only for an already-verified
    // mailbox. Make this a valid reauth fixture before exercising the
    // session-revocation race below.
    await harness.owner.query('UPDATE users SET email_verified_at = $1 WHERE id = $2', [
      Date.now(),
      'usr_start_race',
    ]);
    const oauthSession = await harness.app.signIn('start-race@example.com', 'password123');
    const magicSession = await harness.app.signIn('start-race@example.com', 'password123');

    const oauthHolder = await harness.owner.connect();
    try {
      await oauthHolder.query('BEGIN');
      await oauthHolder.query('SELECT id FROM sessions WHERE token=$1 FOR UPDATE', [
        hashToken(oauthSession.token),
      ]);
      const starting = harness.app.beginGitHubOAuth({ reauthSessionToken: oauthSession.token });
      await waitForBlockedBackend('insert_oauth_state');
      await oauthHolder.query('UPDATE sessions SET revoked_at=$1 WHERE token=$2', [
        Date.now(),
        hashToken(oauthSession.token),
      ]);
      await oauthHolder.query('COMMIT');
      await expect(starting).rejects.toMatchObject({ code: 'NOT_FOUND', message: 'Not found' });
    } finally {
      await oauthHolder.query('ROLLBACK').catch(() => undefined);
      oauthHolder.release();
    }

    const magicHolder = await harness.owner.connect();
    try {
      await magicHolder.query('BEGIN');
      await magicHolder.query('SELECT id FROM sessions WHERE token=$1 FOR UPDATE', [
        hashToken(magicSession.token),
      ]);
      const starting = harness.app.beginMagicLink({
        email: 'start-race@example.com',
        reauthSessionToken: magicSession.token,
      });
      await waitForBlockedBackend('insert_magic_link_token');
      await magicHolder.query('UPDATE sessions SET revoked_at=$1 WHERE token=$2', [
        Date.now(),
        hashToken(magicSession.token),
      ]);
      await magicHolder.query('COMMIT');
      await expect(starting).resolves.toEqual({ requested: true });
    } finally {
      await magicHolder.query('ROLLBACK').catch(() => undefined);
      magicHolder.release();
    }

    const reauthProofs = await harness.owner.query<{ n: number }>(
      `SELECT (
         (SELECT count(*) FROM oauth_states WHERE purpose='reauth') +
         (SELECT count(*) FROM magic_link_tokens WHERE purpose='reauth')
       )::int AS n`,
    );
    expect(reauthProofs.rows[0]?.n).toBe(0);
  }, 20000);

  it('makes the losing first-time OAuth tab a returning sign-in for the same account', async () => {
    const original = harness.app.adapters.auth.github;
    let arrivals = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    harness.app.adapters.auth.github = {
      mode: 'mock',
      authorizeUrl: (input) => original.authorizeUrl(input),
      async exchangeCode(input) {
        arrivals += 1;
        if (arrivals === 2) release();
        await gate;
        return original.exchangeCode(input);
      },
    };
    try {
      const states = await Promise.all([
        harness.app.beginGitHubOAuth({}),
        harness.app.beginGitHubOAuth({}),
      ]);
      const completed = await Promise.all(
        states.map((state) =>
          harness.app.completeGitHubOAuth({ state: state.state, code: 'mock-code:twotaboauth' }),
        ),
      );
      expect(completed.map((result) => result.isNewUser).sort()).toEqual([false, true]);
      expect(new Set(completed.map((result) => result.user.id)).size).toBe(1);
      const identities = await harness.owner.query(
        "SELECT id FROM oauth_identities WHERE provider_user_id = 'gh-mock-twotaboauth'",
      );
      expect(identities.rows).toHaveLength(1);
    } finally {
      harness.app.adapters.auth.github = original;
    }
  });

  it('heals a verified-account OAuth link race through the service-only SAVEPOINT lookup', async () => {
    const lookupGrant = await harness.owner.query<{ app_user: boolean; app_service: boolean }>(
      `SELECT
         has_function_privilege('app_user', 'lookup_oauth_identity_service(text,text)', 'EXECUTE') AS app_user,
         has_function_privilege('app_service', 'lookup_oauth_identity_service(text,text)', 'EXECUTE') AS app_service`,
    );
    expect(lookupGrant.rows[0]).toEqual({ app_user: false, app_service: true });
    await insertUser(harness.owner, {
      id: 'usr_verified_race',
      email: 'verifiedrace@users.github.mock.invalid',
      username: 'verifiedrace',
    });
    await harness.owner.query('UPDATE users SET email_verified_at = $1 WHERE id = $2', [
      Date.now(),
      'usr_verified_race',
    ]);
    await harness.owner.query(`
      CREATE FUNCTION oauth_identity_test_barrier() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        PERFORM pg_advisory_xact_lock(170025);
        RETURN NEW;
      END
      $$;
      CREATE TRIGGER oauth_identity_test_barrier
        BEFORE INSERT ON oauth_identities
        FOR EACH ROW EXECUTE FUNCTION oauth_identity_test_barrier();
    `);
    const holder = await harness.owner.connect();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT pg_advisory_xact_lock(170025)');
      const states = await Promise.all([
        harness.app.beginGitHubOAuth({}),
        harness.app.beginGitHubOAuth({}),
      ]);
      const completions = states.map((state) =>
        harness.app.completeGitHubOAuth({ state: state.state, code: 'mock-code:verifiedrace' }),
      );
      let observed = false;
      for (let attempt = 0; attempt < 100; attempt += 1) {
        const waiting = await harness.owner.query<{ advisory_waiters: number; active_calls: number }>(
          `SELECT
             count(*) FILTER (
               WHERE wait_event_type = 'Lock' AND wait_event = 'advisory'
             )::int AS advisory_waiters,
             count(*)::int AS active_calls
           FROM pg_stat_activity
            WHERE datname = current_database()
              AND pid <> pg_backend_pid()
              AND state = 'active'
              AND query LIKE '%oauth_link_identity%'`,
        );
        // oauth_link_identity now locks the target user before INSERT. The
        // first completion reaches the trigger's advisory barrier while the
        // second queues on that user row; both calls must be active before the
        // holder releases the barrier.
        if (
          (waiting.rows[0]?.advisory_waiters ?? 0) >= 1 &&
          (waiting.rows[0]?.active_calls ?? 0) >= 2
        ) {
          observed = true;
          break;
        }
        await new Promise<void>((resolve) => setTimeout(resolve, 10));
      }
      expect(observed).toBe(true);
      await holder.query('COMMIT');
      const completed = await Promise.all(completions);
      expect(completed.map((result) => result.isNewUser)).toEqual([false, false]);
      expect(completed.every((result) => result.user.id === 'usr_verified_race')).toBe(true);
      const identities = await harness.owner.query(
        `SELECT id FROM oauth_identities
          WHERE provider = 'github' AND provider_user_id = 'gh-mock-verifiedrace'`,
      );
      expect(identities.rows).toHaveLength(1);
      const sessions = await harness.owner.query(
        `SELECT id FROM sessions WHERE user_id = 'usr_verified_race' AND revoked_at IS NULL`,
      );
      expect(sessions.rows).toHaveLength(2);
    } finally {
      await holder.query('ROLLBACK').catch(() => undefined);
      holder.release();
      await harness.owner.query('DROP TRIGGER IF EXISTS oauth_identity_test_barrier ON oauth_identities');
      await harness.owner.query('DROP FUNCTION IF EXISTS oauth_identity_test_barrier()');
    }
  }, 20000);

  it('rolls back a returning OAuth link and session when proof stamping fails', async () => {
    await harness.app.createLocalUser({
      email: 'proofrollback@users.github.mock.invalid',
      username: 'proofrollback',
      displayName: 'Proof rollback',
      password: 'password123',
    });
    await harness.app.beginMagicLink({ email: 'proofrollback@users.github.mock.invalid' });
    const mail = await harness.owner.query<{ body: string }>(
      `SELECT body FROM emails
        WHERE to_address = 'proofrollback@users.github.mock.invalid'
        ORDER BY created_at DESC LIMIT 1`,
    );
    await harness.app.completeMagicLink({ token: (mail.rows[0]?.body ?? '').split('token=')[1] ?? '' });
    const before = await harness.owner.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM sessions
        WHERE user_id = (SELECT id FROM users WHERE email = 'proofrollback@users.github.mock.invalid')`,
    );
    const stampFn = 'mark_email_verified(text, bigint)';
    try {
      await harness.owner.query(`REVOKE EXECUTE ON FUNCTION ${stampFn} FROM app_service`);
      const started = await harness.app.beginGitHubOAuth({});
      await expect(
        harness.app.completeGitHubOAuth({
          state: started.state,
          code: 'mock-code:proofrollback',
        }),
      ).rejects.toThrow();
    } finally {
      await harness.owner.query(`GRANT EXECUTE ON FUNCTION ${stampFn} TO app_service`);
    }
    const after = await harness.owner.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM sessions
        WHERE user_id = (SELECT id FROM users WHERE email = 'proofrollback@users.github.mock.invalid')`,
    );
    expect(after.rows[0]?.n).toBe(before.rows[0]?.n);
    const linked = await harness.owner.query(
      "SELECT id FROM oauth_identities WHERE provider_user_id = 'gh-mock-proofrollback'",
    );
    expect(linked.rows).toHaveLength(0);
  });

  it('treats a failed local personal grant as nonfatal and heals it on password sign-in', async () => {
    try {
      await harness.owner.query('REVOKE INSERT ON entitlement_grants FROM app_service');
      await expect(
        harness.app.createLocalUser({
          email: 'grantheal@example.com',
          username: 'grantheal',
          displayName: 'Grant heal',
          password: 'password123',
        }),
      ).resolves.toMatchObject({ email: 'grantheal@example.com' });
    } finally {
      await harness.owner.query('GRANT INSERT ON entitlement_grants TO app_service');
    }
    const before = await harness.owner.query(
      "SELECT id FROM entitlement_grants WHERE subject_type = 'user' AND subject_id = (SELECT id FROM users WHERE email = 'grantheal@example.com')",
    );
    expect(before.rows).toHaveLength(0);
    await expect(harness.app.signIn('grantheal@example.com', 'password123')).resolves.toMatchObject({
      user: { email: 'grantheal@example.com' },
    });
    const healed = await harness.owner.query(
      `SELECT key FROM entitlement_grants
        WHERE subject_type = 'user'
          AND subject_id = (SELECT id FROM users WHERE email = 'grantheal@example.com')
          AND source = 'personal_plan' AND plan_key = 'personal_free'`,
    );
    expect(healed.rows.map((row) => row.key).sort()).toEqual([
      'max_external_active_builder',
      'max_owned_active_projects',
      'max_personal_runners',
    ]);

    await harness.owner.query(
      `DELETE FROM entitlement_grants
        WHERE subject_type = 'user'
          AND subject_id = (SELECT id FROM users WHERE email = 'grantheal@example.com')
          AND source = 'personal_plan' AND plan_key = 'personal_free'
          AND key = 'max_personal_runners'`,
    );
    await Promise.all([
      harness.app.signIn('grantheal@example.com', 'password123'),
      harness.app.signIn('grantheal@example.com', 'password123'),
    ]);
    const converged = await harness.owner.query<{ key: string; n: string }>(
      `SELECT key, count(*)::text AS n FROM entitlement_grants
        WHERE subject_type = 'user'
          AND subject_id = (SELECT id FROM users WHERE email = 'grantheal@example.com')
          AND source = 'personal_plan' AND plan_key = 'personal_free'
          AND starts_at = 0 AND expires_at IS NULL
        GROUP BY key ORDER BY key`,
    );
    expect(converged.rows).toEqual([
      { key: 'max_external_active_builder', n: '1' },
      { key: 'max_owned_active_projects', n: '1' },
      { key: 'max_personal_runners', n: '1' },
    ]);
  });
  it('creates the account and its mailbox proof in one write', async () => {
    // Four review seats reproduced the old shape by revoking this grant: the user
    // row committed unproven, so the retry was an unverified address match that the
    // verified-claim guard refuses, and that GitHub account was locked out for good.
    // Nothing on the sign-in path may depend on this function any more.
    const stampFn = 'mark_email_verified(text, bigint)';
    try {
      await harness.owner.query(`REVOKE EXECUTE ON FUNCTION ${stampFn} FROM app_service`);
      const started = await harness.app.beginGitHubOAuth({});
      const completed = await harness.app.completeGitHubOAuth({
        state: started.state,
        code: 'mock-code:atomicuser',
      });
      expect(typeof completed.user.emailVerifiedAt).toBe('number');
      const row = await harness.owner.query<{ email_verified_at: string | null }>(
        "SELECT email_verified_at FROM users WHERE email = 'atomicuser@users.github.mock.invalid'",
      );
      expect(row.rows[0]?.email_verified_at).not.toBeNull();
      expect(completed.user.emailVerifiedAt).toBe(Number(row.rows[0]?.email_verified_at));
    } finally {
      await harness.owner.query(`GRANT EXECUTE ON FUNCTION ${stampFn} TO app_service`);
    }
  });

  it('reserves unclaimed-account creation for app_service', async () => {
    // A consumed OAuth state proves a provider callback, not user-scoped authority
    // to choose an arbitrary mailbox. Both state handling and account creation are
    // trusted service operations, and this pin keeps the latter from drifting open.
    const fn =
      'insert_unclaimed_user(text, text, text, text, text, text, text, bigint, bigint)';
    const args = [
      'usr_forged',
      'victim@users.github.mock.invalid',
      'pending-forged',
      'Forged',
      'hash',
      'bio',
      'en',
      1,
      1,
    ];
    const call = () =>
      withActor(harness.app.pool, 'usr_owner', (tx) =>
        tx.query('SELECT insert_unclaimed_user($1, $2, $3, $4, $5, $6, $7, $8, $9)', args),
      );
    await expect(call()).rejects.toThrow(/permission denied|requires app_service/i);
    // Re-granted, so the refusal has to come from the in-function guard rather
    // than the missing privilege. Four seats reported that the deny-only version
    // stayed green after the guard was deleted — this is the primitive that mints
    // a *proven* account at an arbitrary address, so a later CREATE OR REPLACE
    // dropping the guard must not pass unnoticed.
    await harness.owner.query(`GRANT EXECUTE ON FUNCTION ${fn} TO app_user`);
    try {
      await expect(call()).rejects.toThrow(/requires app_service/i);
      const forged = await harness.owner.query("SELECT id FROM users WHERE id = 'usr_forged'");
      expect(forged.rows).toHaveLength(0);
    } finally {
      await harness.owner.query(`REVOKE EXECUTE ON FUNCTION ${fn} FROM app_user`);
    }

    const before = await harness.owner.query<{ db_now: string }>(
      `SELECT (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint AS db_now`,
    );
    await withService(harness.app.servicePool, null, (tx) =>
      tx.query('SELECT insert_unclaimed_user($1, $2, $3, $4, $5, $6, $7, $8, $9)', [
        'usr_authoritative_time',
        'authoritative-time@local.test',
        'pending-authoritative',
        'Authoritative',
        'hash',
        '',
        'en',
        -9_999_999_999_999,
        9_999_999_999_999,
      ]),
    );
    const stored = await harness.owner.query<{
      created_at: string;
      email_verified_at: string | null;
      db_now: string;
    }>(
      `SELECT created_at, email_verified_at,
              (pg_catalog.date_part('epoch', pg_catalog.clock_timestamp()) * 1000)::bigint AS db_now
         FROM users WHERE id = $1`,
      ['usr_authoritative_time'],
    );
    expect(Number(stored.rows[0]?.created_at)).toBeGreaterThanOrEqual(
      Number(before.rows[0]?.db_now),
    );
    expect(Number(stored.rows[0]?.created_at)).toBeLessThanOrEqual(
      Number(stored.rows[0]?.db_now),
    );
    expect(Number(stored.rows[0]?.email_verified_at)).toBe(Number(stored.rows[0]?.created_at));
  });

  it('strips privilege flags from anything app_user writes', async () => {
    // Backstop for the contract-level fix: even with the type door closed, INSERT
    // on users is a table-level grant, so the untrusted role could ask for an
    // administrator row directly and then issue itself a session for it. That is
    // not the recorded "impersonate a known user" residual — it needs no existing
    // account.
    const at = Date.now();
    await withActor(harness.app.pool, 'usr_flags', (tx) =>
      tx.query(
        `INSERT INTO users (
           id, email, username, display_name, password_hash, bio, locale,
           is_platform_admin, is_jam_host, created_at, username_claimed_at
         ) VALUES ('usr_flags', 'flags@example.com', 'flagsuser', 'Flags', 'hash', 'bio', 'en',
                   true, true, $1, $1)`,
        [at],
      ),
    );
    const row = await harness.owner.query<{ is_platform_admin: boolean; is_jam_host: boolean }>(
      "SELECT is_platform_admin, is_jam_host FROM users WHERE id = 'usr_flags'",
    );
    expect(row.rows[0]).toEqual({ is_platform_admin: false, is_jam_host: false });

    // And the same row cannot be promoted afterwards. Two defences answer here —
    // the column is outside app_user's UPDATE grant, and the trigger strips it —
    // so either a refusal or a silent no-op is correct; the flag staying false is
    // the property.
    await withActor(harness.app.pool, 'usr_flags', (tx) =>
      tx.query("UPDATE users SET is_platform_admin = true WHERE id = 'usr_flags'"),
    ).catch(() => undefined);
    const after = await harness.owner.query<{ is_platform_admin: boolean }>(
      "SELECT is_platform_admin FROM users WHERE id = 'usr_flags'",
    );
    expect(after.rows[0]?.is_platform_admin).toBe(false);

    // The trusted seeding door is reserved, and the reservation is in the function
    // rather than in the grant: re-granted, it must still refuse. Deny-only, this
    // assertion stayed green with the guard deleted, because the missing EXECUTE
    // refused first.
    const flagsFn = 'set_user_platform_flags(text, boolean, boolean)';
    const callFlags = () =>
      withActor(harness.app.pool, 'usr_flags', (tx) =>
        tx.query('SELECT set_user_platform_flags($1, true, false)', ['usr_flags']),
      );
    await expect(callFlags()).rejects.toThrow(/permission denied|requires app_service/i);
    await harness.owner.query(`GRANT EXECUTE ON FUNCTION ${flagsFn} TO app_user`);
    try {
      await expect(callFlags()).rejects.toThrow(/requires app_service/i);
      const stillFalse = await harness.owner.query<{ is_platform_admin: boolean }>(
        "SELECT is_platform_admin FROM users WHERE id = 'usr_flags'",
      );
      expect(stillFalse.rows[0]?.is_platform_admin).toBe(false);
    } finally {
      await harness.owner.query(`REVOKE EXECUTE ON FUNCTION ${flagsFn} FROM app_user`);
    }
  });
  it('holds the user row so a password sign-in cannot outrun the transfer', async () => {
    // Deterministic version of the concurrency finding. Five seats reproduced it
    // by widening the window inside the transfer; a plain Promise.all does not,
    // which is why the contract-level pin passed while the lock was missing.
    //
    // The sleep goes *after* the lock, so the fix is what makes this pass: a
    // sign-in that starts during the sleep must block on the row rather than read
    // the old password hash and insert its session after the revoke. That session
    // would survive on an account that is now proven, and a proven account can
    // never be transferred again — so the two parties would share it permanently.
    const original = await harness.owner.query<{ def: string }>(
      "SELECT pg_get_functiondef(oid) AS def FROM pg_proc WHERE proname = 'claim_unverified_account'",
    );
    const definition = original.rows[0]?.def;
    expect(definition).toBeTruthy();

    await harness.app.createLocalUser({
      email: 'locked@example.com',
      username: 'lockeduser',
      displayName: 'Locked',
      password: 'password123',
    });
    await harness.app.beginMagicLink({ email: 'locked@example.com' });
    const mail = await harness.owner.query<{ body: string }>(
      "SELECT body FROM emails WHERE to_address = 'locked@example.com' ORDER BY created_at DESC LIMIT 1",
    );
    const token = (mail.rows[0]?.body ?? '').split('token=')[1] ?? '';
    expect(token).toMatch(/^mlt_/);

    const delayedDefinition = (definition ?? '').replace(
      'PERFORM 1 FROM public.users u WHERE u.id=p_user_id FOR UPDATE;',
      'PERFORM 1 FROM public.users u WHERE u.id=p_user_id FOR UPDATE; PERFORM pg_sleep(1.5);',
    );
    expect(delayedDefinition).not.toBe(definition);
    await harness.owner.query(delayedDefinition);
    try {
      const transfer = harness.app.completeMagicLink({ token });
      await new Promise((resolve) => setTimeout(resolve, 400));
      const raced = await harness.app.signIn('locked@example.com', 'password123').then(
        (value) => ({ status: 'fulfilled' as const, value }),
        (error: unknown) => ({ status: 'rejected' as const, error }),
      );
      const completed = await transfer;

      expect(typeof completed.user.emailVerifiedAt).toBe('number');
      // Stated as a count rather than as "if the sign-in happened, its token is
      // dead". Both outcomes are correct — the sign-in may be refused under the lock,
      // or issued and revoked — so a conditional assertion silently skips whenever
      // the other branch is taken, which is how the dead `if (reauthToken)` arm hid
      // for two rounds. What must never hold is a second live session.
      const live = await harness.owner.query<{ token: string }>(
        'SELECT token FROM sessions WHERE user_id = $1 AND revoked_at IS NULL',
        [completed.user.id],
      );
      expect(live.rows).toHaveLength(1);
      expect(live.rows[0]?.token).toBe(hashToken(completed.token));
      // The count above is the assertion. This only records which branch ran, so the
      // conditional cannot quietly become the whole check again.
      if (raced.status === 'rejected') {
        expect(['UNAUTHORIZED', 'CONFLICT']).toContain(
          (raced.error as { code?: unknown } | null)?.code,
        );
      } else {
        expect(await harness.app.sessionUser(raced.value.token)).toBeNull();
      }
      expect((await harness.app.sessionUser(completed.token))?.id).toBe(completed.user.id);
    } finally {
      await harness.owner.query(definition ?? '');
    }
  }, 20000);
});
