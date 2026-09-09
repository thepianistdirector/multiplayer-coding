import { describe, expect, it, vi } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import { callNeedAction, runNeedAction, type NeedAttempt } from '../lib/project-needs-form';
const fields = {
  kind: 'DEVELOPMENT',
  summary: 'Original entries',
  skills: 'TypeScript',
  destination: '',
};
const attempt: NeedAttempt = {
  kind: 'create',
  actorId: 'owner',
  slug: 'demo',
  requestKey: 'stable-attempt',
  fields,
};
const saved = {
  id: 'need-1',
  revision: 1,
  status: 'OPEN',
  content: {
    kind: 'DEVELOPMENT',
    summary: fields.summary,
    skills: ['TypeScript'],
    destination: { kind: 'PROJECT' },
  },
  destinationAvailable: true,
  destinationUrl: '/projects/demo',
};
function fixture() {
  const app = {
    getPublicProject: vi.fn(async () => ({ id: 'project' })),
    capabilitiesFor: vi.fn(async () => new Set(['project.configure'])),
    publishProjectNeed: vi.fn(async () => ({ need: saved, created: true })),
    updateProjectNeed: vi.fn(async () => saved),
    setProjectNeedStatus: vi.fn(async () => saved),
    getProjectNeed: vi.fn(async () => saved),
    findCreatedProjectNeed: vi.fn(async (): Promise<typeof saved | null> => saved),
  };
  const deps = {
    actorId: vi.fn(async (): Promise<string | null> => 'owner'),
    app: vi.fn(async () => app) as unknown as Parameters<typeof runNeedAction>[2]['app'],
    origin: 'https://tanduna.example',
    revalidate: vi.fn(),
  };
  return { app, deps };
}
describe('needs authoritative actions and recovery', () => {
  it('binds actor before acquiring app or attempting any write', async () => {
    const f = fixture();
    f.deps.actorId.mockResolvedValue('other');
    expect((await runNeedAction(attempt, false, f.deps)).status).toBe('rejected');
    expect(f.deps.app).not.toHaveBeenCalled();
  });
  it('rejects revoked capability without calling a write', async () => {
    const f = fixture();
    f.app.capabilitiesFor.mockResolvedValue(new Set());
    expect((await runNeedAction(attempt, false, f.deps)).status).toBe('rejected');
    expect(f.app.publishProjectNeed).not.toHaveBeenCalled();
  });
  it('Check performs only the creation recovery read, including absent result', async () => {
    const f = fixture();
    f.app.findCreatedProjectNeed.mockResolvedValue(null);
    expect((await runNeedAction(attempt, true, f.deps)).status).toBe('absent');
    expect(f.app.findCreatedProjectNeed).toHaveBeenCalledWith('owner', 'demo', 'stable-attempt');
    expect(f.app.publishProjectNeed).not.toHaveBeenCalled();
    expect(f.deps.revalidate).not.toHaveBeenCalled();
  });
  it('saves typed content and reads back before success/revalidation', async () => {
    const f = fixture();
    expect((await runNeedAction(attempt, false, f.deps)).status).toBe('saved');
    expect(f.app.publishProjectNeed).toHaveBeenCalledWith('owner', 'demo', {
      requestKey: 'stable-attempt',
      content: saved.content,
    });
    expect(f.app.getProjectNeed).toHaveBeenCalledWith('demo', 'need-1', 'owner');
    expect(f.deps.revalidate).toHaveBeenCalledOnce();
  });
  it('does not report confirmation when post-write readback fails', async () => {
    const f = fixture();
    f.app.getProjectNeed.mockRejectedValue(new Error('read unavailable'));
    expect((await runNeedAction(attempt, false, f.deps)).status).toBe('uncertain');
    expect(f.deps.revalidate).not.toHaveBeenCalled();
  });
  it('returns current record when another edit overtakes saved result', async () => {
    const f = fixture();
    f.app.getProjectNeed.mockResolvedValue({ ...saved, revision: 3 });
    expect(await runNeedAction(attempt, false, f.deps)).toMatchObject({
      status: 'current',
      need: { revision: 3 },
    });
  });
  it('preserves original attempt through transport loss and explicit identical retry', async () => {
    const action = vi
      .fn()
      .mockRejectedValueOnce(new Error('lost'))
      .mockResolvedValue({ status: 'saved', message: 'confirmed', need: saved });
    const frozen = structuredClone(attempt);
    expect((await callNeedAction(action, frozen, false)).status).toBe('uncertain');
    const newer = { ...fields, summary: 'Later typed entries' };
    expect((await callNeedAction(action, frozen, false)).status).toBe('saved');
    expect(action.mock.calls[0]?.[0]).toEqual(action.mock.calls[1]?.[0]);
    expect(frozen).toEqual(attempt);
    expect(newer.summary).toBe('Later typed entries');
  });
  it('CAS conflict compares an exact saved ID without rewriting it', async () => {
    const f = fixture();
    f.app.updateProjectNeed.mockRejectedValue(new DomainError('CONFLICT', 'changed'));
    f.app.getProjectNeed.mockResolvedValue({ ...saved, revision: 4 });
    const update: NeedAttempt = {
      kind: 'update',
      actorId: 'owner',
      slug: 'demo',
      id: saved.id,
      expectedRevision: 1,
      fields,
    };
    expect(await runNeedAction(update, false, f.deps)).toMatchObject({
      status: 'current',
      need: { revision: 4 },
    });
    expect(f.app.updateProjectNeed).toHaveBeenCalledOnce();
    expect(f.deps.revalidate).not.toHaveBeenCalled();
  });
  it('status changes do not validate a stale destination and Check does not mutate', async () => {
    const f = fixture();
    const status: NeedAttempt = {
      kind: 'status',
      actorId: 'owner',
      slug: 'demo',
      id: saved.id,
      expectedRevision: 1,
      status: 'CLOSED',
    };
    await runNeedAction(status, true, f.deps);
    expect(f.app.setProjectNeedStatus).not.toHaveBeenCalled();
    await runNeedAction(status, false, f.deps);
    expect(f.app.setProjectNeedStatus).toHaveBeenCalledWith('owner', 'demo', saved.id, {
      expectedRevision: 1,
      status: 'CLOSED',
    });
  });
  it('invalid link stays invalid before publishing and framework controls propagate', async () => {
    const f = fixture();
    expect(
      await runNeedAction(
        { ...attempt, fields: { ...fields, destination: 'https://evil.test/p/demo/tasks/a' } },
        false,
        f.deps,
      ),
    ).toMatchObject({ status: 'invalid', field: 'destination' });
    expect(f.app.publishProjectNeed).not.toHaveBeenCalled();
    const control = { digest: 'NEXT_REDIRECT;replace;/auth' };
    f.app.getPublicProject.mockRejectedValue(control);
    await expect(runNeedAction(attempt, false, f.deps)).rejects.toBe(control);
    await expect(
      callNeedAction(
        async () => {
          throw control;
        },
        attempt,
        false,
      ),
    ).rejects.toBe(control);
  });
  it('recovers a prior creation after a changed payload meets the reserved request key', async () => {
    const f = fixture();
    f.app.publishProjectNeed.mockRejectedValue(
      new DomainError('CONFLICT', 'Request key already used'),
    );
    const corrected = { ...attempt, fields: { ...fields, summary: 'Later corrected entries' } };
    expect(await runNeedAction(corrected, false, f.deps)).toMatchObject({
      status: 'current',
      need: saved,
    });
    expect(f.app.findCreatedProjectNeed).toHaveBeenCalledWith('owner', 'demo', 'stable-attempt');
    expect(f.app.updateProjectNeed).not.toHaveBeenCalled();
    expect(f.deps.revalidate).not.toHaveBeenCalled();
  });
  it('a creation conflict without a readable saved record stays uncertain', async () => {
    const f = fixture();
    f.app.publishProjectNeed.mockRejectedValue(
      new DomainError('CONFLICT', 'Request key already used'),
    );
    f.app.findCreatedProjectNeed.mockResolvedValue(null);
    expect(await runNeedAction(attempt, false, f.deps)).toMatchObject({ status: 'uncertain' });
    f.app.findCreatedProjectNeed.mockRejectedValue(new Error('read unavailable'));
    expect(await runNeedAction(attempt, false, f.deps)).toMatchObject({ status: 'uncertain' });
    const control = { digest: 'NEXT_REDIRECT;replace;/auth' };
    f.app.findCreatedProjectNeed.mockRejectedValue(control);
    await expect(runNeedAction(attempt, false, f.deps)).rejects.toBe(control);
  });
});
