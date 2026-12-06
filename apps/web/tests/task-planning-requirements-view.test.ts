import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { TaskPlanningRequirements } from '@multiplayer/server';
import { TaskPlanningRequirementsView } from '../components/tanduna/TaskPlanningRequirementsView';

function requirements(): TaskPlanningRequirements {
  const primary = { provider: 'openai', model: 'gpt-6-astra', effort: 'high' as const };
  return {
    schemaVersion: 1,
    repository: null,
    models: { recommended: primary, fallback: null, allowed: [primary] },
    deliverable: null,
    verification: null,
    acceptanceWorkflow: [],
    requiredSkills: [],
  };
}
const render = (input: TaskPlanningRequirements | null) =>
  renderToStaticMarkup(
    createElement(TaskPlanningRequirementsView, { requirements: input, evidence: null }),
  );

describe('saved planning explicit none choices', () => {
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());

  it('shows no fallback or mandatory skills without presenting either as unsaved', () => {
    const html = render(requirements());
    expect(html).toContain('Fallback: </dt><dd class="inline">none</dd>');
    expect(html).toContain('No mandatory skills.');
    expect(html).not.toContain('none chosen');
    expect(html).not.toContain('No skills saved.');
    expect(html).toContain('No source observation of the repository was recorded.');
  });
  it('keeps absent model policy and absent requirements distinct from an explicit none choice', () => {
    const input = requirements();
    input.models = null;
    const html = render(input);
    expect(html).toContain('No model choices saved.');
    expect(html).not.toContain('Fallback:');
    expect(render(null)).toContain('No planning requirements saved.');
  });
  it('shows a specified fallback and keeps observation warnings for listed skills', () => {
    const input = requirements();
    input.models!.fallback = { provider: 'fixture', model: 'alternate', effort: 'high' };
    input.models!.allowed.push(input.models!.fallback);
    input.requiredSkills = [
      {
        name: 'Review',
        repositoryUrl: 'https://github.com/example/skills',
        commitSha: 'a'.repeat(40),
        path: 'review/SKILL.md',
        downloadUrl: `https://raw.githubusercontent.com/example/skills/${'a'.repeat(40)}/review/SKILL.md`,
      },
    ];
    const html = render(input);
    expect(html).toContain('alternate');
    expect(html).toContain('No matching source observation recorded.');
    expect(html).not.toContain('No mandatory skills.');
  });
});
