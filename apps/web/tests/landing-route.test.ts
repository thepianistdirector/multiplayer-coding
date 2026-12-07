import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { LandingPresentation } from '../components/tanduna/LandingPresentation';

/*
 * The landing's route marks only the stations the product does not do yet as
 * "Soon". The Gauntlet was verified live against GitHub on 2026-12-07 and the
 * owner chose to drop its "Soon" tag; the Record station is still not built.
 */

function stations(): Map<string, string> {
  const html = renderToStaticMarkup(
    createElement(LandingPresentation, {
      viewer: null,
      campaigns: [],
      state: 'example',
      presentation: null,
      totals: { projects: 0, tasks: 0, decisions: 0 },
    }),
  );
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
    expect(route.get('Record')).toContain('Soon');
  });
});
