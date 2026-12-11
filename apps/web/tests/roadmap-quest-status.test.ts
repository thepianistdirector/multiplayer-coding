import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PublishedTaskPlanHeader } from '@multiplayer/server';
import { HumanRoadmap } from '../components/tanduna/HumanRoadmap';
import { StatusTag } from '../components/tanduna/Tag';

vi.mock('next/link', async () => {
  const { createElement } = await import('react');
  return { default: ({ href, children }: { href: string; children?: unknown }) => createElement('a', { href }, children as never) };
});

beforeAll(() => vi.stubGlobal('React', React));
afterAll(() => vi.unstubAllGlobals());

const counts = (total: number, done = 0) => ({ total, done, active: 0, blocked: 0, cancelled: 0 });
const header: PublishedTaskPlanHeader = {
  id: 'tpub_1', projectId: 'p', proposalId: 'prop', optionKey: 'yes', publishedAt: 1, title: 'Quarter plan', schemaVersion: 3,
  taskCount: 6, progress: counts(6, 1), unassignedProgress: counts(0),
  waves: [{ id: 'w1', name: 'Wave 1', progress: counts(6, 1) }],
};
const quest = (taskId: string, status: 'READY' | 'CLAIMED' | 'IN_REVIEW' | 'DONE' | 'CANCELLED' | null) =>
  ({ taskId, waveId: 'w1', title: `Quest ${taskId}`, goal: 'Goal.', status });

// Rendered inside the tests, after React is stubbed as a global for the JSX runtime.
const render = () => renderToStaticMarkup(
  React.createElement(HumanRoadmap, {
    roadmap: null,
    projectSlug: 'demo',
    available: new Set(['open']),
    plans: [{ header, quests: [quest('open', 'READY'), quest('claimed', 'CLAIMED'), quest('review', 'IN_REVIEW'), quest('done', 'DONE'), quest('closed', 'CANCELLED'), quest('unknown', null)] }],
  }),
);
/** The roadmap line for one quest, from its list item to the next. */
const line = (taskId: string) => {
  const html = render();
  const start = html.lastIndexOf('<li', html.indexOf(`/projects/demo/quests/${taskId}"`));
  return html.slice(start, html.indexOf('</li>', start));
};
const questPageTag = (status: string) => renderToStaticMarkup(React.createElement(StatusTag, { kind: 'task', status }));

describe('quest status on the human roadmap', () => {
  it('marks open, claimed, in review and done quests with the quest page status tag', () => {
    for (const [taskId, status, label] of [
      ['open', 'READY', 'Ready'],
      ['claimed', 'CLAIMED', 'Claimed'],
      ['review', 'IN_REVIEW', 'In review'],
      ['done', 'DONE', 'Done'],
      ['closed', 'CANCELLED', 'Cancelled'],
    ] as const) {
      expect(line(taskId), taskId).toContain(questPageTag(status));
      // A text label, not colour alone.
      expect(line(taskId), taskId).toContain(`>${label}</span>`);
    }
  });

  it('shows no mark when the live status is unknown', () => {
    expect(line('unknown')).not.toContain('td-tag');
  });
});
