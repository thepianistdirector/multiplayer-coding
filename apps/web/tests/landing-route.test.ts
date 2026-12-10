import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { LandingPresentation } from '../components/tanduna/LandingPresentation';

/*
 * The landing's route marks only the stations the product does not do yet as
 * "Soon". The Gauntlet was verified live against GitHub on 2026-12-07 and the
 * owner chose to drop its "Soon" tag. Record went live with Record v1 (issue #44):
 * merged quest pull requests that passed the Gauntlet show on public profiles.
 * Each station opens to a short explanation, and visitors pick the benefits for
 * contributors or maintainers (Lucas's landing feedback, 2026-12-08).
 */

function landing(): string {
  return renderToStaticMarkup(
    createElement(LandingPresentation, {
      viewer: null,
      campaigns: [],
      state: 'example',
      presentation: null,
      totals: { projects: 0, quests: null },
    }),
  );
}

function stations(): Map<string, string> {
  const html = landing();
  const list = html.match(/<ol[^>]*>([\s\S]*?)<\/ol>/)?.[1] ?? '';
  const items = [...list.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map((match) => match[1]);
  const byName = new Map<string, string>();
  for (const item of items) {
    const spans = [...item.matchAll(/<span[^>]*>([^<]*)<\/span>/g)].map((match) => match[1]);
    byName.set(spans[1] ?? '', item);
  }
  return byName;
}

describe('landing route stations', () => {
  // The components compile with the classic JSX runtime under vitest.
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());

  it('shows the Gauntlet as live and keeps "Soon" on stations that are not built', () => {
    const route = stations();
    expect([...route.keys()]).toEqual(['Roadmap', 'Quest', 'Claim', 'Run', 'Gauntlet', 'Review', 'Record']);
    expect(route.get('Gauntlet')).not.toContain('Soon');
    expect(route.get('Record')).not.toContain('Soon');
  });

  it('opens each station to a short explanation', () => {
    for (const [name, item] of stations()) {
      expect(item, name).toMatch(/<details[^>]*>\s*<summary/);
      const body = item.match(/<p[^>]*>([^<]+)<\/p>/)?.[1] ?? '';
      const sentences = body.split(/(?<=[.!?])\s+/).filter(Boolean);
      expect(sentences.length, name).toBeGreaterThanOrEqual(1);
      expect(sentences.length, name).toBeLessThanOrEqual(3);
    }
  });
});

describe('landing copy and audiences', () => {
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());

  it('drops the slogans Lucas flagged', () => {
    const html = landing();
    expect(html).not.toContain('No side doors');
    expect(html).not.toContain('Never with money');
    expect(html).toContain('Bring your own agent.');
  });

  it('labels every illustration as an example and offers the first seat when no project is public', () => {
    const html = landing();
    // Hand-made pictures of quests and verdicts never pass for saved data.
    expect(html).toContain('Example quest');
    expect(html).toContain('Example verdicts');
    expect(html).not.toMatch(/\bpolls?\b|\bvot(e|es|ing)\b/i);
    expect(html).toContain('Setup commands are real; the quest is an example.');
    expect(html).toContain('This spot is for the first public roadmap.');
    expect(html).not.toMatch(/\d+ projects?</);
    expect(html).toContain('Example passport');
  });

  it('does not call the site empty when public projects exist outside the featured list', () => {
    const html = renderToStaticMarkup(
      createElement(LandingPresentation, {
        viewer: null,
        campaigns: [],
        state: 'preparing',
        presentation: null,
        totals: { projects: 3, quests: '42 open quests' },
      }),
    );
    expect(html).not.toContain('first public roadmap');
    expect(html).toContain('Your roadmap could be next.');
    // Site-wide counts show even when no featured project is public.
    expect(html).toContain('3 public projects');
    expect(html).toContain('42 open quests');
  });

  it('names the featured project’s quest by the project’s state, never as open', () => {
    const render = (state: 'example' | 'preparing') =>
      renderToStaticMarkup(
        createElement(LandingPresentation, {
          viewer: null,
          campaigns: [
            {
              slug: 'demo',
              name: 'Demo',
              tagline: 'A demo',
              owner: null,
              state,
              category: 'tools',
              href: '/projects/demo',
              tasksHref: '/p/demo/tasks',
              excerpt: '',
              plan: { done: 0, active: 1, open: 0, total: 1 },
              members: 1,
              releases: 0,
              openDecisions: 0,
              nextDecision: null,
              nextTasks: [{ id: 't1', title: 'Claimed quest', status: 'CLAIMED', href: '/p/demo/tasks/t1' }],
            },
          ],
          state,
          presentation: null,
          totals: { projects: 1, quests: '1 open quest' },
        }),
      );
    for (const state of ['example', 'preparing'] as const) expect(render(state)).not.toContain('Open now');
    expect(render('example')).toMatch(/Example quest<\/span><a[^>]*href="\/p\/demo\/tasks\/t1"/);
    expect(render('preparing')).toMatch(/Featured quest<\/span><a[^>]*href="\/p\/demo\/tasks\/t1"/);
  });

  it('lets a visitor pick contributor or maintainer benefits, contributors first', () => {
    const html = landing();
    const tabs = [...html.matchAll(/<button[^>]*role="tab"[^>]*>([^<]+)<\/button>/g)];
    expect(tabs.map((tab) => tab[1])).toEqual(['I want to contribute', 'I maintain a project']);
    expect(tabs[0][0]).toContain('aria-selected="true"');
    expect(tabs[1][0]).toContain('aria-selected="false"');
    const panels = [...html.matchAll(/<div[^>]*role="tabpanel"[^>]*>/g)].map((panel) => panel[0]);
    expect(panels).toHaveLength(2);
    expect(panels[0]).not.toContain('hidden');
    expect(panels[1]).toContain('hidden');
  });
});
