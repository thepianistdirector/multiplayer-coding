import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { MemberSummary, Project, TaskSummary } from '@multiplayer/server';
import { CampaignProject } from '../components/tanduna/CampaignProject';

beforeAll(() => vi.stubGlobal('React', React));
afterAll(() => vi.unstubAllGlobals());

const project = {
  id: 'prj',
  slug: 'fixture',
  name: 'Fixture',
  tagline: 'A saved tagline',
  category: '',
  kind: 'OPEN_SOURCE',
  visibility: 'PUBLIC',
  status: 'ACTIVE',
  licenseSpdx: 'MIT',
  descriptionMarkdown: 'A saved story.',
} as unknown as Project;
const task = {
  id: 'tsk',
  projectId: 'prj',
  title: 'One open quest',
  status: 'READY',
  revision: 3,
  acceptanceCriteria: ['first', 'second'],
  claim: null,
  publication: null,
} as unknown as TaskSummary;
const members = [
  { userId: 'a', displayName: 'Ana', role: 'OWNER' },
  { userId: 'b', displayName: 'Bea', role: 'MEMBER' },
] as unknown as MemberSummary[];

it('says each thing once, in words a visitor knows', () => {
  const html = renderToStaticMarkup(
    createElement(CampaignProject, {
      project,
      tasks: [task],
      availableTaskIds: [task.id],
      members,
      storySections: null,
      membershipLabel: null,
      joinHint: null,
      actions: null,
    }),
  );
  // The open quests are on the page; a second block telling you to take one adds nothing.
  expect(html).not.toContain('How to help');
  // Joining a project is not contributing to it, so the count is called what it counts.
  expect(html).toMatch(/<dt>Members<\/dt><dd>2<\/dd>/);
  expect(html).toContain('1 more member.');
  // Saved revision numbers and empty tallies are bookkeeping, not something to act on.
  expect(html).toContain('2 criteria');
  expect(html).not.toContain('rev 3');
  expect(html).not.toContain('in backlog');
});

it('leaves out a story that only repeats the tagline', () => {
  const render = (descriptionMarkdown: string) =>
    renderToStaticMarkup(
      createElement(CampaignProject, {
        project: { ...project, descriptionMarkdown },
        tasks: [],
        members,
        storySections: null,
        membershipLabel: null,
        joinHint: null,
        actions: null,
      }),
    );
  const bare = render('# Fixture\n\nA saved tagline');
  expect(bare).not.toContain('The story');
  expect(bare.match(/A saved tagline/g)).toHaveLength(1);
  expect(render('A saved story.')).toContain('The story');
  // Anything saved besides that one paragraph is a story too.
  expect(render('## Why we built this\n\nA saved tagline')).toContain('Why we built this');
});
