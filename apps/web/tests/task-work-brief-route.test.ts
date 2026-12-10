import { DomainError } from '@multiplayer/domain';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '../app/projects/[projectSlug]/quests/[taskId]/brief/route';

const state = vi.hoisted(() => ({
  actor: null as { id: string } | null,
  getTaskWorkBrief: vi.fn(),
}));

vi.mock('../lib/actor', () => ({
  currentActor: async () => state.actor,
}));

vi.mock('../lib/app-instance', () => ({
  getApp: async () => ({ getTaskWorkBrief: state.getTaskWorkBrief }),
}));

describe('task work brief route', () => {
  beforeEach(() => {
    state.actor = null;
    state.getTaskWorkBrief.mockReset();
  });

  it('returns the saved Markdown as a named attachment without requiring a signed-in viewer', async () => {
    state.getTaskWorkBrief.mockResolvedValue({
      filename: 'field-atlas-tsk_map_sites-work-brief.md',
      markdown: '# Quest work brief\n\nExact body.\n',
    });

    const response = await GET(new Request('http://localhost/projects/field-atlas/quests/tsk_map_sites/brief'), {
      params: Promise.resolve({ projectSlug: 'field-atlas', taskId: 'tsk_map_sites' }),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/markdown; charset=utf-8');
    expect(response.headers.get('content-disposition')).toBe(
      'attachment; filename="field-atlas-tsk_map_sites-work-brief.md"',
    );
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    await expect(response.text()).resolves.toBe('# Quest work brief\n\nExact body.\n');
    expect(state.getTaskWorkBrief).toHaveBeenCalledExactlyOnceWith(
      'field-atlas',
      'tsk_map_sites',
      null,
    );
  });

  it('passes the current viewer to the scoped read', async () => {
    state.actor = { id: 'usr_viewer' };
    state.getTaskWorkBrief.mockResolvedValue({ filename: 'brief.md', markdown: 'Saved.\n' });

    await GET(new Request('http://localhost/projects/field-atlas/quests/tsk_map_sites/brief'), {
      params: Promise.resolve({ projectSlug: 'field-atlas', taskId: 'tsk_map_sites' }),
    });

    expect(state.getTaskWorkBrief).toHaveBeenCalledExactlyOnceWith(
      'field-atlas',
      'tsk_map_sites',
      'usr_viewer',
    );
  });

  it('returns the ordinary missing-task fixture as a generic 404 response', async () => {
    state.getTaskWorkBrief.mockRejectedValue(new DomainError('NOT_FOUND', 'Task not found'));

    const response = await GET(new Request('http://localhost/projects/field-atlas/quests/missing/brief'), {
      params: Promise.resolve({ projectSlug: 'field-atlas', taskId: 'missing' }),
    });

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({
      error: { code: 'NOT_FOUND', message: 'Not found' },
    });
  });
});
