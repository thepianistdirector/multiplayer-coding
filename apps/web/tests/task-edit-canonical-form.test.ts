import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { TaskEditForm } from '../components/tanduna/TaskEditForm';
import { initialTaskEditValues } from '../lib/task-edit-form';

vi.mock('../components/tanduna/usePrehydrationDraft', () => ({ usePrehydrationDraft: () => 'task-edit-form' }));

const fields = {
  title: 'Task', goal: 'Goal', body: 'Body', acceptanceCriteria: ['Works'],
  allowedPaths: ['src/**'], prohibitedPaths: [], requiredCommands: ['pnpm test'],
  repositoryId: 'repo-1', baseSha: 'a'.repeat(40), expectedArtifactType: 'pull_request',
} as unknown as Parameters<typeof initialTaskEditValues>[1];

describe('task editor canonical inputs', () => {
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());

  it('prefills the base commit and deliverable kind and never renders a repository input', () => {
    const html = renderToStaticMarkup(createElement(TaskEditForm, {
      action: async (state) => state, slug: 'demo', taskId: 't1', initialValues: initialTaskEditValues(3, fields),
    }));
    expect(html).toContain(`name="baseSha" value="${'a'.repeat(40)}"`);
    expect(html).toContain('name="expectedArtifactType" value="pull_request"');
    expect(html).not.toContain('name="repositoryId"');
  });

  it('hides what publishing fixed, and still sends it back unchanged', () => {
    const html = renderToStaticMarkup(createElement(TaskEditForm, {
      action: async (state) => state, slug: 'demo', taskId: 't1', initialValues: initialTaskEditValues(3, fields), textOnly: true,
    }));
    expect(html).toContain('The paths and proof commands were fixed when you published.');
    expect(html).toMatch(/<div class="hidden">.*name="allowedPaths".*name="requiredCommands".*name="baseSha"/s);
  });
});
