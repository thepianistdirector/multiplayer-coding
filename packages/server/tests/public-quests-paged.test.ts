import { expect, it } from 'vitest';
import { taskPageFixture } from './helpers/task-page-fixture.js';

// TD-401. Exercise the page size used by the web board, including the old 500-row boundary.
it('keeps every open quest in a stable order and filters before paging', async () => {
  const { app } = await taskPageFixture();
  const page = (offset: number, q = '') =>
    app.searchPublicQuests({ q, available: false, limit: 48, offset });
  const { open } = await app.getPublicQuestFacets();
  expect(open).toBeGreaterThan(500);
  const ids: string[] = [];
  for (let offset = 0; offset < open; offset += 48) {
    const result = await page(offset);
    expect(result.total).toBe(open);
    expect(result.quests).toHaveLength(Math.min(48, open - offset));
    ids.push(...result.quests.map(({ task }) => task.id));
  }
  expect(new Set(ids).size).toBe(open);
  expect((await page(480)).quests.map(({ task }) => task.id)).toEqual(ids.slice(480, 528));
  expect(await page(open)).toEqual({ total: open, quests: [] });
  const last = (await page(open - 1)).quests[0]!.task;
  const filtered = await page(0, last.title);
  expect(filtered.total).toBe(1);
  expect(filtered.quests.map(({ task }) => task.id)).toEqual([ids.at(-1)]);
});
