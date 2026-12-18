import { GAUNTLET_DEFAULT_SIZE_CLASS, GAUNTLET_SIZE_BUDGETS, GAUNTLET_SIZE_CLASSES, type GauntletSizeClass, type TaskRevisionFields } from '@multiplayer/domain';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectTestRepository, createTestApp, testQuery, type TestApp } from './helpers/test-app.js';

const fields = (title: string): TaskRevisionFields => ({
  title, goal: `Goal of ${title}`, body: 'Saved instructions.', acceptanceCriteria: ['Done'],
  repositoryId: null, baseSha: null, allowedPaths: ['src/**'], prohibitedPaths: [], requiredCommands: ['pnpm test'],
  networkPolicy: 'none', secretScope: [], maxExecutionPermissions: [], expectedArtifactType: 'pull_request',
});

/** Every open public quest of the fixture, in creation order, with the size its maintainer saved (null: none). */
const QUESTS: readonly (readonly [project: 'alpha' | 'beta', title: string, saved: GauntletSizeClass | null])[] = [
  ['alpha', 'Alpha small', 'S'],
  ['alpha', 'Alpha medium', 'M'],
  ['alpha', 'Alpha default', null],
  ['alpha', 'Alpha waiting', null],
  ['alpha', 'Alpha large', 'L'],
  ['alpha', 'Alpha held', null],
  ['beta', 'Beta default', null],
  ['beta', 'Beta raised', 'S'],
  ['beta', 'Beta large', 'L'],
];
/** The size the quest page states: the saved class, or the Gauntlet's default when no rules are saved. */
const sizeOf = (title: string) => QUESTS.find(([, name]) => name === title)![2] ?? GAUNTLET_DEFAULT_SIZE_CLASS;
const HELD = ['Alpha held'];
const WAITING = ['Alpha waiting'];

describe('the size filter of the public quest board', () => {
  let app: TestApp;
  const ids: Record<string, string> = {};

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    app = await createTestApp();
    await app.createSeedUser({ id: 'owner', email: 'owner@local.test', username: 'owner', displayName: 'Owner', password: 'password123' });
    const projects: Record<string, string> = {};
    for (const slug of ['alpha', 'beta']) {
      projects[slug] = (await app.createSeedProject('owner', { name: slug, slug, tagline: 'Fixture', descriptionMarkdown: 'Fixture', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' })).id;
      await connectTestRepository(projects[slug]!, 'owner');
    }
    let minute = 0;
    for (const [slug, title, saved] of QUESTS) {
      vi.setSystemTime(Date.UTC(2026, 11, 10, 12, minute++));
      const task = await app.createTask('owner', projects[slug]!, fields(title), { publish: true });
      ids[title] = task.id;
      if (saved) await app.setQuestGauntletSettings('owner', slug, task.id, { sizeClass: saved, maxChangedLines: null, budgetReason: null });
    }
    // A raised line budget keeps the quest in its saved size class.
    await app.setQuestGauntletSettings('owner', 'beta', ids['Beta raised']!, { sizeClass: 'S', maxChangedLines: 900, budgetReason: 'Migration plus UI' });
    await testQuery("UPDATE projects SET category = CASE slug WHEN 'beta' THEN 'science' ELSE 'tools' END");
    await app.claimTask('owner', ids['Alpha held']!);
    await testQuery('UPDATE quest_plan_release SET enabled=true');
    const plan = await app.getQuestPlan('owner', 'alpha', {});
    if (!('quests' in plan)) throw new Error('Expected the quest plan page');
    const edits = { quests: [{ questId: ids['Alpha waiting']!, dependsOnQuestIds: [ids['Alpha small']!] }] };
    const preview = await app.getQuestPlan('owner', 'alpha', { expectedVersion: plan.version, edits });
    if (!('digest' in preview)) throw new Error('Expected a quest plan preview');
    await app.updateQuestPlan('owner', 'alpha', { expectedVersion: plan.version, edits, previewDigest: preview.digest });

    // Never on the public board, whatever the size: a draft, and a quest of a private project.
    await app.createTask('owner', projects.alpha!, fields('Alpha draft'));
    const hidden = await app.createSeedProject('owner', { name: 'secret', slug: 'secret', tagline: 'Fixture', descriptionMarkdown: '', visibility: 'PRIVATE', kind: 'OPEN_SOURCE' });
    await connectTestRepository(hidden.id, 'owner');
    await app.createTask('owner', hidden.id, fields('Secret default'), { publish: true });
  });
  afterEach(async () => {
    vi.useRealTimers();
    await testQuery('UPDATE quest_plan_release SET enabled=false');
  });

  const read = (query: { size?: GauntletSizeClass | ''; available?: boolean; q?: string; category?: string; limit?: number; offset?: number } = {}) =>
    app.searchPublicQuests({ q: '', available: false, limit: 50, offset: 0, ...query });
  const titles = async (query: Parameters<typeof read>[0] = {}) => (await read(query)).quests.map((quest) => quest.task.title);
  const open = QUESTS.map(([, title]) => title);
  const ready = open.filter((title) => !HELD.includes(title) && !WAITING.includes(title));

  it.each([
    ['every open quest', false, open],
    ['only quests ready to claim', true, ready],
  ])('splits %s into S, M and L with none missing and none twice', async (_label, available, expected) => {
    const all = await read({ available });
    expect(all.quests.map((quest) => quest.task.title).sort()).toEqual([...expected].sort());
    expect(all.total).toBe(expected.length);

    const bySize = new Map<GauntletSizeClass, Awaited<ReturnType<typeof read>>>();
    for (const size of GAUNTLET_SIZE_CLASSES) bySize.set(size, await read({ available, size }));
    for (const size of GAUNTLET_SIZE_CLASSES) {
      const page = bySize.get(size)!;
      const wanted = expected.filter((title) => sizeOf(title) === size);
      expect(page.quests.map((quest) => quest.task.title).sort(), `size ${size}`).toEqual(wanted.sort());
      expect(page.total, `total of size ${size}`).toBe(wanted.length);
      // The card states the size it was filtered by.
      expect(new Set(page.quests.map((quest) => quest.sizeClass)), `cards of size ${size}`).toEqual(new Set(wanted.length ? [size] : []));
    }
    // The exact union: sorted with repeats kept, so a quest in two sizes or in none fails.
    const union = [...bySize.values()].flatMap((page) => page.quests.map((quest) => quest.task.id)).sort();
    expect(union).toEqual(all.quests.map((quest) => quest.task.id).sort());
    expect([...bySize.values()].reduce((sum, page) => sum + page.total, 0)).toBe(all.total);
  });

  it('lists a quest with no saved rules under the default size, next to quests saved with it', async () => {
    const defaults = QUESTS.filter(([, , saved]) => saved === null).map(([, title]) => title);
    expect(defaults).toHaveLength(4);
    const listed = await titles({ size: GAUNTLET_DEFAULT_SIZE_CLASS });
    for (const title of defaults) expect(listed, title).toContain(title);
    for (const size of GAUNTLET_SIZE_CLASSES.filter((size) => size !== GAUNTLET_DEFAULT_SIZE_CLASS)) {
      const others = await titles({ size });
      for (const title of defaults) expect(others, `${title} under ${size}`).not.toContain(title);
    }
    expect(await testQuery('SELECT count(*)::int AS saved FROM quest_gauntlet_settings WHERE task_id = ANY($1::text[])', [defaults.map((title) => ids[title])]))
      .toEqual([{ saved: 0 }]);
  });

  it('keeps the board order inside a size: unclaimed first, one quest per project in turn', async () => {
    expect(await titles({ size: 'M' })).toEqual(['Alpha medium', 'Beta default', 'Alpha default', 'Alpha waiting', 'Alpha held']);
    expect(await titles({ size: 'M', available: true })).toEqual(['Alpha medium', 'Beta default', 'Alpha default']);
    expect(await titles({ size: 'S' })).toEqual(['Alpha small', 'Beta raised']);
    expect(await titles({ size: 'L' })).toEqual(['Alpha large', 'Beta large']);
  });

  it('pages a size without losing, repeating or reordering a quest', async () => {
    const whole = await read({ size: 'M' });
    const paged: string[] = [];
    for (let offset = 0; offset < whole.total; offset += 2) {
      const page = await read({ size: 'M', limit: 2, offset });
      expect(page.total).toBe(whole.total);
      expect(page.quests).toHaveLength(Math.min(2, whole.total - offset));
      paged.push(...page.quests.map((quest) => quest.task.id));
    }
    expect(paged).toEqual(whole.quests.map((quest) => quest.task.id));
    expect(await read({ size: 'M', limit: 2, offset: whole.total })).toEqual({ total: whole.total, quests: [] });
  });

  it('combines the size with search, category and readiness before paging', async () => {
    expect(await titles({ size: 'M', category: 'science' })).toEqual(['Beta default']);
    expect(await titles({ size: 'M', q: 'DEFAULT' })).toEqual(['Alpha default', 'Beta default']);
    expect(await titles({ size: 'M', q: 'default', available: true, category: 'tools' })).toEqual(['Alpha default']);
    expect(await titles({ size: 'S', q: 'default' })).toEqual([]);
    const second = await read({ size: 'M', q: 'default', limit: 1, offset: 1 });
    expect(second.total).toBe(2);
    expect(second.quests.map((quest) => quest.task.title)).toEqual(['Beta default']);
    // The live report: a ready quest found by search must survive adding its own size.
    const found = await read({ q: 'Alpha default', available: true });
    expect(found.total).toBe(1);
    expect((await read({ q: 'Alpha default', available: true, size: found.quests[0]!.sizeClass })).total).toBe(1);
  });

  it('states on the card the size the quest page states', async () => {
    const { quests } = await read();
    expect(quests).toHaveLength(QUESTS.length);
    for (const quest of quests) {
      const detail = await app.getQuestGauntlet(quest.project.slug, quest.task.id, null);
      expect(quest.sizeClass, quest.task.title).toBe(detail.settings.sizeClass);
      expect(quest.sizeClass, quest.task.title).toBe(sizeOf(quest.task.title));
    }
    const unsaved = await app.getQuestGauntlet('alpha', ids['Alpha default']!, null);
    expect(unsaved).toMatchObject({ isDefault: true, budget: GAUNTLET_SIZE_BUDGETS[GAUNTLET_DEFAULT_SIZE_CLASS] });
    expect(await app.getQuestGauntlet('beta', ids['Beta raised']!, null)).toMatchObject({ isDefault: false, budget: 900, settings: { sizeClass: 'S' } });
  });

  it('moves a quest between sizes when its rules are saved and when they return to the default', async () => {
    const title = 'Alpha default';
    const other = GAUNTLET_SIZE_CLASSES.find((size) => size !== GAUNTLET_DEFAULT_SIZE_CLASS)!;
    await app.setQuestGauntletSettings('owner', 'alpha', ids[title]!, { sizeClass: other, maxChangedLines: null, budgetReason: null });
    expect(await titles({ size: other })).toContain(title);
    expect(await titles({ size: GAUNTLET_DEFAULT_SIZE_CLASS })).not.toContain(title);
    await app.setQuestGauntletSettings('owner', 'alpha', ids[title]!, null);
    expect(await titles({ size: other })).not.toContain(title);
    expect(await titles({ size: GAUNTLET_DEFAULT_SIZE_CLASS })).toContain(title);
  });
});
