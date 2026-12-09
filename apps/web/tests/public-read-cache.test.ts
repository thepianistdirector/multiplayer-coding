import { describe, expect, it, vi } from 'vitest';
import type { AppContract } from '@multiplayer/server';
import { cachedPublicRead, PUBLIC_READ_TTL_MS } from '../lib/public-read-cache';
import { countOpenQuests, loadQuestBoard, readQuestFilters } from '../lib/quest-board';

describe('public read cache', () => {
  it('serves one database answer to the board and the landing count within the window', async () => {
    const listPublicQuests = vi.fn(async () => []);
    const app = { listPublicQuests } as unknown as AppContract;

    await loadQuestBoard(app, readQuestFilters({}));
    await loadQuestBoard(app, readQuestFilters({ q: 'parser' }));
    await countOpenQuests(app);

    expect(listPublicQuests).toHaveBeenCalledTimes(1);
  });

  it('reads again after the window and never stores a failure', async () => {
    let clock = 0;
    const now = () => clock;
    const owner = {};
    const load = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error('database refused the connection'))
      .mockResolvedValueOnce('first')
      .mockResolvedValueOnce('second');

    await expect(cachedPublicRead(owner, 'k', load, now)).rejects.toThrow('refused');
    await expect(cachedPublicRead(owner, 'k', load, now)).resolves.toBe('first');
    clock = PUBLIC_READ_TTL_MS - 1;
    await expect(cachedPublicRead(owner, 'k', load, now)).resolves.toBe('first');
    clock = PUBLIC_READ_TTL_MS + 1;
    await expect(cachedPublicRead(owner, 'k', load, now)).resolves.toBe('second');
    expect(load).toHaveBeenCalledTimes(3);
  });

  it('keeps each app instance separate', async () => {
    const a = await cachedPublicRead({}, 'k', async () => 'a');
    const b = await cachedPublicRead({}, 'k', async () => 'b');
    expect([a, b]).toEqual(['a', 'b']);
  });
});
