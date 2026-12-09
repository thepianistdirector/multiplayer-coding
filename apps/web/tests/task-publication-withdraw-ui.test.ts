// @vitest-environment jsdom
import React, { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TaskPublicationPanel, type PublicationView, type TaskPublicationActions } from '../components/tanduna/TaskPublicationPanel';
import { canWithdrawSubmission } from '../lib/task-publication-eligibility';

const hash = 'b'.repeat(64);
const base: PublicationView = {
  id: 'publication-1',
  proposalId: 'poll-1',
  optionKey: 'build',
  status: 'SUBMITTED',
  request: { requestId: 'request-1', snapshotHash: hash, snapshot: { tasks: [{ taskId: 'task-1', dependsOnTaskIds: [], fields: { title: 'Frozen task' } }] } },
  review: { requestId: 'request-1', snapshotHash: hash, scope: 'TEXTUAL_PREPUBLICATION_REVIEW', status: 'CHANGES_REQUESTED', summary: 'Fix the acceptance criteria.', findings: [] },
};
const withdrawn: PublicationView = { ...base, status: 'WITHDRAWN', withdrawn: { reason: 'Replaced by a corrected plan', at: 1 } };

let container: HTMLDivElement;
let root: Root;
let renders = 0;
beforeEach(() => {
  vi.stubGlobal('React', React);
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function render(publication: PublicationView, actions: Partial<TaskPublicationActions>) {
  const all: TaskPublicationActions = { submit: vi.fn(), review: vi.fn(), get: vi.fn(), ...actions };
  await act(async () => {
    root.render(createElement(TaskPublicationPanel, { key: `render-${++renders}`, initialTaskId: 'task-1', tasks: [], polls: [], initialPublication: publication, actions: all, onReloadPage: () => undefined }));
  });
  return all;
}
const button = (text: string) => [...container.querySelectorAll('button')].find((item) => item.textContent?.trim() === text);
async function type(value: string) {
  const area = container.querySelector('textarea')!;
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
  await act(async () => { setter.call(area, value); area.dispatchEvent(new Event('input', { bubbles: true })); });
}
async function click(element: Element) {
  await act(async () => { (element as HTMLElement).click(); });
}

describe('withdrawing a submission from the plan panel', () => {
  it('offers the action only for submissions that cannot publish', async () => {
    for (const [publication, expected] of [
      [base, true],
      [{ ...base, review: { ...base.review, status: 'FAILED' as const } }, true],
      [{ ...base, status: 'REJECTED' as const, review: { ...base.review, status: 'PASSED' as const } }, true],
      [{ ...base, review: { ...base.review, status: 'PENDING' as const } }, false],
      [{ ...base, status: 'REVIEWED' as const, review: { ...base.review, status: 'PASSED' as const } }, false],
      [{ ...base, status: 'PUBLISHED' as const, review: { ...base.review, status: 'PASSED' as const } }, false],
      [withdrawn, false],
    ] as const) {
      expect(canWithdrawSubmission(publication)).toBe(expected);
      await render(publication, { withdraw: vi.fn() });
      expect(Boolean(button('Withdraw submission…'))).toBe(expected);
    }
    await render(base, {});
    expect(button('Withdraw submission…')).toBeUndefined();
  });

  it('asks for a reason and a confirmation, then shows the saved withdrawal as history', async () => {
    const withdraw = vi.fn().mockResolvedValue(withdrawn);
    const get = vi.fn().mockResolvedValue(withdrawn);
    await render(base, { withdraw, get });
    await click(button('Withdraw submission…')!);
    expect(button('Withdraw submission')!.disabled).toBe(true);
    await type('  Replaced by a corrected plan  ');
    expect(button('Withdraw submission')!.disabled).toBe(true);
    await click(container.querySelector('input[type="checkbox"]')!);
    await click(button('Withdraw submission')!);
    expect(withdraw).toHaveBeenCalledWith('publication-1', 'Replaced by a corrected plan');
    expect(get).toHaveBeenCalledWith('publication-1');
    expect(container.textContent).toContain('Withdrawn: Replaced by a corrected plan.');
    expect(container.textContent).toContain('Frozen task');
    expect(button('Withdraw submission…')).toBeUndefined();
    expect(container.querySelector('textarea')).toBeNull();
  });

  it('keeps the typed reason when the server refuses', async () => {
    const withdraw = vi.fn().mockRejectedValue(new Error('This submission was already withdrawn with another reason'));
    await render(base, { withdraw });
    await click(button('Withdraw submission…')!);
    await type('My reason');
    await click(container.querySelector('input[type="checkbox"]')!);
    await click(button('Withdraw submission')!);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('already withdrawn with another reason');
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Your reason remains here.');
    expect(container.querySelector('textarea')!.value).toBe('My reason');
  });
});
