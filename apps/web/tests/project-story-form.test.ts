import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import type { AppContract } from '@multiplayer/server';
type ProjectCampaignContentView = Awaited<ReturnType<AppContract['getProjectCampaignContent']>>;
import { CampaignProject } from '../components/tanduna/CampaignProject';
import { ProjectStoryForm } from '../components/tanduna/ProjectStoryForm';
import {
  readProjectStory,
  saveProjectStory,
  validateProjectStory,
  type ProjectStoryContent,
  type ProjectStoryDependencies,
} from '../lib/project-story-form';

const content: ProjectStoryContent = {
  descriptionMarkdown: 'First paragraph\r\n\r\nSaved story.  ',
  storySections: [
    { heading: ' One ', bodyMarkdown: 'First\r\nbody  ' },
    { heading: 'Two', bodyMarkdown: 'Second body' },
  ],
  links: [{ label: ' Docs ', url: 'https://example.test/docs' }],
};
const project = {
  id: 'p1',
  slug: 'story-fixture',
  name: 'Story fixture',
  ownerUserId: 'owner',
  organizationId: null,
  tagline: 'A public fixture',
  descriptionMarkdown: content.descriptionMarkdown,
  visibility: 'PUBLIC' as const,
  kind: 'OPEN_SOURCE' as const,
  status: 'ACTIVE' as const,
  licenseSpdx: 'MIT',
  category: '',
  coverObjectKey: null,
  createdAt: 1,
  archivedAt: null,
};
const view = (value = content): ProjectCampaignContentView => ({
  project: { ...project, descriptionMarkdown: value.descriptionMarkdown },
  cover: null,
  storySections: value.storySections,
  links: value.links,
});
function data(value = content, expected = content) {
  const result = new FormData();
  result.set('slug', project.slug);
  result.set('expected', JSON.stringify(expected));
  result.set('descriptionMarkdown', value.descriptionMarkdown);
  result.set('sectionsSet', value.storySections === null ? 'no' : 'yes');
  result.set('linksSet', value.links === null ? 'no' : 'yes');
  value.storySections?.forEach((row, i) => {
    result.append('sectionHeading', row.heading);
    result.append('sectionBody', row.bodyMarkdown);
    result.append('sectionSource', String(i));
  });
  value.links?.forEach((row, i) => {
    result.append('linkLabel', row.label);
    result.append('linkUrl', row.url);
    result.append('linkSource', String(i));
  });
  return result;
}
function dependencies(): ProjectStoryDependencies {
  return {
    read: vi.fn(async () => view()),
    configure: vi.fn(async () => true),
    update: vi.fn(async () => view()),
    persist: vi.fn(async () => {}),
    revalidate: vi.fn(),
  };
}

describe('ordinary public project story form', () => {
  beforeEach(() => vi.stubGlobal('React', React));
  afterEach(() => vi.unstubAllGlobals());
  it('preserves untouched saved bytes when native fields normalize line endings, including moved sections', () => {
    const posted = data({
      ...content,
      descriptionMarkdown: content.descriptionMarkdown.replace(/\r\n/g, '\n'),
      storySections: [
        content.storySections![1]!,
        { ...content.storySections![0]!, bodyMarkdown: 'First\nbody  ' },
      ],
    });
    posted.delete('sectionSource');
    posted.append('sectionSource', '1');
    posted.append('sectionSource', '0');
    expect(readProjectStory(posted).content).toEqual({
      ...content,
      storySections: [content.storySections![1], content.storySections![0]],
    });
  });
  it('keeps null and deliberately empty lists distinct and preserves edited strings without trimming', () => {
    for (const list of [null, []])
      expect(
        readProjectStory(data({ descriptionMarkdown: '', storySections: list, links: list }))
          .content,
      ).toEqual({ descriptionMarkdown: '', storySections: list, links: list });
    const changed = { ...content, descriptionMarkdown: '  New description\n  ' };
    expect(readProjectStory(data(changed)).content.descriptionMarkdown).toBe(
      changed.descriptionMarkdown,
    );
  });
  it('validates Unicode character and aggregate byte limits, required sections and usable link URLs', () => {
    expect(
      validateProjectStory({
        descriptionMarkdown: '',
        storySections: [{ heading: '🌱'.repeat(160), bodyMarkdown: 'Body' }],
        links: null,
      }),
    ).toEqual([]);
    expect(
      validateProjectStory({
        descriptionMarkdown: '\0',
        storySections: [{ heading: '', bodyMarkdown: ' ' }],
        links: [{ label: '', url: '/relative' }],
      }).map((error) => error.field),
    ).toEqual(expect.arrayContaining(['description', 'heading-0', 'body-0', 'label-0', 'url-0']));
    expect(
      validateProjectStory({
        descriptionMarkdown: '🌱'.repeat(80000),
        storySections: null,
        links: null,
      }).some((error) => error.message.includes('too large together')),
    ).toBe(true);
  });
  it('waits for persistence and reads actual saved content before confirming a save', async () => {
    const changed = { ...content, descriptionMarkdown: 'Changed story' };
    const deps = dependencies();
    let persisted = false;
    let reads = 0;
    deps.read = vi.fn(async () => {
      if (reads++ === 0) return view();
      expect(persisted).toBe(true);
      return view(changed);
    });
    deps.persist = vi.fn(async () => {
      persisted = true;
    });
    expect(await saveProjectStory(data(changed), deps)).toEqual({
      status: 'saved',
      content: changed,
    });
    expect(deps.update).toHaveBeenCalledWith(project.slug, { expected: content, content: changed });
    expect(deps.revalidate).toHaveBeenCalledOnce();
  });
  it('keeps stale draft and original comparison after a conflict instead of retrying with the latest story', async () => {
    const draft = { ...content, descriptionMarkdown: 'My unsaved story' };
    const deps = dependencies();
    deps.update = vi.fn(async () => {
      throw new DomainError('CONFLICT', 'Changed');
    });
    expect(await saveProjectStory(data(draft), deps)).toMatchObject({
      status: 'rejected',
      content: draft,
      expected: content,
      message: expect.stringContaining('changed after you opened'),
    });
    expect(deps.persist).not.toHaveBeenCalled();
    expect(deps.update).toHaveBeenCalledTimes(1);
  });
  it('retains the input without claiming a save after persistence or readback failure', async () => {
    for (const fail of ['persist', 'readback']) {
      const deps = dependencies();
      if (fail === 'persist')
        deps.persist = vi.fn(async () => {
          throw new Error('Fixture disk failure');
        });
      else
        deps.read = vi
          .fn()
          .mockResolvedValueOnce(view())
          .mockRejectedValueOnce(new Error('Readback lost'));
      expect(await saveProjectStory(data(), deps)).toMatchObject({
        status: 'uncertain',
        content,
        expected: content,
      });
    }
  });
  it('retains entries when another edit arrives before the confirmed readback', async () => {
    const deps = dependencies();
    deps.read = vi
      .fn()
      .mockResolvedValueOnce(view())
      .mockResolvedValueOnce(view({ ...content, descriptionMarkdown: 'Another editor' }));
    expect(await saveProjectStory(data(), deps)).toMatchObject({
      status: 'rejected',
      content,
      message: expect.stringContaining('changed again'),
    });
  });
  it('reloads only when explicitly requested and never writes during reload or validation failure', async () => {
    const deps = dependencies();
    const request = data({ ...content, links: [{ label: '', url: 'missing' }] });
    expect(await saveProjectStory(request, deps)).toMatchObject({ status: 'invalid' });
    expect(deps.update).not.toHaveBeenCalled();
    request.set('intent', 'reload');
    expect(await saveProjectStory(request, deps)).toEqual({ status: 'loaded', content });
    expect(deps.update).not.toHaveBeenCalled();
    expect(deps.persist).not.toHaveBeenCalled();
  });
  it('does not offer a content write for an unavailable public editor', async () => {
    const deps = dependencies();
    deps.configure = vi.fn(async () => false);
    expect(await saveProjectStory(data(), deps)).toMatchObject({ status: 'rejected' });
    expect(deps.update).not.toHaveBeenCalled();
  });
  it('renders visible editable fields and one expected snapshot, ordered section controls and saved public links', () => {
    const html = renderToStaticMarkup(
      React.createElement(ProjectStoryForm, {
        slug: project.slug,
        initialContent: content,
        action: async () => ({ status: 'idle' as const }),
      }),
    );
    expect(html).toContain('name="descriptionMarkdown"');
    expect(html).toContain('Move up section 2');
    expect(html).toContain('name="expected"');
    expect(html).not.toContain('name="content"');
    expect(html).toContain('Replace entries with saved story');
    const page = renderToStaticMarkup(
      React.createElement(CampaignProject, {
        project,
        tasks: [],
        releases: [],
        proposals: [],
        members: [],
        channels: [],
        storySections: content.storySections,
        relatedLinks: content.links,
        capacityProposal: null,
        membershipLabel: null,
        actions: null,
        joinHint: null,
      }),
    );
    expect(page).toContain('Related links');
    expect(page).toContain('href="https://example.test/docs"');
    expect(page).toContain(' One ');
    expect(page).toContain('Second body');
    expect(page.indexOf(' One ')).toBeLessThan(page.indexOf('Second body'));
  });
});
