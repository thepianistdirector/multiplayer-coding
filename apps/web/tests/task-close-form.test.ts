import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import { closeQuestAction } from '../app/projects/[projectSlug]/quests/[taskId]/(work)/close/actions';
import { closeExpectedFields, questCanBeClosed, readCloseInput } from '../lib/task-close-form';
import { cachedPublicRead } from '../lib/public-read-cache';

const mocks = vi.hoisted(() => ({ getScopedTask: vi.fn(), closeQuest: vi.fn(), persist: vi.fn(), revalidate: vi.fn() }));
vi.mock('../lib/actor', () => ({ requireActor: async () => ({ id: 'owner' }) }));
vi.mock('../lib/app-instance', () => ({ getApp: async () => mocks, saveApp: async () => mocks.persist() }));
vi.mock('next/cache', () => ({ revalidatePath: (value: string) => mocks.revalidate(value) }));
vi.mock('next/navigation', () => ({ redirect: (value: string) => { throw Object.assign(new Error(value), { digest: 'NEXT_REDIRECT' }); } }));

const modelRequirement = { allowed: [{ provider: 'openai', model: 'gpt-6.2-astra', minEffort: 'high' as const }], note: null };
const task = { id: 'tsk_1', status: 'READY' as const, claim: null, supersession: null, revisionId: 'trev_1', revisionHash: 'h1', modelRequirement };
const published = { state: 'PUBLISHED', publicationId: 'tpub_1' };
const idle = { status: 'idle' } as const;

function form(reason: string) {
  const data = new FormData();
  data.set('slug', 'tanduna'); data.set('taskId', 'tsk_1');
  for (const [key, value] of Object.entries(closeExpectedFields(task))) data.set(key, value);
  data.set('reason', reason);
  return data;
}

describe('closing a quest from the web', () => {
  beforeEach(() => {
    Object.values(mocks).forEach((mock) => mock.mockReset());
    mocks.getScopedTask.mockResolvedValue({ project: { slug: 'tanduna' }, task });
  });

  it('offers closing only where the server allows it', () => {
    expect(questCanBeClosed(task, published, 0)).toBe(true);
    expect(questCanBeClosed(task, { state: 'LEGACY_UNREVIEWED', publicationId: null }, 0)).toBe(true);
    expect(questCanBeClosed(task, { state: 'DRAFT', publicationId: null }, 0)).toBe(false);
    expect(questCanBeClosed(task, { state: 'SUBMITTED', publicationId: 'tpub_1' }, 0)).toBe(false);
    expect(questCanBeClosed({ ...task, status: 'CLAIMED' }, published, 0)).toBe(false);
    expect(questCanBeClosed({ ...task, claim: { userId: 'usr_1' } as never }, published, 0)).toBe(false);
    expect(questCanBeClosed({ ...task, supersession: { kind: 'closed' } as never }, published, 0)).toBe(false);
    expect(questCanBeClosed(task, null, 0)).toBe(false);
    expect(questCanBeClosed(task, published, 1)).toBe(false);
  });

  it('sends the revision and models the maintainer saw, with the reason', async () => {
    await cachedPublicRead('board', async () => 'waiting');
    await expect(closeQuestAction(idle, form('Already built in #131\r\n'))).rejects.toThrow('/projects/tanduna/quests/tsk_1?notice=quest-closed');
    expect(mocks.closeQuest).toHaveBeenCalledWith('owner', 'tanduna', {
      taskId: 'tsk_1',
      expected: { revisionId: 'trev_1', revisionHash: 'h1', status: 'READY', modelRequirement },
      reason: 'Already built in #131',
    });
    expect(mocks.persist).toHaveBeenCalledOnce();
    await expect(cachedPublicRead('board', async () => 'ready')).resolves.toBe('ready');
    expect(mocks.revalidate).toHaveBeenCalledWith('/quests');
    expect(mocks.persist.mock.invocationCallOrder[0]).toBeLessThan(mocks.revalidate.mock.invocationCallOrder[0]!);
  });

  it('asks for a reason and refuses a form without the quest state it was opened on', () => {
    expect(readCloseInput('tsk_1', form('   '))).toMatchObject({ ok: false });
    const broken = form('Done'); broken.set('modelRequirement', '{');
    expect(readCloseInput('tsk_1', broken)).toMatchObject({ ok: false });
    const claimed = form('Done'); claimed.set('status', 'CLAIMED');
    expect(readCloseInput('tsk_1', claimed)).toMatchObject({ ok: false });
  });

  it('turns server refusals into messages and saves nothing', async () => {
    const cases: [DomainError, RegExp][] = [
      [new DomainError('CONFLICT', 'Task changed.'), /changed after you opened this page/],
      [new DomainError('INVALID_STATE', 'Task has execution, pledge or build-slot history'), /stays open/],
      [new DomainError('FORBIDDEN', 'no'), /Only a project maintainer/],
    ];
    for (const [error, message] of cases) {
      mocks.closeQuest.mockRejectedValueOnce(error);
      const result = await closeQuestAction(idle, form('Built elsewhere'));
      expect(result).toMatchObject({ status: 'rejected', message: expect.stringMatching(message) });
    }
    const empty = await closeQuestAction(idle, form(''));
    expect(empty).toMatchObject({ status: 'rejected' });
    expect(mocks.persist).not.toHaveBeenCalled();
  });
});
