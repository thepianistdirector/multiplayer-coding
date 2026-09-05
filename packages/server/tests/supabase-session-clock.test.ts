import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTestApp } from './helpers/test-app.js';

describe.skipIf(process.env.TEST_PG !== '1')('Supabase hosted session clock', () => {
  afterEach(() => vi.restoreAllMocks());

  it('completes first and returning sign-in when the application clock runs ahead', async () => {
    const app = await createTestApp();
    const actualNow = Date.now.bind(Date);
    const identity = {
      subject: '4c6c2c35-718b-4511-af6d-c6ef1c709e97',
      email: 'clock-builder@example.com',
      displayName: 'Clock Builder',
      source: 'github',
      verifiedAt: actualNow() - 1000,
    };
    vi.spyOn(Date, 'now').mockImplementation(() => actualNow() + 90_000);
    const first = await app.completeSupabaseSignIn({ identity });
    const returning = await app.completeSupabaseSignIn({ identity });
    expect(first.isNewUser).toBe(true);
    expect(returning.isNewUser).toBe(false);
    expect(returning.user.id).toBe(first.user.id);
    expect(first.redirectTo).toBe('/auth/onboarding');
    await expect(app.sessionUser(first.token)).resolves.toMatchObject({ id: first.user.id });
    await expect(app.sessionUser(returning.token)).resolves.toMatchObject({ id: first.user.id });
  });
});
