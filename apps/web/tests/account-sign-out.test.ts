import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MultiplayerApp, emptyDatabase, persistDatabase, loadDatabase } from '@multiplayer/server';
import { handleSignOutRequest, SIGNED_OUT_PATH } from '../lib/sign-out';

function request(json = true) {
  return new Request('http://localhost:3000/api/v1/auth/sign-out', {
    method: 'POST',
    headers: { origin: 'http://localhost:3000', ...(json ? { accept: 'application/json' } : { 'content-type': 'application/x-www-form-urlencoded' }) },
    body: '',
  });
}
async function fixture() {
  const app = new MultiplayerApp(emptyDatabase());
  await app.createSeedUser({ id: 'usr_signout', username: 'signout', displayName: 'Sign out fixture', email: 'signout@local.test', password: 'password123' });
  const { token } = await app.signIn('signout@local.test', 'password123');
  return { app, token };
}
describe('ordinary account sign-out', () => {
  it('ends the actual application session durably and clears the browser cookie after persistence', async () => {
    const { app, token } = await fixture();
    const dir = await mkdtemp(path.join(tmpdir(), 'tanduna-signout-'));
    try {
      const file = path.join(dir, 'fixture.json');
      expect(await app.sessionUser(token)).not.toBeNull();
      const response = await handleSignOutRequest(request(), app, () => persistDatabase(app.db, file), token);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ status: 'signed_out', redirectTo: SIGNED_OUT_PATH });
      expect(response.headers.get('set-cookie')).toContain('mp_session=;');
      expect(response.headers.get('set-cookie')).toContain('Max-Age=0');
      expect(await new MultiplayerApp(await loadDatabase(file)).sessionUser(token)).toBeNull();
    } finally { await rm(dir, { recursive: true, force: true }); }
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
  it('keeps the cookie on persistence failure and durably completes a retry', async () => {
    const { app, token } = await fixture();
    const dir = await mkdtemp(path.join(tmpdir(), 'tanduna-signout-retry-'));
    try {
      const file = path.join(dir, 'fixture.json');
      await persistDatabase(app.db, file);
      const response = await handleSignOutRequest(request(), app, async () => { throw new Error('Fixture persistence unavailable'); }, token);
      expect(response.status).toBe(503);
      expect(response.headers.get('set-cookie')).toBeNull();
      expect(await response.json()).toMatchObject({ error: { message: 'Sign out could not be confirmed. Try again.' } });
      expect(await new MultiplayerApp(await loadDatabase(file)).sessionUser(token)).not.toBeNull();
      const retry = await handleSignOutRequest(request(), app, () => persistDatabase(app.db, file), token);
      expect(retry.status).toBe(200);
      expect(retry.headers.get('set-cookie')).toContain('Max-Age=0');
      expect(await new MultiplayerApp(await loadDatabase(file)).sessionUser(token)).toBeNull();
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
});
