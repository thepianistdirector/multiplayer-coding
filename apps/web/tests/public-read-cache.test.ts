import { describe, expect, it, vi } from 'vitest';
import type { AppContract } from '@multiplayer/server';
import { cachedPublicRead, PUBLIC_READ_TTL_MS } from '../lib/public-read-cache';
import { countOpenQuests, loadQuestBoard, readQuestFilters } from '../lib/quest-board';

describe('public read cache', () => {
  it('serves one database answer to the board and the landing count across requests', async () => {
    // With Hyperdrive every request builds its own app, so the cache must not be per app.
    const listPublicQuests = vi.fn(async () => []);
    const requestApp = () => ({ listPublicQuests }) as unknown as AppContract;

    await loadQuestBoard(requestApp(), readQuestFilters({}));
    await loadQuestBoard(requestApp(), readQuestFilters({ q: 'parser' }));
    await countOpenQuests(requestApp());

    expect(listPublicQuests).toHaveBeenCalledTimes(1);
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
