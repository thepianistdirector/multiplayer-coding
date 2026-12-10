import { describe, expect, it, vi } from 'vitest';
import { handleSignOutRequest, SIGNED_OUT_PATH } from '../lib/sign-out';
import { createTestApp } from '../../../packages/server/tests/helpers/test-app';

function request(json = true) {
  return new Request('http://localhost:3000/api/v1/auth/sign-out', {
    method: 'POST',
    headers: { origin: 'http://localhost:3000', ...(json ? { accept: 'application/json' } : { 'content-type': 'application/x-www-form-urlencoded' }) },
    body: '',
  });
}
async function fixture() {
  const app = await createTestApp();
  await app.createSeedUser({ id: 'usr_signout', username: 'signout', displayName: 'Sign out fixture', email: 'signout@local.test', password: 'password123' });
  const { token } = await app.signIn('signout@local.test', 'password123');
  return { app, token };
}
describe('ordinary account sign-out', () => {
  it('ends the actual application session and clears the browser cookie after saving', async () => {
    const { app, token } = await fixture();
    expect(await app.sessionUser(token)).not.toBeNull();
    const save = vi.fn(async () => {});
    const response = await handleSignOutRequest(request(), app, save, token);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'signed_out', redirectTo: SIGNED_OUT_PATH });
    expect(response.headers.get('set-cookie')).toContain('mp_session=;');
    expect(response.headers.get('set-cookie')).toContain('Max-Age=0');
    expect(save).toHaveBeenCalledOnce();
    expect(await app.sessionUser(token)).toBeNull();
  });
  it('supports a native form and repeated sign-out of an already ended session', async () => {
    const { app, token } = await fixture();
    await app.signOut(token);
    const response = await handleSignOutRequest(request(false), app, async () => {}, token);
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(SIGNED_OUT_PATH);
    expect(response.headers.get('set-cookie')).toContain('Max-Age=0');
    expect((await handleSignOutRequest(request(), app, async () => {}, null)).status).toBe(200);
  });
  it('keeps the cookie and the session when sign-out fails, and completes a retry', async () => {
    const { app, token } = await fixture();
    vi.spyOn(app, 'signOut').mockRejectedValueOnce(new Error('Fixture database unavailable'));
    const response = await handleSignOutRequest(request(), app, async () => {}, token);
    expect(response.status).toBe(503);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(await response.json()).toMatchObject({ error: { message: 'Sign out could not be confirmed. Try again.' } });
    expect(await app.sessionUser(token)).not.toBeNull();
    const retry = await handleSignOutRequest(request(), app, async () => {}, token);
    expect(retry.status).toBe(200);
    expect(retry.headers.get('set-cookie')).toContain('Max-Age=0');
    expect(await app.sessionUser(token)).toBeNull();
  });
  it('keeps the cookie when saving fails after the session ended', async () => {
    const { app, token } = await fixture();
    const response = await handleSignOutRequest(request(), app, async () => { throw new Error('Fixture persistence unavailable'); }, token);
    expect(response.status).toBe(503);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect((await handleSignOutRequest(request(), app, async () => {}, token)).status).toBe(200);
  });
});
