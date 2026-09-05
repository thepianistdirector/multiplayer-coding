import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  LandingCampaignStage,
  StageBody,
  type StageCampaign,
  type StageMode,
} from '../components/tanduna/LandingCampaignStage';

/**
 * The landing stage shows one featured project at a time. Every link inside its
 * panel (task pages, the Markdown brief, the task list, the poll, the plan) must
 * belong to that project. These checks render the panel for a project that is
 * not first in the list and read every href back out of the markup.
 */

function campaign(slug: string, name: string): StageCampaign {
  const task = (id: string, title: string) => ({
    id,
    title,
    status: 'BACKLOG',
    revision: 1,
    acceptance: ['Renders', 'Passes review'],
    href: `/projects/${slug}/tasks/${id}`,
    briefHref: `/p/${slug}/tasks/${id}/brief`,
  });
  return {
    slug,
    name,
    tagline: `${name} tagline`,
    owner: 'Lucas Santana',
    state: 'preparing',
    href: `/projects/${slug}`,
    tasksHref: `/p/${slug}/tasks`,
    story: [{ heading: null, text: `${name} story.` }],
    poll: {
      title: `${name} first decision`,
      status: 'DISCUSSION',
      href: `/p/${slug}/proposals/${slug}-poll`,
      options: [
        { label: 'Small slice', estimate: '10,000 to 20,000 tokens' },
        { label: 'Full slice', estimate: null },
      ],
    },
    tasks: [task(`${slug}-t1`, `${name} task one`), task(`${slug}-t2`, `${name} task two`)],
    // More planned tasks than rows shown, so the "All N planned tasks" link renders.
    plannedTasks: 5,
    planningPolls: 1,
    members: 1,
  };
}

/** Every internal href in the markup that names a project route. */
function projectHrefs(html: string): string[] {
  return [...html.matchAll(/href="([^"]+)"/g)]
    .map((match) => match[1] ?? '')
    .filter((href) => href.startsWith('/p/') || href.startsWith('/projects/'));
}

const first = campaign('commonwild', 'Commonwild');
const second = campaign('motion-foundry', 'Motion Foundry');

describe('landing stage project links', () => {
  // The focused Vitest transform compiles the imported shared children (Icon, Tag,
  // CampaignArt) to classic React.createElement calls; those files carry no React
  // import of their own, so a global scoped to these tests resolves the binding.
  beforeAll(() => {
    vi.stubGlobal('React', React);
  });

  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it('renders every project link for the selected project, in both paths and every step', () => {
    for (const mode of ['task', 'pledge'] as StageMode[]) {
      for (const step of [0, 1, 2]) {
        const html = renderToStaticMarkup(
          createElement(StageBody, {
            campaign: second,
            mode,
            step,
            running: false,
            onChooseStep: () => {},
            footer: null,
          }),
        );
        const hrefs = projectHrefs(html);
        expect(hrefs.length, `${mode} step ${step}`).toBeGreaterThan(0);
        for (const href of hrefs) {
          expect(href, `${mode} step ${step}`).toContain('/motion-foundry');
          expect(href, `${mode} step ${step}`).not.toContain('commonwild');
        }
        // The title, the tasks and the brief all belong to the same project.
        expect(html).toContain('Motion Foundry task one');
        expect(html).not.toContain('Commonwild task');
      }
    }
  });

  it('includes the task list, the brief, the poll and the plan among the selected project’s links', () => {
    const html = renderToStaticMarkup(
      createElement(StageBody, {
        campaign: second,
        mode: 'task',
        step: 1,
        running: false,
        onChooseStep: () => {},
        footer: null,
      }),
    );
    const hrefs = projectHrefs(html);
    expect(hrefs).toContain('/p/motion-foundry/tasks');
    expect(hrefs).toContain('/p/motion-foundry/tasks/motion-foundry-t1/brief');
    expect(hrefs).toContain('/p/motion-foundry/proposals/motion-foundry-poll');
    expect(hrefs).toContain('/projects/motion-foundry');
    expect(hrefs).toContain('/projects/motion-foundry/tasks/motion-foundry-t1');
  });

  it('starts on the first project and marks the panel with that project’s slug', () => {
    const html = renderToStaticMarkup(createElement(LandingCampaignStage, { campaigns: [first, second] }));
    expect(html).toContain('data-project="commonwild"');
    expect(html).not.toContain('data-project="motion-foundry"');
    const hrefs = projectHrefs(html);
    expect(hrefs.length).toBeGreaterThan(0);
    for (const href of hrefs) {
      expect(href).toContain('/commonwild');
      expect(href).not.toContain('motion-foundry');
    }
    // Both projects are offered as tabs; only the first is selected.
    expect(html).toContain('aria-selected="true"');
    expect(html.match(/aria-selected="true"/g)).toHaveLength(1);
    expect(html).toContain('Motion Foundry');
  });
});
