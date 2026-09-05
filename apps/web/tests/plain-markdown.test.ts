import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { InlineMarkdown, PlainMarkdown, parseBlocks, renderInline } from '../components/tanduna/PlainMarkdown';
import { StageBody, type StageCampaign } from '../components/tanduna/LandingCampaignStage';

/**
 * Saved stories carry ordinary inline Markdown: a repository link written as
 * [url](url), a license identifier in backticks, the odd bold phrase. The
 * project page and the landing stage must show those as a clickable link, an
 * inline code element and emphasis, inside a single paragraph, without any
 * source leaking into the prose and without dropping text the renderer does
 * not recognise.
 */

/** The shape of the paragraph saved for the prepared plans, with a placeholder owner and slug. */
const STAGE_PARAGRAPH =
  'In preparation — this is a new open-source project starting from zero. Its public planning repository is available at [https://github.com/example-owner/example-plan](https://github.com/example-owner/example-plan) and declares GNU AGPL v3 (`AGPL-3.0`). The repository currently contains project documentation and license files, with no product code or completed implementation. Crowdfunding is not open.';

function inline(text: string): string {
  return renderToStaticMarkup(createElement(InlineMarkdown, { text }));
}

describe('inline Markdown in saved prose', () => {
  // Shared children compile to classic createElement calls without a React import of
  // their own; a React global scoped to these tests resolves that binding.
  beforeAll(() => {
    vi.stubGlobal('React', React);
  });

  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it('renders the saved campaign paragraph as one paragraph with a clickable repository link and inline license code', () => {
    const html = renderToStaticMarkup(createElement(PlainMarkdown, { source: STAGE_PARAGRAPH }));
    expect(html.match(/<p>/g)).toHaveLength(1);
    expect(html).toContain('href="https://github.com/example-owner/example-plan"');
    expect(html).toContain('rel="noreferrer"');
    // The label repeats the address, so the scheme is dropped from the visible text.
    expect(html).toContain('>github.com/example-owner/example-plan</a>');
    expect(html).toMatch(/<code[^>]*>AGPL-3\.0<\/code>/);
    // No source syntax leaks into the prose.
    expect(html).not.toContain('](');
    expect(html).not.toContain('`');
    expect(html).not.toContain('[https://');
    // Surrounding sentences survive intact.
    expect(html).toContain('declares GNU AGPL v3 (');
    expect(html).toContain('Crowdfunding is not open.');
  });

  it('keeps a distinct link label, renders emphasis and site-relative links, and leaves plain text alone', () => {
    const html = inline('Read the [guide](/guide) and **do not** *skip* it. Contact <https://example.org/about>.');
    expect(html).toContain('href="/guide"');
    expect(html).toContain('>guide</a>');
    expect(html).toContain('<strong>do not</strong>');
    expect(html).toContain('<em>skip</em>');
    expect(html).toContain('href="https://example.org/about"');
    expect(html).toContain('>example.org/about</a>');
    expect(html).toContain('Read the ');
    expect(html).toContain(' it. Contact ');
    expect(inline('Nothing special here.')).toBe('Nothing special here.');
  });

  it('links a bare URL without swallowing the sentence punctuation after it', () => {
    const html = inline('See https://example.org/plan.');
    expect(html).toContain('href="https://example.org/plan"');
    expect(html).toContain('</a>.');
  });

  it('preserves what it does not recognise: unmatched syntax, identifiers, fences and relative document text', () => {
    expect(inline('an unmatched [bracket and a lone ` backtick')).toBe('an unmatched [bracket and a lone ` backtick');
    expect(inline('snake_case_name stays whole')).toBe('snake_case_name stays whole');
    const fence = '```bash\nnpm test\n```';
    expect(inline(fence)).toBe(renderToStaticMarkup(createElement(React.Fragment, null, fence)));
    // A relative document reference is not a link this renderer understands: shown as written.
    const literal = inline('read [the note](note.md) first');
    expect(literal).not.toContain('<a ');
    expect(literal).toContain('[the note](note.md) first');
  });

  it('never nests one anchor inside another', () => {
    const html = inline('[see https://example.org](https://example.org/other)');
    expect(html.match(/<a /g)).toHaveLength(1);
    expect(html).toContain('href="https://example.org/other"');
  });

  it('leaves block parsing unchanged', () => {
    expect(parseBlocks('# Title\n\nBody\n\n- one\n- two', 'Title')).toEqual([
      { kind: 'paragraph', text: 'Body' },
      { kind: 'list', items: ['one', 'two'] },
    ]);
    expect(renderInline('plain')).toEqual(['plain']);
  });

  it('shows the same link and code on the landing stage story, inside its clamped paragraph', () => {
    const slug = 'example-plan';
    const campaign: StageCampaign = {
      slug,
      name: 'Example plan',
      tagline: 'A tagline.',
      owner: null,
      state: 'preparing',
      href: `/projects/${slug}`,
      tasksHref: `/p/${slug}/tasks`,
      story: [{ heading: 'Project stage', text: STAGE_PARAGRAPH }],
      poll: null,
      tasks: [],
      plannedTasks: 0,
      planningPolls: 0,
      members: 1,
    };
    const html = renderToStaticMarkup(
      createElement(StageBody, { campaign, mode: 'task', step: 0, running: false, onChooseStep: () => {}, footer: null }),
    );
    expect(html).toContain('href="https://github.com/example-owner/example-plan"');
    expect(html).toMatch(/<code[^>]*>AGPL-3\.0<\/code>/);
    expect(html).not.toContain('](');
    expect(html).not.toContain('<p><p');
    // The preparation sentence states the rule, not a promise: crowdfunding needs the public repository and license.
    expect(html).toContain('Crowdfunding opens once its public GitHub repository and open-source license are in place.');
    expect(html).not.toMatch(/crowdfunding is open\b/i);
  });
});
