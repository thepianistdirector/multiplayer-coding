import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import type { AppContract } from '@multiplayer/server';
import { loadTaskPrerequisites, type TaskPrerequisite } from '../lib/task-prerequisites';
import { TaskPrerequisites } from '../components/tanduna/TaskPrerequisites';
import { TaskPublicationStatus, type TaskPublicationStatusData } from '../components/tanduna/TaskPublicationStatus';

function app() {
  const calls = { getScopedTaskView: vi.fn(), listProjectTaskPage: vi.fn() };
  return { calls, reader: calls as unknown as Pick<AppContract, 'getScopedTaskView' | 'listProjectTaskPage'> };
}
const record = (id: string, status = 'READY') => ({ id, title: `Saved title ${id}`, status });
const metadata: TaskPublicationStatusData = { state: 'SUBMITTED', publicationId: 'publication-fixture', reviewStatus: 'PENDING', reviewEvidenceKind: null, snapshotHash: 'a'.repeat(64), roadmapPosition: 3, wave: { id: 'wave-frozen', name: 'Second wave', position: 2 }, dependsOnTaskIds: ['first', 'second', 'missing'] };

describe('ordinary recorded task prerequisites', () => {
  beforeEach(() => vi.stubGlobal('React', React));
  afterEach(() => vi.unstubAllGlobals());

  it('does not issue any query when the task has no saved prerequisites', async () => {
    const { calls, reader } = app();
    expect(await loadTaskPrerequisites(reader, 'project', [], null)).toEqual([]);
    expect(calls.getScopedTaskView).not.toHaveBeenCalled(); expect(calls.listProjectTaskPage).not.toHaveBeenCalled();
  });

  it('reads a small distinct set directly with the same project and viewer', async () => {
    const { calls, reader } = app();
    calls.getScopedTaskView.mockImplementation(async (_slug, id) => ({ task: record(id, id === 'first' ? 'BLOCKED' : 'DONE') }));
    const rows = await loadTaskPrerequisites(reader, 'project', ['first', 'second', 'first'], 'viewer');
    expect(rows).toEqual([{ taskId: 'first', title: 'Saved title first', status: 'BLOCKED', read: 'available' }, { taskId: 'second', title: 'Saved title second', status: 'DONE', read: 'available' }]);
    expect(calls.getScopedTaskView.mock.calls).toEqual([['project', 'first', 'viewer'], ['project', 'second', 'viewer']]);
    expect(calls.listProjectTaskPage).not.toHaveBeenCalled();
  });

  it('satisfies a larger set with one existing bounded scoped page when present', async () => {
    const { calls, reader } = app(); const ids = Array.from({ length: 60 }, (_, index) => `task-${index}`);
    calls.listProjectTaskPage.mockResolvedValue({ tasks: ids.map((id) => record(id)) });
    const rows = await loadTaskPrerequisites(reader, 'project', ids, null);
    expect(calls.listProjectTaskPage).toHaveBeenCalledExactlyOnceWith('project', null, { view: 'all', pageSize: 100 });
    expect(calls.getScopedTaskView).not.toHaveBeenCalled(); expect(rows).toHaveLength(60); expect(rows.every((row) => row.read === 'available')).toBe(true);
  });

  it('caps the large-set fallback at five concurrent scoped reads and leaves other statuses unqueried', async () => {
    const { calls, reader } = app(); const ids = Array.from({ length: 12 }, (_, index) => `task-${index}`);
    calls.listProjectTaskPage.mockResolvedValue({ tasks: ids.slice(0, 2).map((id) => record(id)) });
    calls.getScopedTaskView.mockImplementation(async (_slug, id) => ({ task: record(id) }));
    const rows = await loadTaskPrerequisites(reader, 'project', ids, 'viewer');
    expect(calls.listProjectTaskPage).toHaveBeenCalledTimes(1); expect(calls.getScopedTaskView).toHaveBeenCalledTimes(5);
    expect(calls.getScopedTaskView.mock.calls.map((call) => call[1])).toEqual(ids.slice(2, 7));
    expect(rows.slice(7)).toEqual(ids.slice(7).map((taskId) => ({ taskId, title: null, status: null, read: 'not_loaded' })));
  });

  it('distinguishes an unavailable task from an ordinary read failure without inventing a status', async () => {
    const { calls, reader } = app();
    calls.getScopedTaskView.mockRejectedValueOnce(new DomainError('NOT_FOUND', 'Not found')).mockRejectedValueOnce(new Error('Fixture read failure'));
    expect(await loadTaskPrerequisites(reader, 'project', ['missing', 'failed'], null)).toEqual([{ taskId: 'missing', title: null, status: null, read: 'unavailable' }, { taskId: 'failed', title: null, status: null, read: 'failed' }]);
  });

  it('reports unknown for an unrecorded status and fails a page read without unbounded retries', async () => {
    const { calls, reader } = app();
    calls.getScopedTaskView.mockResolvedValue({ task: record('task', 'UNRECORDED') });
    expect((await loadTaskPrerequisites(reader, 'project', ['task'], null))[0]).toMatchObject({ read: 'available', status: null });
    calls.getScopedTaskView.mockClear(); calls.listProjectTaskPage.mockRejectedValue(new Error('Fixture page unavailable'));
    const rows = await loadTaskPrerequisites(reader, 'project', ['1', '2', '3', '4', '5', '6'], null);
    expect(rows.every((row) => row.read === 'failed' && row.status === null)).toBe(true); expect(calls.getScopedTaskView).not.toHaveBeenCalled();
  });

  it('shows linked titles and recorded statuses before the frozen record, preserving hashes, IDs and waves', () => {
    const before = structuredClone(metadata);
    const prerequisites: TaskPrerequisite[] = [{ taskId: 'first', title: 'Prepare the data format', status: 'BLOCKED', read: 'available' }, { taskId: 'second', title: 'Write the import guide', status: 'READY', read: 'available' }, { taskId: 'missing', title: null, status: null, read: 'unavailable' }];
    const html = renderToStaticMarkup(createElement(TaskPublicationStatus, { publication: metadata, prerequisites, taskHrefBase: '/p/project/tasks' }));
    const prominent = html.split('<details>')[0]!;
    expect(prominent).toContain('href="/p/project/tasks/first"'); expect(prominent).toContain('Prepare the data format'); expect(prominent).toContain('Blocked'); expect(prominent).toContain('Ready'); expect(prominent).toContain('Unavailable prerequisite'); expect(prominent).toContain('Unknown');
    expect(prominent).not.toContain('href="/p/project/tasks/missing"'); expect(prominent).not.toContain(metadata.snapshotHash);
    expect(html).toContain('Wave 2'); expect(html).toContain('Second wave'); expect(html).toContain(metadata.snapshotHash);
    expect(html).toContain('does not confirm prerequisites are satisfied or authorize implementation'); expect(metadata).toEqual(before);
  });

  it('uses the public brief route for readable prerequisites and labels unqueried ones separately', () => {
    const html = renderToStaticMarkup(createElement(TaskPrerequisites, { taskIds: ['ready', 'partial'], prerequisites: [{ taskId: 'ready', title: 'Recorded prerequisite', status: 'DONE', read: 'available' }, { taskId: 'partial', title: null, status: null, read: 'not_loaded' }], taskHrefBase: '/projects/project/tasks' }));
    expect(html).toContain('href="/projects/project/tasks/ready"'); expect(html).toContain('Done'); expect(html).toContain('not verification of completed work'); expect(html).toContain('lookup limit'); expect(html).toContain('Unknown'); expect(html).not.toContain('href="/projects/project/tasks/partial"');
  });

  it('keeps list-card prerequisites honest when no metadata read was requested', () => {
    const html = renderToStaticMarkup(createElement(TaskPublicationStatus, { publication: metadata }));
    expect(html).toContain('Open the task to check recorded statuses before starting.');
    expect(html).not.toContain('Recorded status: Ready');
  });
});
