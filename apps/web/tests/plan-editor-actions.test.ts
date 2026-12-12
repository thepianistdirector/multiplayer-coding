import { DomainError } from '@multiplayer/domain';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readPlan, previewPlan, savePlan } from '../app/projects/[projectSlug]/settings/(work)/plan/actions';

const f = vi.hoisted(() => ({
  actor: vi.fn(), persist: vi.fn(), clear: vi.fn(), revalidate: vi.fn(),
  app: { getQuestPlanCapability: vi.fn(), getQuestPlan: vi.fn(), updateQuestPlan: vi.fn() },
}));
vi.mock('../lib/actor', () => ({ currentActor: f.actor }));
vi.mock('../lib/app-instance', () => ({ getApp: async () => f.app, saveApp: f.persist }));
vi.mock('../lib/public-read-cache', () => ({ clearPublicReadCache: f.clear }));
vi.mock('next/cache', () => ({ revalidatePath: f.revalidate }));

const version = 'a'.repeat(64), digest = 'b'.repeat(64);
const edits = { quests: [{ questId: 'q1', dependsOnQuestIds: ['q2'] }] };
const request = { version, edits: JSON.stringify(edits) };
const receipt = { ...request, digest };
const base = { version, writesEnabled: true, waves: [], quests: [{ questId: 'q1' }], totalQuests: 2, nextOffset: 1 };
const end = { ...base, quests: [{ questId: 'q2' }], nextOffset: null };
const preview = { version, digest, changes: { quests: { q1: { before: { questId: 'q1' }, after: { questId: 'q1', dependsOnQuestIds: ['q2'] } } }, waves: {} } };

describe('the plan editor uses the project guard on every request', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    f.actor.mockResolvedValue({ id: 'owner' });
    f.app.getQuestPlanCapability.mockResolvedValue({ canPreview: true, canSave: true });
    f.app.getQuestPlan.mockResolvedValue(preview);
    f.app.updateQuestPlan.mockResolvedValue({ ...preview, verified: true, version: 'c'.repeat(64) });
  });

  it('loads the complete pinned set and refuses to show a partial, duplicated or changed snapshot', async () => {
    f.app.getQuestPlan.mockResolvedValueOnce(base).mockResolvedValueOnce(end);
    const loaded = await readPlan('atlas');
    expect(loaded).toMatchObject({ status: 'loaded', plan: { version, quests: [{ questId: 'q1' }, { questId: 'q2' }] } });
    expect(f.app.getQuestPlan).toHaveBeenLastCalledWith('owner', 'atlas', { expectedVersion: version, offset: 1, limit: 100 });
    for (const changed of [{ ...end, version: digest }, { ...end, quests: base.quests }, { ...end, quests: [] }, { ...end, nextOffset: 1 }]) {
      f.app.getQuestPlan.mockResolvedValueOnce(base).mockResolvedValueOnce(changed);
      expect((await readPlan('atlas')).status).toBe('conflict');
    }
  });

  it('refuses indirect permissions, anonymous reads, paused saves and malformed review tokens', async () => {
    f.actor.mockResolvedValueOnce(null);
    expect((await readPlan('atlas')).status).toBe('unavailable');
    f.app.getQuestPlanCapability.mockResolvedValue({ canPreview: false, canSave: false });
    expect((await readPlan('atlas')).status).toBe('unavailable');
    expect((await previewPlan('atlas', request)).status).toBe('unavailable');
    expect((await savePlan('atlas', receipt)).status).toBe('unavailable');
    expect(f.app.getQuestPlan).not.toHaveBeenCalled();
    f.app.getQuestPlanCapability.mockResolvedValue({ canPreview: true, canSave: false });
    expect(await previewPlan('atlas', request)).toMatchObject({ status: 'preview', canSave: false });
    expect((await savePlan('atlas', receipt)).status).toBe('paused');
    f.app.getQuestPlanCapability.mockResolvedValue({ canPreview: true, canSave: true });
    for (const invalid of [{ digest: '' }, { version: '123' }, { edits: '[]' }, { edits: '{' }, { edits: '{"force":true}' }])
      expect((await savePlan('atlas', { ...receipt, ...invalid })).status).toBe('invalid');
    expect(f.app.updateQuestPlan).not.toHaveBeenCalled();
    expect(f.persist).not.toHaveBeenCalled();
  });

  it('preserves the original preview after a concurrent edit and requires verified readback', async () => {
    expect(await previewPlan('atlas', request)).toMatchObject({ status: 'preview', preview, canSave: true });
    expect(f.app.getQuestPlan).toHaveBeenCalledWith('owner', 'atlas', { expectedVersion: version, edits });
    expect(f.app.updateQuestPlan).not.toHaveBeenCalled();
    f.app.updateQuestPlan.mockRejectedValueOnce(new DomainError('CONFLICT', 'Private edit'));
    expect(await savePlan('atlas', receipt)).toEqual({ status: 'conflict' });
    expect(f.persist).not.toHaveBeenCalled();
    expect(await savePlan('atlas', receipt)).toEqual({ status: 'saved', version: 'c'.repeat(64) });
    expect(f.app.updateQuestPlan).toHaveBeenLastCalledWith('owner', 'atlas', { expectedVersion: version, edits, previewDigest: digest });
    expect(f.app.getQuestPlan).toHaveBeenCalledTimes(1);
    expect(f.clear).toHaveBeenCalledOnce();
    expect(f.revalidate).toHaveBeenCalledWith('/projects/atlas');
    expect(f.persist).toHaveBeenCalledOnce();
    f.persist.mockRejectedValueOnce(new DomainError('FORBIDDEN', 'unsure after commit'));
    expect(await savePlan('atlas', receipt)).toEqual({ status: 'unknown' });
    f.app.updateQuestPlan.mockResolvedValueOnce({ ...preview, verified: true });
    expect(await savePlan('atlas', receipt)).toEqual({ status: 'unknown' });
    expect(f.app.updateQuestPlan).toHaveBeenCalledTimes(4);
  });
});
