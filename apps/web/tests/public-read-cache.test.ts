import { describe, expect, it, vi } from 'vitest';
import type { AppContract } from '@multiplayer/server';
import { cachedPublicRead, PUBLIC_READ_TTL_MS } from '../lib/public-read-cache';
import { countOpenQuests, loadQuestBoard, readQuestFilters } from '../lib/quest-board';

describe('public read cache', () => {
  it('serves one database answer to the board and the landing count across requests', async () => {
    // With Hyperdrive every request builds its own app, so the cache must not be per app.
    const searchPublicQuests = vi.fn(async () => ({ total: 0, quests: [] }));
    const getPublicQuestFacets = vi.fn(async () => ({ open: 0, categories: [] }));
    const requestApp = () => ({ searchPublicQuests, getPublicQuestFacets }) as unknown as AppContract;

    await loadQuestBoard(requestApp(), readQuestFilters({}));
    await loadQuestBoard(requestApp(), readQuestFilters({}));
    await countOpenQuests(requestApp());
    expect(searchPublicQuests).toHaveBeenCalledTimes(1);
    expect(getPublicQuestFacets).toHaveBeenCalledTimes(1);

    // A search is a visitor's own words, so it is read every time and never kept.
    await loadQuestBoard(requestApp(), readQuestFilters({ q: 'parser' }));
    await loadQuestBoard(requestApp(), readQuestFilters({ q: 'parser' }));
    expect(searchPublicQuests).toHaveBeenCalledTimes(3);
  });

  it('reads again after the window and never stores a failure', async () => {
    let clock = 0;
    const now = () => clock;
    const load = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error('database refused the connection'))
      .mockResolvedValueOnce('first')
      .mockResolvedValueOnce('second');

    await expect(cachedPublicRead('k', load, now)).rejects.toThrow('refused');
    await expect(cachedPublicRead('k', load, now)).resolves.toBe('first');
    clock = PUBLIC_READ_TTL_MS - 1;
    await expect(cachedPublicRead('k', load, now)).resolves.toBe('first');
    clock = PUBLIC_READ_TTL_MS + 1;
    await expect(cachedPublicRead('k', load, now)).resolves.toBe('second');
    expect(load).toHaveBeenCalledTimes(3);
  });
});
