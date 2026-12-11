import { describe, expect, it } from 'vitest';
import { clerkIdentity } from './helpers/clerk.js';
import { createTestApp } from './helpers/test-app.js';

describe('onboarding username claim', () => {
  it('claims a valid username once', async () => {
    const app = await createTestApp();
    const session = await app.completeClerkSignIn({ identity: clerkIdentity('onboarder') });
    expect(session.user.usernameClaimedAt).toBeNull();
    const claimed = await app.claimUsername(session.token, ' FreshHandle ');
    expect(claimed.username).toBe('freshhandle');
    expect(claimed.usernameClaimedAt).toEqual(expect.any(Number));
    // Profile text from sign-in is not a transfer marker and must remain custom.
    expect(claimed.displayName).toBe('onboarder');
    expect(claimed.bio).toBe('onboarder on Tanduna');
  });

  it('rejects reserved, invalid, and case-insensitive collisions with the documented errors', async () => {
    const app = await createTestApp();
    await app.createLocalUser({
      email: 'casey@local.test',
      username: 'casey',
      displayName: 'Casey',
      password: 'password123',
    });
    const session = await app.completeClerkSignIn({ identity: clerkIdentity('claimer') });

    await expect(app.claimUsername(session.token, 'admin')).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'Username unavailable',
    });
    await expect(app.claimUsername(session.token, 'x')).rejects.toMatchObject({
      code: 'INVALID_STATE',
      message: 'Invalid username',
    });
    await expect(app.claimUsername(session.token, '1starts_with_digit')).rejects.toMatchObject({
      code: 'INVALID_STATE',
      message: 'Invalid username',
    });
    await expect(app.claimUsername(session.token, 'has space')).rejects.toMatchObject({
      code: 'INVALID_STATE',
      message: 'Invalid username',
    });
    await expect(app.claimUsername(session.token, 'a'.repeat(25))).rejects.toMatchObject({
      code: 'INVALID_STATE',
      message: 'Invalid username',
    });
    await expect(app.claimUsername(session.token, 'Casey')).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'Username unavailable',
    });
  });

  it('rejects a second claim on an already-claimed user', async () => {
    const app = await createTestApp();
    const session = await app.completeClerkSignIn({ identity: clerkIdentity('double') });
    await app.claimUsername(session.token, 'firstclaim');
    await expect(app.claimUsername(session.token, 'secondclaim')).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('refuses a signed-out session, and a user id in place of a session', async () => {
    const app = await createTestApp();
    const session = await app.completeClerkSignIn({ identity: clerkIdentity('signedout') });
    await expect(app.claimUsername(session.user.id, 'byuserid')).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
    await app.signOut(session.token);
    await expect(app.claimUsername(session.token, 'aftersignout')).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
  });

  it('pre-claims local users', async () => {
    const app = await createTestApp();
    const user = await app.createLocalUser({
      email: 'local@local.test',
      username: 'localuser',
      displayName: 'Local',
      password: 'password123',
    });
    expect(user.usernameClaimedAt).toBe(user.createdAt);
  });

  it('rejects reserved and invalid usernames at createLocalUser on both backends', async () => {
    const app = await createTestApp();
    await expect(
      app.createLocalUser({
        email: 'r1@local.test',
        username: 'admin',
        displayName: 'R',
        password: 'password123',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_STATE' });
    await expect(
      app.createLocalUser({
        email: 'r2@local.test',
        username: 'no spaces here',
        displayName: 'R',
        password: 'password123',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_STATE' });
    const mixed = await app.createLocalUser({
      email: 'r3@local.test',
      username: 'MixedCase',
      displayName: 'R',
      password: 'password123',
    });
    expect(mixed.username).toBe('mixedcase');
  });
});
