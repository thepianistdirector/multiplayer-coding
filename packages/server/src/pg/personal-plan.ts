import { insertGrantsFromPlan } from './authz.js';
import type { PgContext } from './client.js';
import { withService } from './client.js';

/** Idempotently fills the personal FREE entitlement baseline for an account. */
export async function grantPersonalFree(ctx: PgContext, userId: string): Promise<void> {
  await withService(ctx.servicePool, userId, async (tx) => {
    // All account-creation and sign-in repair paths serialize on the account.
    // Keep one canonical current row per personal-FREE key, then fill any
    // missing keys. This also repairs partial and previously duplicated sets.
    const locked = await tx.query<{ lock_user_for_personal_grant: boolean }>(
      'SELECT lock_user_for_personal_grant($1)',
      [userId],
    );
    if (locked.rows[0]?.lock_user_for_personal_grant !== true) return;
    await insertGrantsFromPlan(tx, {
      source: 'personal_plan',
      planKey: 'personal_free',
      subjectType: 'user',
      subjectId: userId,
    });
  });
}
