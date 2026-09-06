import { describe, expect, it } from 'vitest';
import { createTestApp } from './helpers/test-app.js';

const identity = {
  subject: 'b3ea8226-d1e7-43f9-a01e-93afc5ad2cfa',
  email: 'recovery@example.com',
  displayName: 'Recovery User',
  source: 'email',
  verifiedAt: Date.now() - 1000,
};

describe('Supabase password recovery local sessions', () => {
  it('retires every prior family and refreshed descendant, preserving the replacement and other users', async () => {
    const app = await createTestApp();
    const first = await app.completeSupabaseSignIn({ identity });
    const second = await app.completeSupabaseSignIn({ identity });
    const refreshed = await app.refreshSession(first.refreshToken);
    const unrelated = await app.completeSupabaseSignIn({
      identity: { ...identity, subject: '0532b0f6-6ec3-4539-ad67-bf1426ac1eb4', email: 'other@example.com' },
    });
    const replacement = await app.completeSupabaseSignIn({ identity, passwordRecovery: true });

    for (const previous of [first, second, refreshed]) {
      await expect(app.sessionUser(previous.token)).resolves.toBeNull();
      await expect(app.refreshSession(previous.refreshToken)).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    }
    await expect(app.sessionUser(replacement.token)).resolves.toMatchObject({ id: first.user.id });
    await expect(app.refreshSession(replacement.refreshToken)).resolves.toMatchObject({ user: { id: first.user.id } });
    await expect(app.sessionUser(unrelated.token)).resolves.toMatchObject({ id: unrelated.user.id });
    await expect(app.refreshSession(unrelated.refreshToken)).resolves.toMatchObject({ user: { id: unrelated.user.id } });
  });

  it('ordinary returning sign-in preserves existing families', async () => {
    const app = await createTestApp();
    const first = await app.completeSupabaseSignIn({ identity });
    const second = await app.completeSupabaseSignIn({ identity });
    await expect(app.sessionUser(first.token)).resolves.toMatchObject({ id: first.user.id });
    await expect(app.refreshSession(first.refreshToken)).resolves.toMatchObject({ user: { id: first.user.id } });
    await expect(app.sessionUser(second.token)).resolves.toMatchObject({ id: first.user.id });
  });

  it('invalid recovery identity leaves the existing family usable', async () => {
    const app = await createTestApp();
    const first = await app.completeSupabaseSignIn({ identity });
    await expect(app.completeSupabaseSignIn({
      identity: { ...identity, verifiedAt: Number.NaN }, passwordRecovery: true,
    })).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await expect(app.sessionUser(first.token)).resolves.toMatchObject({ id: first.user.id });
    await expect(app.refreshSession(first.refreshToken)).resolves.toMatchObject({ user: { id: first.user.id } });
  });
});
