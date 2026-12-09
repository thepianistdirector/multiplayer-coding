import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { MultiplayerApp } from '@multiplayer/server';
import { ProjectDetailsForm } from '../components/tanduna/ProjectDetailsForm';
import { detailsExpectedField, readProjectDetails, saveProjectDetails, type ProjectDetailsState } from '../lib/project-details-form';

vi.mock('next/link', async () => {
  const { createElement } = await import('react');
  return { default: ({ href, children }: { href: string; children?: unknown }) => createElement('a', { href }, children as never) };
});
beforeAll(() => vi.stubGlobal('React', React));
afterAll(() => vi.unstubAllGlobals());

const decode = (value: string) =>
  value.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** The FormData a browser submits from the rendered form, with the person's typed name and tagline. */
function submitted(project: { name: string; tagline: string }, slug: string, typed: { name: string; tagline: string }): FormData {
  const html = renderToStaticMarkup(
    React.createElement(ProjectDetailsForm, { action: async (s: ProjectDetailsState) => s, slug, initial: project, expected: detailsExpectedField(project) }),
  );
  const data = new FormData();
  for (const match of html.matchAll(/<input type="hidden" name="(\w+)" value="([^"]*)"/g)) data.set(match[1]!, decode(match[2]!));
  data.set('name', typed.name);
  data.set('tagline', typed.tagline);
  return data;
}

async function fixture() {
  const app = new MultiplayerApp();
  for (const id of ['owner', 'other'])
    await app.createSeedUser({ id, email: `${id}@details.test`, username: `details_${id}`, displayName: id, password: 'password123' });
  await app.createSeedProject('owner', { name: 'Civic fixture', slug: 'civic-fixture', tagline: 'Legacy\r\ncut off mid-wo', descriptionMarkdown: 'Body', visibility: 'PUBLIC', kind: 'OPEN_SOURCE', licenseSpdx: 'MIT' });
  return app;
}
const deps = (app: MultiplayerApp, actor: string, calls: string[]) => ({
  update: (input: Parameters<MultiplayerApp['updateProjectIdentity']>[2]) => app.updateProjectIdentity(actor, 'civic-fixture', input),
  persist: async () => void calls.push('persist'),
  revalidate: () => void calls.push('revalidate'),
});

describe('name and tagline form', () => {
  it('carries a legacy snapshot with a line break through the rendered form exactly', async () => {
    const app = await fixture();
    const project = await app.getPublicProject('civic-fixture', null);
    const read = readProjectDetails(submitted(project, 'civic-fixture', { name: ' Civic fixture ', tagline: 'Fixed tagline' }));
    expect(read.expected).toEqual({ name: 'Civic fixture', tagline: 'Legacy\r\ncut off mid-wo' });
    expect(read.values).toEqual({ name: 'Civic fixture', tagline: 'Fixed tagline' });
  });

  it('saves for readers, then saves again from the page the redirect renders', async () => {
    const app = await fixture();
    const calls: string[] = [];
    const first = await app.getPublicProject('civic-fixture', null);
    expect(await saveProjectDetails(submitted(first, 'civic-fixture', { name: 'Civic Safelab', tagline: 'Measure what a city needs to see' }), deps(app, 'owner', calls))).toBeNull();
    expect(calls).toEqual(['persist', 'revalidate']);
    const after = await app.getPublicProject('civic-fixture', null);
    expect({ name: after.name, tagline: after.tagline, slug: after.slug }).toEqual({ name: 'Civic Safelab', tagline: 'Measure what a city needs to see', slug: 'civic-fixture' });
    expect((await app.searchProjects(null, 'a city needs')).map((row) => row.slug)).toContain('civic-fixture');
    expect((await app.searchProjects(null, 'mid-wo')).map((row) => row.slug)).not.toContain('civic-fixture');
    expect(await saveProjectDetails(submitted(after, 'civic-fixture', { name: 'Civic Safelab', tagline: 'Second pass' }), deps(app, 'owner', []))).toBeNull();
  });

  it('keeps typed values when another tab saved first or the text is refused', async () => {
    const app = await fixture();
    const opened = await app.getPublicProject('civic-fixture', null);
    await app.updateProjectIdentity('owner', 'civic-fixture', { expected: { name: opened.name, tagline: opened.tagline }, content: { name: 'Other tab', tagline: 'Saved first' } });
    const stale = await saveProjectDetails(submitted(opened, 'civic-fixture', { name: 'Mine', tagline: 'Typed here' }), deps(app, 'owner', []));
    expect(stale).toMatchObject({ status: 'rejected', values: { name: 'Mine', tagline: 'Typed here' } });
    expect(stale && 'message' in stale ? stale.message : '').toContain('changed these details');
    const current = await app.getPublicProject('civic-fixture', null);
    const tooLong = await saveProjectDetails(submitted(current, 'civic-fixture', { name: 'x'.repeat(201), tagline: 'Fine' }), deps(app, 'owner', []));
    expect(tooLong).toMatchObject({ status: 'rejected', values: { name: 'x'.repeat(201) } });
    const outsider = await saveProjectDetails(submitted(current, 'civic-fixture', { name: 'Hijack', tagline: 'Nope' }), deps(app, 'other', []));
    expect(outsider).toMatchObject({ status: 'rejected' });
    expect((await app.getPublicProject('civic-fixture', null)).name).toBe('Other tab');
  });

  it('treats a missing or edited snapshot as a page to reload', async () => {
    const app = await fixture();
    const data = new FormData();
    data.set('expected', '{"name":"x"}');
    data.set('name', 'A');
    data.set('tagline', 'B');
    expect(await saveProjectDetails(data, deps(app, 'owner', []))).toMatchObject({ status: 'rejected', message: expect.stringContaining('reload') });
  });

  it('renders inputs without a native length limit', () => {
    const html = renderToStaticMarkup(
      React.createElement(ProjectDetailsForm, { action: async (s: ProjectDetailsState) => s, slug: 's', initial: { name: 'N', tagline: 'T' }, expected: '{}' }),
    );
    expect(html).not.toContain('maxLength');
    expect(html).not.toContain('maxlength');
  });
});
