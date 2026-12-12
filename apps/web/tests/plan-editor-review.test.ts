// @vitest-environment jsdom
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlanEditor } from '../components/tanduna/PlanEditor';

const first = { questId: 'a', title: 'Choose a trail', editable: true, current: true, status: 'READY', available: true, waveKey: null, dependsOnQuestIds: [], revision: 3 };
const second = { ...first, questId: 'b', title: 'Collect observations', available: false, status: 'CLAIMED', editable: false };
const after = { ...first, available: false, dependsOnQuestIds: ['b'] };
const initial = { version: '1'.repeat(64), writesEnabled: true, waves: [], quests: [first, second] };
const preview = { version: initial.version, digest: 'f'.repeat(64), changes: { waves: {}, quests: { a: { before: first, after } } } };
const checked = { status: 'preview', canSave: true, preview } as const;
const fields = { version: initial.version, edits: JSON.stringify({ quests: [{ questId: 'a', dependsOnQuestIds: ['b'] }] }) };
const read = vi.fn(), review = vi.fn(), save = vi.fn();
const click = async (label: string) => act(async () => button(label)!.click());
const button = (label: string) => [...document.querySelectorAll('button')].find(el => el.textContent?.trim() === label || el.getAttribute('aria-label') === label);
let container: HTMLElement, root: ReturnType<typeof createRoot>;

describe('reviewing a prerequisite', () => {
  beforeEach(async () => {
    vi.stubGlobal('React', React);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.resetAllMocks();
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    review.mockResolvedValue(checked);
    save.mockResolvedValue({ status: 'unknown' });
    read.mockResolvedValue({ status: 'loaded', plan: { ...initial, version: '2'.repeat(64), quests: [after, second] } });
    await act(async () => root.render(createElement(PlanEditor, { slug: 'atlas', name: 'Atlas', initial, read, review, save })));
    await click('Edit Choose a trail');
    await click('Add Collect observations');
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it('discards a late preview and submits only the exact review, once', async () => {
    let finish!: (result: typeof checked) => void;
    review.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    await click('Preview changes');
    expect(review).toHaveBeenCalledWith(fields);
    await click('Remove Collect observations');
    await act(async () => finish(checked));
    expect(button('Save changes')).toBeUndefined();
    await click('Add Collect observations');
    await click('Preview changes');
    expect(document.querySelector('dialog')!.textContent).toContain('Waiting');
    await click('Back to edit');
    expect(button('Save changes')).toBeUndefined();
    await click('Preview changes');
    const commit = button('Save changes')!;
    await act(async () => { commit.click(); commit.click(); });
    expect(save).toHaveBeenCalledExactlyOnceWith({ ...fields, digest: preview.digest });
    await click('Check saved plan');
    expect(read).toHaveBeenCalledOnce();
    expect(container.textContent).toContain('The saved plan matches your preview.');
    expect(document.querySelector('dialog')).toBeNull();
    expect(save).toHaveBeenCalledOnce();
  });

  it('retains the draft on a conflict and never calls a different version a success', async () => {
    save.mockResolvedValue({ status: 'conflict' });
    read.mockResolvedValue({ status: 'loaded', plan: { ...initial, version: '2'.repeat(64) } });
    await click('Preview changes');
    await click('Save changes');
    await click('Check saved plan');
    expect(container.querySelector('dialog')!.textContent).toContain('Collect observations');
    expect(container.textContent).not.toContain('matches your preview');
    expect(button('Save changes')).toBeUndefined();
    await click('Open latest plan');
    expect(container.querySelector('dialog')).toBeNull();
    expect(save).toHaveBeenCalledOnce();
  });

  it('can inspect a change while saves are paused', async () => {
    review.mockResolvedValue({ ...checked, canSave: false });
    await click('Preview changes');
    expect(container.textContent).toContain('Saving is paused');
    expect(button('Save changes')).toBeUndefined();
    expect(save).not.toHaveBeenCalled();
  });
});
