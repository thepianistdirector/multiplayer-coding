import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PublishedTaskPlanHeader } from '@multiplayer/server';
import { HumanRoadmap, InlineCode, questLine } from '../components/tanduna/HumanRoadmap';

const view = (props: Omit<Parameters<typeof HumanRoadmap>[0], 'available'>) =>
  renderToStaticMarkup(React.createElement(HumanRoadmap, { ...props, available: new Set<string>() }));

vi.mock('next/link', async () => {
  const { createElement } = await import('react');
  return { default: ({ href, children }: { href: string; children?: unknown }) => createElement('a', { href }, children as never) };
});

beforeAll(() => vi.stubGlobal('React', React));
afterAll(() => vi.unstubAllGlobals());

const counts = (total: number, done = 0) => ({ total, done, active: 0, blocked: 0, cancelled: 0 });
const header = (waves: { id: string; name: string; total: number; done?: number }[], loose = 0): PublishedTaskPlanHeader => ({
  id: 'tpub_1', projectId: 'p', proposalId: 'prop', optionKey: 'yes', publishedAt: 1, title: 'Quarter plan', schemaVersion: 3,
  taskCount: waves.reduce((sum, wave) => sum + wave.total, loose),
  progress: counts(waves.reduce((sum, wave) => sum + wave.total, loose)), unassignedProgress: counts(loose),
  waves: waves.map((wave) => ({ id: wave.id, name: wave.name, progress: counts(wave.total, wave.done) })),
});

describe('human roadmap', () => {
  it('lists each wave with one line per quest, linked to the quest', () => {
    const html = view({
        roadmap: null,
        projectSlug: 'demo',
        plans: [{
          header: header([{ id: 'w1', name: 'Wave 1 · Dec 8–21: fixtures', total: 2, done: 1 }, { id: 'w2', name: 'Wave 2 · Dec 22–Jan 4', total: 1 }], 1),
          quests: [
            { taskId: 't1', waveId: 'w1', title: 'Formula fixtures', goal: 'Users get correct totals. Details follow here.' },
            { taskId: 't2', waveId: 'w1', title: 'Conflict fixtures', goal: 'Two editors never lose work' },
            { taskId: 't3', waveId: 'w2', title: 'Office matrix', goal: 'Files open in Office.' },
            { taskId: 't4', waveId: null, title: 'Loose quest', goal: '' },
          ],
        }],
    });
    expect(html).not.toContain('Long-term goals');
    expect(html).toContain('Wave 1 · Dec 8–21: fixtures');
    expect(html).toContain('1 of 2 done');
    expect(html).toContain('<a href="/projects/demo/quests/t1"');
    expect(html).toContain('Formula fixtures</a><span class="td-muted"> · Users get correct totals.</span>');
    expect(html).not.toContain('Details follow here.');
    expect(html.indexOf('Office matrix')).toBeGreaterThan(html.indexOf('Wave 2'));
    expect(html.indexOf('Loose quest')).toBeGreaterThan(html.indexOf('More quests'));
    expect(html).not.toContain('in the full plan');
    expect(html).toContain('Loose quest');
  });

  it('lets a reader open each wave, starting at the first unfinished one', () => {
    const html = view({
      roadmap: null,
      projectSlug: 'demo',
      plans: [{
        header: header([
          { id: 'w1', name: 'Done work', total: 1, done: 1 },
          { id: 'w2', name: 'Current work', total: 1 },
          { id: 'w3', name: 'Later work', total: 1 },
        ]),
        quests: ['w1', 'w2', 'w3'].map((waveId) => ({ taskId: waveId, waveId, title: waveId, goal: 'Review' })),
      }],
    });
    const disclosures = [...html.matchAll(/<details([^>]*)><summary[^>]*>([\s\S]*?)<\/summary>/g)];
    expect(disclosures).toHaveLength(3);
    expect(disclosures.map(([, attributes]) => attributes!.includes('open'))).toEqual([false, true, false]);
    expect(disclosures[1]![2]).toContain('Current work');
    expect(html).toContain('href="/projects/demo/quests/w3"');
  });

  it('shows an edited quest by its current title and a moved quest with a link to its new plan', () => {
    const html = view({
      roadmap: null,
      projectSlug: 'demo',
      plans: [{
        header: header([{ id: 'w1', name: 'Wave 1', total: 3 }]),
        quests: [
          { taskId: 't1', waveId: 'w1', title: 'Reviewed title', goal: 'Reviewed goal.', editedTitle: 'Current title', movedTo: null },
          { taskId: 't2', waveId: 'w1', title: 'Old quest', goal: 'Old goal.', editedTitle: null, movedTo: { title: 'Second plan', href: '/p/demo/proposals/prop2' } },
          { taskId: 't3', waveId: 'w1', title: 'Untouched', goal: 'Still as reviewed.' },
        ],
      }],
    });
    expect(html).toContain('Current title');
    expect(html).not.toContain('Reviewed title');
    expect(html).not.toContain('Reviewed goal.');
    expect(html).toContain('· Edited after review');
    expect(html).toContain('Moved to');
    expect(html).toContain('href="/p/demo/proposals/prop2"');
    expect(html).not.toContain('Old goal.');
    expect(html).toContain('Still as reviewed.');
    expect(html).not.toContain('—');
  });

  it('keeps both labels when an edited quest later moves', () => {
    const html = view({
      roadmap: null,
      projectSlug: 'demo',
      plans: [{
        header: header([{ id: 'w1', name: 'Wave 1', total: 1 }]),
        quests: [{ taskId: 't1', waveId: 'w1', title: 'Reviewed title', goal: 'Reviewed goal.', editedTitle: 'Current title', movedTo: { title: 'Second plan', href: '/p/demo/proposals/prop2' } }],
      }],
    });
    expect(html).toContain('Current title');
    expect(html).toContain('· Edited after review');
    expect(html).toContain('Moved to');
    expect(html).not.toContain('Reviewed goal.');
  });

  it('counts quests beyond the first page, keeps an off-page unassigned group, and shows nothing without content', () => {
    const partial = view({ roadmap: null, projectSlug: 'demo', plans: [{ header: header([{ id: 'w6', name: 'Wave 6', total: 3 }], 2), quests: [{ taskId: 'a', waveId: 'w6', title: 'A', goal: 'A.' }] }] });
    expect(partial).toContain('4 more quests are in the');
    expect(partial).toContain('<a href="/projects/demo/quests">quest list</a>');
    expect(partial).toContain('More quests');
    const paged = view({ roadmap: null, projectSlug: 'demo', plans: [{ header: header([{ id: 'w1', name: 'Wave 1', total: 1 }]), quests: [] }] });
    expect(paged).toContain('1 more quest is in the');
    expect(paged).toContain('Wave 1');
    expect(paged).not.toContain('<details');
    expect(view({ roadmap: null, projectSlug: 'demo', plans: [] })).toBe('');
  });

  it('keeps a quest line to its first sentence and at most 200 characters', () => {
    expect(questLine('  Ship it.  Then more.')).toBe('Ship it.');
    expect([...questLine('x'.repeat(300))].length).toBe(200);
    expect(questLine('No period here')).toBe('No period here');
  });

  it('ends a long line at a word, outside code spans, and shows backtick spans as code', () => {
    const words = `${'word '.repeat(30)}run \`earth.py quickstart --out dir\` then ${'more '.repeat(20)}`;
    const line = questLine(words);
    expect(line.endsWith('…')).toBe(true);
    expect(line).not.toMatch(/\s…$/);
    expect((line.match(/`/g) ?? []).length % 2).toBe(0);
    expect(line.slice(0, -1).split(' ').every((w) => ['word', 'run', '`earth.py', 'quickstart', '--out', 'dir`', 'then', 'more'].includes(w))).toBe(true);
    expect(questLine('Run `find . -name foo` before release. Then more.')).toBe('Run `find . -name foo` before release.');
    expect(questLine(`Download https://example.com/${'a'.repeat(250)} now.`)).toBe('Download…');
    const longCode = `\`${'x'.repeat(250)}\``;
    expect(questLine(`${longCode} then more words.`)).toBe(`${longCode}…`);
    const exact = `\`run ${'x'.repeat(193)}\``;
    expect(questLine(`${exact} then more.`)).toBe(`${exact}…`);
    const html = renderToStaticMarkup(React.createElement(InlineCode, { text: "Add `earth.py quickstart` CLI" }));
    expect(html).toBe('Add <code class="font-mono text-[0.9em]">earth.py quickstart</code> CLI');
  });
});
