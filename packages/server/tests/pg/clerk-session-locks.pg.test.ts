import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createServicePool } from '@multiplayer/db';
import { requiredDatabaseUrl } from '../helpers/test-app.js';
import { openPgHarness, PG_ENABLED, resetHarness, type PgHarness } from './harness.js';

/*
 * A Clerk sign-out or user deletion that lands while an exchange is issuing its app session must win.
 * The issuing transaction claims the provider session and user first; a revocation waits for it, and
 * a claim after a revocation sees the recorded end. Checked here with two real transactions.
 */

let h: PgHarness;
let service: ReturnType<typeof createServicePool>;

describe.skipIf(!PG_ENABLED)('Clerk session claim and revocation serialize (0061)', () => {
  beforeAll(async () => {
    h = await openPgHarness();
    service = createServicePool(requiredDatabaseUrl(), { max: 3 });
  });
  beforeEach(async () => {
    await resetHarness(h);
  });
  afterAll(async () => {
    await service.end();
  });

  async function revocationWaits(sql: string, params: unknown[]): Promise<boolean> {
    const claim = await service.connect();
    const revoke = await service.connect();
    try {
      await claim.query('BEGIN');
      await claim.query('SELECT claim_external_session($1, $2, $3)', ['clerk', 'sess_a', 'user_first']);
      await revoke.query('BEGIN');
      await revoke.query("SET LOCAL lock_timeout = '300ms'");
      const waited = await revoke.query(sql, params).then(
        () => false,
        (error: { code?: string }) => error.code === '55P03',
      );
      return waited;
    } finally {
      await claim.query('ROLLBACK').catch(() => undefined);
      await revoke.query('ROLLBACK').catch(() => undefined);
      claim.release();
      revoke.release();
    }
  }

  it('a deletion of a user with no row yet waits for a first sign-in in flight', async () => {
    await expect(
      revocationWaits('SELECT revoke_external_sessions($1, NULL, $2, $3)', ['clerk', 'usr_clerk_user_first', 'user_first']),
    ).resolves.toBe(true);
  });

  it('a session end waits for an exchange of that session in flight', async () => {
    await expect(revocationWaits('SELECT revoke_external_sessions($1, $2, NULL, NULL)', ['clerk', 'sess_a'])).resolves.toBe(
      true,
    );
  });

  it('a claim after a recorded end is refused', async () => {
    await service.query('SELECT revoke_external_sessions($1, NULL, $2, $3)', ['clerk', 'usr_clerk_user_gone', 'user_gone']);
    await expect(
      service.query('SELECT claim_external_session($1, $2, $3)', ['clerk', 'sess_b', 'user_gone']),
    ).rejects.toMatchObject({ code: '28000' });
  });
});
