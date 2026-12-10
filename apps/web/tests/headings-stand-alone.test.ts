import React, { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AuthOnboarding } from '../components/tanduna/AuthOnboarding';
import { DocsBrowser } from '../components/tanduna/DocsBrowser';
import { GuideIndex } from '../components/tanduna/GuideIndex';
import { HowItWorks } from '../components/tanduna/HowItWorks';
import { LandingPresentation } from '../components/tanduna/LandingPresentation';
import { StartCampaign } from '../components/tanduna/StartCampaign';

/* The design rule: a heading says what it is, with no small label above it saying it again. */
describe('page and section headings', () => {
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());

  const pages: Array<[string, () => ReactElement]> = [
    ['the landing', () => createElement(LandingPresentation, { viewer: null })],
    ['how it works', () => createElement(HowItWorks, { viewer: null })],
    ['publish your roadmap', () => createElement(StartCampaign, { viewer: null })],
    ['the guide', () => createElement(GuideIndex, { signedIn: false })],
    ['the docs', () => createElement(DocsBrowser)],
    ['the welcome page', () => createElement(AuthOnboarding, { displayName: 'Fixture', username: 'fixture', projectCount: 0 })],
  ];

  it.each(pages)('%s has no label above its headings', (_name, page) => {
    expect(renderToStaticMarkup(page())).not.toMatch(/<p class="[^"]*(eyebrow|kicker)/i);
  });
});
