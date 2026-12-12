import { describe, expect, it, vi } from 'vitest';
import { questOutcome } from '../lib/quest-outcome';

const slug = 'atlas';
const repository = { htmlUrl: 'https://github.com/acme/atlas', fullName: 'acme/atlas' };
const url = repository.htmlUrl + '/pull/7';
const pull = { number: 7, authorLogin: 'sora', htmlUrl: url, pullState: 'merged' as const, headSha: 'a'.repeat(40) };
const record = {
  taskId: 'tsk_1', projectSlug: slug, htmlUrl: url, pullNumber: 7, mergedAt: 12345678, recordedAt: 23456789,
  projectName: 'Atlas', questTitle: 'Make a chart',
};

function sample() {
  const getPublicQuestRecords = vi.fn().mockResolvedValue([record]);
  const input = {
    app: { getPublicQuestRecords }, repository, projectSlug: slug, taskId: 'tsk_1',
    publicProject: true, published: true, done: true, claimant: 'river', merged: 1, pulls: [pull],
  };
  return { input, getPublicQuestRecords };
}

describe('the merge on a finished quest', () => {
  it('connects an exact match only, with GitHub authorship separate from the profile', async () => {
    const { input, getPublicQuestRecords } = sample();
    expect(await questOutcome(input)).toEqual({
      number: 7, href: url, author: 'sora', head: pull.headSha,
      record: { mergedAt: record.mergedAt, href: '/u/river#record-title' },
    });
    expect(getPublicQuestRecords.mock.calls).toEqual([['river']]);
  });

  it('does not pick a winner from a limited list or recreate a link under a new repository', async () => {
    const { input, getPublicQuestRecords } = sample();
    for (const override of [
      { done: false }, { merged: 2 }, { merged: 0 }, { pulls: [] }, { pulls: [pull, pull] },
      { pulls: [{ ...pull, pullState: 'open' as const }] }, { pulls: [{ ...pull, number: 2 }] },
      { repository: null }, { repository: { ...repository, htmlUrl: 'https://github.com/acme/replacement' } },
    ]) expect(await questOutcome({ ...input, ...override })).toBeNull();
    expect(getPublicQuestRecords).not.toHaveBeenCalled();
  });

  it('keeps a visible pull separate from its optional public Record', async () => {
    const { input, getPublicQuestRecords } = sample();
    for (const override of [{ publicProject: false }, { published: false }, { claimant: null }]) {
      expect(await questOutcome({ ...input, ...override })).toMatchObject({ href: url, record: null });
    }
    expect(getPublicQuestRecords).not.toHaveBeenCalled();
    for (const fields of [
      { taskId: 'other' }, { projectSlug: 'other' }, { pullNumber: 8 }, { htmlUrl: url + '1' }, { mergedAt: NaN }, { mergedAt: 1e20 },
    ]) {
      getPublicQuestRecords.mockResolvedValueOnce([{ ...record, ...fields }]);
      expect(await questOutcome(input)).toMatchObject({ href: url, record: null });
    }
    getPublicQuestRecords.mockRejectedValueOnce(new Error('profile unavailable'));
    expect(await questOutcome({ ...input, pulls: [{ ...pull, headSha: 'pending', authorLogin: ' ' }] }))
      .toEqual({ number: 7, href: url, author: null, head: null, record: null });
  });
});
