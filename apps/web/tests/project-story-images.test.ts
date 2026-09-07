import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PlainMarkdown, storyImageMarkerId } from '../components/tanduna/PlainMarkdown';
import { appendMarkdownBlock, storyImageMarker } from '../components/tanduna/StoryImagePicker';
import type { ProjectMedia } from '../lib/project-media-form';
import { ProjectStoryForm } from '../components/tanduna/ProjectStoryForm';
import { LandingPresentation } from '../components/tanduna/LandingPresentation';
import type { LandingCampaign } from '../lib/landing-campaigns';

const media: ProjectMedia = { id: 'pim_saved', projectId: 'project', contentType: 'image/png', byteSize: 123, altText: 'Saved description', caption: 'Saved caption', isReference: true, position: 0, createdAt: 1, expiresAt: null };
const render = (source: string, images: ProjectMedia[] = []) => renderToStaticMarkup(createElement(PlainMarkdown, { source, images }));
beforeAll(() => vi.stubGlobal('React', React));
afterAll(() => vi.unstubAllGlobals());

describe('uploaded images in project stories', () => {
  it.each(['', '  \t', '\r\n \t', 'Original words.  ', 'Original\r\n\r\n', 'Original\n', 'Original\n\n'])('appends without rewriting existing bytes %j', (original) => {
    const next = appendMarkdownBlock(original, storyImageMarker(media.id));
    expect(next.startsWith(original)).toBe(true);
    expect(next.slice(original.length)).toContain('![Image](/api/v1/project-media/pim_saved)');
  });
  it.each([null, [], [{ heading: '', bodyMarkdown: '' }], [{ heading: 'Section', bodyMarkdown: '' }], [{ heading: '', bodyMarkdown: 'Body' }]])('offers description image placement only when the public description is the body (%j)', (sections) => {
    const html = renderToStaticMarkup(createElement(ProjectStoryForm, { slug: 'example', images: [media], initialContent: { descriptionMarkdown: 'Introduction.', storySections: sections, links: null }, action: async () => ({ status: 'idle' as const }) }));
    const description = html.slice(html.indexOf('id="story-description"'), html.indexOf('id="story-sections"'));
    const hasVisibleSections = sections?.some((row) => row.heading.trim().length > 0 || row.bodyMarkdown.trim().length > 0) ?? false;
    expect(description.includes('Place an image')).toBe(!hasVisibleSections);
  });
  it('renders only an attached scoped image, with saved metadata instead of marker text', () => {
    const html = render('Before.\n\n![Untrusted alternative](/api/v1/project-media/pim_saved)\n\nAfter.', [media]);
    expect(html.match(/<img\b/g)).toHaveLength(1);
    expect(html).toContain('alt="Saved description"'); expect(html).toContain('Saved caption'); expect(html).toContain('Concept reference');
    expect(html).not.toContain('Untrusted alternative'); expect(html).toContain('Before.'); expect(html).toContain('After.');
  });
  it('preserves relative image Markdown in shared non-project callers that omit image context', () => {
    const html = renderToStaticMarkup(createElement(PlainMarkdown, { source: 'Before.\n\n![Saved reference](/api/v1/project-media/pim_saved)\n\nAfter.' }));
    expect(html).toContain('Saved reference'); expect(html).toContain('href="/api/v1/project-media/pim_saved"');
    expect(html).not.toContain('Image no longer attached.'); expect(html).not.toContain('<img');
    expect(render(storyImageMarker(media.id), [])).toContain('Image no longer attached.');
  });
  it('does not request unknown, removed or other-project images', () => {
    for (const images of [[], [{ ...media, id: 'pim_other_project' }]]) {
      const html = render(storyImageMarker(media.id), images);
      expect(html).not.toContain('<img'); expect(html).not.toContain('src='); expect(html).toContain('Image no longer attached.');
    }
  });
  it.each(['![External](https://external.invalid/pixel.png)', '![External](//external.invalid/pixel.png)', '![Invalid](/api/v1/project-media/pim_saved?x=1)', 'prefix ![Image](/api/v1/project-media/pim_saved)', '![Image](/api/v1/project-media/pim_saved) suffix'])('never loads unsupported image syntax %s', (source) => {
    expect(storyImageMarkerId(source)).toBeNull(); expect(render(source, [media])).not.toContain('<img');
  });
  it('preserves ordinary Markdown and does not label ordinary uploads as concepts', () => {
    const html = render('# Heading\n\n**Bold** and [link](/explore).\n\n' + storyImageMarker(media.id), [{ ...media, isReference: false, caption: '' }]);
    expect(html).toContain('<h3>Heading</h3>'); expect(html).toContain('<strong>Bold</strong>'); expect(html).toContain('href="/explore"'); expect(html).not.toContain('Concept reference');
  });
  it('uses an uploaded landing cover and keeps its authored words in the reading order', () => {
    const campaign: LandingCampaign = { slug: 'vital-rehearsal', name: 'Vital', tagline: 'Research', owner: 'Owner', state: 'preparing', category: 'science', href: '/projects/vital-rehearsal', tasksHref: '/p/vital-rehearsal/tasks', excerpt: '', plan: { done: 0, active: 0, open: 0, total: 0 }, members: 1, releases: 0, openDecisions: 0, nextDecision: null, nextTasks: [], cover: media };
    const html = renderToStaticMarkup(createElement(LandingPresentation, { viewer: null, campaigns: [campaign], state: 'preparing', presentation: null, totals: { projects: 1, tasks: 0, decisions: 0 } }));
    expect(html).toContain('src="/api/v1/project-media/pim_saved"'); expect(html).toContain('Saved caption');
    const coverLink = html.match(/<a\b[^>]*href="\/projects\/vital-rehearsal"[^>]*>[\s\S]*?<\/a>/)?.[0];
    expect(coverLink).toContain('alt="Saved description"'); expect(coverLink).not.toContain('aria-hidden="true"'); expect(coverLink).toContain('tabindex="-1"');
    expect(html).not.toContain('/project-references/vital-rehearsal-concept.png');
  });
});
