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
    expect(document.querySelector('dialog')!.textContent?.match(/Choose a trail/g)).toHaveLength(1);
    expect(document.querySelector('dialog section code')!.textContent).toBe(second.questId);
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
    expect(container.querySelector('li h2')?.textContent).toBeTruthy();
    expect(save).toHaveBeenCalledOnce();
  });

  it('retains the draft on a conflict and never calls a different version a success', async () => {
    save.mockResolvedValue({ status: 'conflict' });
    read.mockResolvedValue({ status: 'loaded', plan: { ...initial, version: '2'.repeat(64) } });
    await click('Preview changes');
    await click('Save changes');
    await click('Check saved plan');
    expect(container.querySelector('dialog')!.textContent).toContain('Collect observations');
    expect(container.querySelector('dialog')!.textContent).toContain('Currently saved');
    expect(container.querySelector('dialog')!.textContent).toContain('No prerequisites');
    expect(container.textContent).not.toContain('matches your preview');
    expect(button('Save changes')).toBeUndefined();
    await click('Open latest plan');
    expect(container.querySelector('dialog')).toBeNull();
    expect(save).toHaveBeenCalledOnce();
  });

  it('keeps a missing prerequisite until the user explicitly removes it and previews the removal', async () => {
    const stranded = { ...first, dependsOnQuestIds: ['legacy-id'], available: false };
    await act(async () => root.render(createElement(PlanEditor, { key: 'other', name: 'Atlas', slug: 'atlas',
      initial: { ...initial, quests: [stranded, second] }, read, review, save })));
    await click('Edit Choose a trail');
    await click('Add Collect observations');
    expect(container.textContent).toContain('legacy-id');
    expect(button('Preview changes')!.disabled).toBe(true);
    expect(container.textContent).toContain('Remove the missing or replaced links');
    await click('Remove legacy-id');
    review.mockResolvedValue({ ...checked, preview: { ...preview, changes: { waves: {}, quests: { a: { before: stranded, after } } } } });
    await click('Preview changes');
    const details = container.querySelector('dialog')!;
    expect(details.textContent).toContain('Remove prerequisite');
    expect(details.textContent).toContain('legacy-id');
    expect(details.textContent).toContain('Collect observations');
    expect(save).not.toHaveBeenCalled();
  });

  it('distinguishes duplicate titles from selection through preview and conflict comparison', async () => {
    const items = [first, { ...first, questId: 'a2' }, second, { ...second, questId: 'b2' }];
    const duplicatePlan = { ...initial, quests: items };
    await act(async () => root.render(createElement(PlanEditor, { key: 'repeated', slug: 'atlas', name: 'Atlas',
      initial: duplicatePlan, read, review, save })));
    save.mockResolvedValue({ status: 'conflict' });
    read.mockResolvedValue({ status: 'loaded', plan: { ...duplicatePlan, version: '2'.repeat(64) } });
    expect(button('Edit Choose a trail · a2')).toBeDefined();
    expect(button('Inspect Collect observations · b2')).toBeDefined();
    const checkTarget = () => {
      const dialog = container.querySelector('dialog')!;
      const id = dialog.querySelector('header code')!;
      expect(id?.textContent).toBe(first.questId);
      expect(dialog.getAttribute('aria-labelledby')?.split(' ')).toContain(id.id);
    };
    await click('Edit Choose a trail · a');
    checkTarget();
    expect(button('Add Collect observations · b2')).toBeDefined();
    await click('Add Collect observations · b');
    expect(button('Remove Collect observations · b')).toBeDefined();
    await click('Preview changes');
    checkTarget();
    expect(review).toHaveBeenCalledExactlyOnceWith(fields);
    expect(container.querySelector('dialog section code')?.textContent).toBe(second.questId);
    await click('Save changes');
    await click('Check saved plan');
    checkTarget();
    expect(container.querySelector('dialog')?.textContent).toContain('Currently saved');
    expect(save).toHaveBeenCalledExactlyOnceWith({ ...fields, digest: preview.digest });
    expect(button('Save changes')).toBeUndefined();
  });

  it('separates plan positions from repeated wave names through selection, preview and conflict', async () => {
    const name = 'Wave 1 · Scanners';
    const old = { key: 'wave:first', id: 'one', name, position: 1, publicationId: 'earlier', startsOn: null, endsOn: null };
    const next = { ...old, key: 'wave:next', position: 2, publicationId: 'later' };
    const empty = { ...old, key: 'wave:later', position: 3, name: 'Public launch' };
    const task = { ...first, waveKey: next.key };
    const moved = { ...task, waveKey: old.key };
    const history = { ...second, waveKey: old.key, current: false, status: 'CANCELLED' };
    const fixture = { ...initial, waves: [old, next, empty], quests: [task, history] };
    await act(async () => root.render(createElement(PlanEditor, { key: 'positions', slug: 'atlas', name: 'Atlas',
      initial: fixture, read, review, save })));
    expect(container.textContent).not.toContain('Wave 2 · Wave 1');
    expect(container.textContent).toContain('Position 2 · Wave 1 · Scanners');
    await click('Waves 3');
    expect(container.querySelector('ol li')?.textContent).toContain('History only');
    expect(button('Inspect Wave 1 · Scanners · Position 1')).toBeDefined();
    await click('Edit Wave 1 · Scanners · Position 2');
    expect(container.querySelector('dialog header')?.textContent).toContain('Position 2');
    expect(container.querySelector<HTMLInputElement>('dialog input[required]')?.value).toBe(name);
    await click('Cancel');
    await click('Quests 2');
    await click('Edit Choose a trail');
    const menu = container.querySelector<HTMLSelectElement>('dialog select')!;
    const current = () => menu.parentElement!.querySelector('[aria-hidden="true"]')?.textContent;
    expect(current()).toContain('Position 2 · 1 open');
    expect(current()).toContain(name);
    expect(Array.from(menu.options, option => option.text)).toEqual([
      'Outside waves', 'Position 1 · History only · Wave 1 · Scanners',
      'Position 2 · 1 open · Wave 1 · Scanners', 'Position 3 · Empty · Public launch',
    ]);
    await act(async () => { menu.value = old.key; menu.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(current()).toContain('Position 1 · History only');
    expect(current()).toContain(name);
    const move = { ...preview, changes: { waves: {}, quests: { a: { before: task, after: moved } } } };
    review.mockResolvedValue({ ...checked, preview: move });
    save.mockResolvedValue({ status: 'conflict' });
    read.mockResolvedValue({ status: 'loaded', plan: { ...fixture, version: '2'.repeat(64) } });
    await click('Preview changes');
    expect(review).toHaveBeenCalledExactlyOnceWith({ version: initial.version,
      edits: JSON.stringify({ quests: [{ questId: first.questId, waveKey: old.key }] }) });
    const diff = 'Position 2 · Wave 1 · Scanners → Position 1 · Wave 1 · Scanners';
    expect(container.querySelector('dialog')?.textContent).toContain(diff);
    await click('Save changes');
    await click('Check saved plan');
    expect(container.querySelector('dialog section')?.textContent).toContain('Position 2 · Wave 1 · Scanners');
    expect(container.querySelector('dialog')?.textContent).toContain(diff);
    expect(button('Save changes')).toBeUndefined();
  });

  it('tracks a wave by its original position when two same-named waves trade places', async () => {
    const wave = { key: 'wave:first', id: 'one', name: 'Wave 1 · Maps', position: 1, publicationId: 'early', startsOn: null, endsOn: null };
    const twin = { ...wave, key: 'wave:second', position: 2, publicationId: 'late' };
    const task = { ...first, waveKey: wave.key };
    const fixture = { ...initial, waves: [wave, twin], quests: [task] };
    await act(async () => root.render(createElement(PlanEditor, { key: 'swap', slug: 'atlas', name: 'Atlas',
      initial: fixture, read, review, save })));
    await click('Edit Choose a trail');
    const menu = container.querySelector<HTMLSelectElement>('dialog select')!;
    await act(async () => { menu.value = twin.key; menu.dispatchEvent(new Event('change', { bubbles: true })); });
    const move = { ...preview, changes: { waves: {}, quests: { a: { before: task, after: { ...task, waveKey: twin.key } } } } };
    review.mockResolvedValue({ ...checked, preview: move });
    save.mockResolvedValue({ status: 'conflict' });
    read.mockResolvedValue({ status: 'loaded', plan: { ...fixture, version: '2'.repeat(64),
      waves: [{ ...twin, position: 1 }, { ...wave, position: 2 }] } });
    await click('Preview changes');
    await click('Save changes');
    await click('Check saved plan');
    const current = container.querySelector('dialog section')!;
    expect(current.textContent).toContain('Position 2 · Wave 1 · Maps');
    expect(current.textContent).toContain('Original position 1');
    expect(container.querySelector('dialog')?.textContent).toContain('Position 1 · Wave 1 · Maps → Position 2 · Wave 1 · Maps');
    expect(button('Save changes')).toBeUndefined();
    expect(save).toHaveBeenCalledOnce();
  });

  it('does not identify a replacement wave as the original when the names and positions match', async () => {
    const wave = { key: 'wave:first', id: 'one', name: 'Maps', position: 1, publicationId: 'p', startsOn: null, endsOn: null };
    const task = { ...first, waveKey: wave.key };
    const fixture = { ...initial, waves: [wave], quests: [task, second] };
    await act(async () => root.render(createElement(PlanEditor, { key: 'new-key', slug: 'atlas', name: 'Atlas',
      initial: fixture, read, review, save })));
    await click('Edit Choose a trail');
    await click('Add Collect observations');
    review.mockResolvedValue({ status: 'conflict' });
    read.mockResolvedValue({ status: 'loaded', plan: { ...fixture, version: '2'.repeat(64),
      waves: [{ ...wave, key: 'wave:new' }], quests: [{ ...task, waveKey: 'wave:new' }, second] } });
    await click('Preview changes');
    await click('Check saved plan');
    expect(container.querySelector('dialog section')?.textContent).toContain('Position 1 · Maps · Not in the original plan');
    expect(save).not.toHaveBeenCalled();
  });

  it('requires a fresh page after the release switch changes', async () => {
    await act(async () => root.render(createElement(PlanEditor, { key: 'paused', slug: 'atlas', name: 'Atlas',
      initial: { ...initial, writesEnabled: false }, read, review, save })));
    await click('Edit Choose a trail');
    await click('Add Collect observations');
    await click('Preview changes');
    expect(button('Save changes')).toBeUndefined();
    expect(container.querySelector('dialog')!.textContent).toContain('Saving is paused');
  });

  it('can inspect a change while saves are paused', async () => {
    review.mockResolvedValue({ ...checked, canSave: false });
    await click('Preview changes');
    expect(container.textContent).toContain('Saving is paused');
    expect(button('Save changes')).toBeUndefined();
    expect(save).not.toHaveBeenCalled();
  });
});
