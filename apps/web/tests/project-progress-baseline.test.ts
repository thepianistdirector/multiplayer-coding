import { describe, expect, it, vi } from 'vitest';
import type { AppContract } from '@multiplayer/server';
import { confirmProgressBaseline, progressBaselineDisplay } from '../lib/project-progress-baseline';

const baseline = { projectId: 'project-a', taskCount: 10, waveCount: 2, confirmedAt: 1_788_800_000_000 };
function fixture() {
  const app = {
    confirmProjectProgressBaseline: vi.fn(async () => ({ baseline, created: true })),
    getProjectProgress: vi.fn(async () => ({ project: { id: 'project-a', slug: 'alpha' }, originalBaseline: baseline })),
  };
  const dependencies = {
    actorId: vi.fn(async () => 'authenticated-user'),
    app: vi.fn(async () => app as unknown as AppContract),
    persist: vi.fn(async () => {}),
    revalidate: vi.fn(),
  };
  const data = new FormData(); data.set('confirmBaseline', 'yes');
  return { app, dependencies, data };
}

describe('original project plan confirmation binding', () => {
  it('requires the deliberate acknowledgement before any authentication or mutation call', async () => {
    const f = fixture(); f.data.delete('confirmBaseline');
    const result = await confirmProgressBaseline('alpha', { status: 'idle' }, f.data, f.dependencies);
    expect(result.status).toBe('error');
    expect(f.dependencies.actorId).not.toHaveBeenCalled();
    expect(f.dependencies.app).not.toHaveBeenCalled();
  });

  it('binds the actor and project from the server and waits for persistence plus matching readback', async () => {
    const f = fixture(); f.data.set('projectSlug', 'other-project'); f.data.set('actorId', 'forged-user');
    let finish!: () => void;
    f.dependencies.persist.mockImplementation(() => new Promise<void>(resolve => { finish = resolve; }));
    const promise = confirmProgressBaseline('alpha', { status: 'saved', projectSlug: 'forged', baseline: { taskCount: 999, waveCount: 99, confirmedAt: 0 } }, f.data, f.dependencies);
    await vi.waitFor(() => expect(f.dependencies.persist).toHaveBeenCalledTimes(1));
    expect(f.app.confirmProjectProgressBaseline).toHaveBeenCalledWith('authenticated-user', 'alpha');
    expect(f.app.getProjectProgress).not.toHaveBeenCalled();
    expect(f.dependencies.revalidate).not.toHaveBeenCalled();
    finish();
    expect(await promise).toEqual({ status: 'saved', projectSlug: 'alpha', baseline: progressBaselineDisplay(baseline) });
    expect(f.app.getProjectProgress).toHaveBeenCalledWith('alpha', 'authenticated-user');
    expect(f.dependencies.revalidate).toHaveBeenCalledWith('alpha');
  });

  it('reports the authoritative existing reference on an idempotent retry', async () => {
    const f = fixture(); f.app.confirmProjectProgressBaseline.mockResolvedValue({ baseline, created: false });
    expect(await confirmProgressBaseline('alpha', { status: 'idle' }, f.data, f.dependencies)).toEqual({ status: 'existing', projectSlug: 'alpha', baseline: progressBaselineDisplay(baseline) });
  });

  it.each(['write', 'persist', 'readback'])('retains an unconfirmed outcome after %s failure', async stage => {
    const f = fixture();
    if (stage === 'write') f.app.confirmProjectProgressBaseline.mockRejectedValue(new Error('denied'));
    if (stage === 'persist') f.dependencies.persist.mockRejectedValue(new Error('disk failed'));
    if (stage === 'readback') f.app.getProjectProgress.mockRejectedValue(new Error('response lost'));
    const result = await confirmProgressBaseline('alpha', { status: 'idle' }, f.data, f.dependencies);
    expect(result).toMatchObject({ status: 'error', projectSlug: 'alpha' });
    expect(result).not.toHaveProperty('baseline');
    expect(f.dependencies.revalidate).not.toHaveBeenCalled();
  });

  it.each(['count', 'project', 'identity'])('rejects mismatched %s readback without invalidating unrelated pages', async change => {
    const f = fixture();
    f.app.getProjectProgress.mockResolvedValue({ project: { id: change === 'identity' ? 'foreign-id' : 'project-a', slug: change === 'project' ? 'foreign' : 'alpha' }, originalBaseline: { ...baseline, taskCount: change === 'count' ? 9 : 10 } });
    expect((await confirmProgressBaseline('alpha', { status: 'idle' }, f.data, f.dependencies)).status).toBe('error');
    expect(f.dependencies.revalidate).not.toHaveBeenCalled();
  });

  it('does not turn framework redirects into an ordinary save error', async () => {
    const f = fixture(); const redirect = Object.assign(new Error('redirect'), { digest: 'NEXT_REDIRECT;replace;/auth/sign-in;307;' });
    f.dependencies.actorId.mockRejectedValue(redirect);
    await expect(confirmProgressBaseline('alpha', { status: 'idle' }, f.data, f.dependencies)).rejects.toBe(redirect);
  });

  it('copies only the public baseline counts/date to the browser', () => {
    const value = { ...baseline, provenance: [{ taskId: 'private-fixture-id' }], createdBy: 'private-fixture-user' };
    expect(progressBaselineDisplay(value)).toEqual({ taskCount: 10, waveCount: 2, confirmedAt: 1_788_800_000_000 });
  });
});
