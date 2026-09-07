import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PollWeightPolicy } from '@multiplayer/domain';
import { VotingPower } from '../components/tanduna/VotingPower';
import { PublicTaskBrief, type SavedTask } from '../components/tanduna/PublicTaskBrief';
import type { Project } from '@multiplayer/server';
const policy = {
  roleWeights: { OWNER: 5 },
  roleWeightCap: 4,
  tenureWeightPerUnit: 1,
  tenureWeightCap: 3,
} as PollWeightPolicy;
describe('task and voting presentation', () => {
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());
  it('shows provisional rules and the cap without announcing an exact future ballot weight', () => {
    const html = renderToStaticMarkup(
      createElement(VotingPower, {
        standing: { kind: 'eligible-when-opens', role: 'OWNER' },
        phase: 'before',
        policy,
        slug: 'project',
        viewerBallotLabel: null,
        equalBallots: false,
        cap: 2,
      }),
    );
    expect(html).toContain('Provisional rules');
    expect(html).toContain('Ballot cap');
    expect(html).toContain('set when voting opens');
    expect(html).not.toContain('Your ballot counts');
  });
  it('announces the authoritative frozen weight when voting is open', () => {
    const html = renderToStaticMarkup(
      createElement(VotingPower, {
        standing: {
          kind: 'can-vote',
          weight: 2,
          equalBallots: false,
          entry: { role: 'OWNER', roleWeight: 4, tenureWeight: 3 },
        },
        phase: 'open',
        policy,
        slug: 'project',
        viewerBallotLabel: null,
        equalBallots: false,
        cap: 2,
      } as Parameters<typeof VotingPower>[0]),
    );
    expect(html).toContain('Your ballot counts 2');
    for (const fact of ['frozen', 'data-part="base"', '+1', 'data-part="role"', '+4', 'data-part="tenure"', '+3', 'not counted yet']) expect(html).toContain(fact);
    expect(html).toContain('Ballot cap');
    expect(html).toContain('Choose an option');
  });
  it('offers joining an open legacy poll while preserving the frozen-roster explanation', () => {
    for (const legacyEqual of [false, true]) {
      const html = renderToStaticMarkup(createElement(VotingPower, {
        standing: { kind: 'not-member' }, phase: 'open', policy, slug: 'project',
        viewerBallotLabel: null, equalBallots: true, legacyEqual, cap: 1,
      }));
      expect(html).toMatch(/<a[^>]*href="\/projects\/project"[^>]*>Join<\/a>/);
      expect(html).toContain(legacyEqual ? 'Join the project to vote. Membership is free.' : 'Only members on the frozen roster vote in this poll. Join for the next one.');
      if (legacyEqual) expect(html).not.toContain('frozen roster');
      else expect(html).toContain('frozen roster');
    }
  });
  it('renders saved model and effort on the public task with an accessible instruction disclosure', () => {
    const task = {
      id: 'task',
      title: 'A task',
      status: 'BACKLOG',
      revision: 2,
      modelRequirement: {
        allowed: [{ provider: 'anthropic', model: 'claude-fable-5-1', minEffort: 'medium' }],
        note: 'Use the saved brief',
      },
      fields: {
        goal: 'A goal',
        body: 'Instructions',
        acceptanceCriteria: ['Works'],
        repositoryId: null,
        baseSha: null,
        allowedPaths: [],
        prohibitedPaths: [],
        requiredCommands: [],
        expectedArtifactType: null,
      },
    } as unknown as SavedTask;
    const project = { name: 'Project', slug: 'project', licenseSpdx: 'AGPL-3.0' } as Project;
    const html = renderToStaticMarkup(createElement(PublicTaskBrief, { project, task }));
    expect(html).toContain('Claude Fable 5.1');
    expect(html).toContain('effort medium or higher');
    expect(html).toContain('Use the saved brief');
    expect(html).toContain('<summary>About model instructions</summary>');
    expect(html).toContain('does not yet verify which model ran');
    expect(html).toContain('/p/project/tasks/task');
  });
});
