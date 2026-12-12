import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import type { AppContract, Project, ProjectProgress as BackendProgress } from '@multiplayer/server';
import { PlanMeter } from '../components/tanduna/PlanMeter';
import { ProjectProgress, progressPercent, type ProgressSummary } from '../components/tanduna/ProjectProgress';
import { loadDiscoveryProgress, projectProgressDisplay } from '../lib/project-progress';

beforeAll(() => vi.stubGlobal('React', React));
afterAll(() => vi.unstubAllGlobals());
const empty = { total: 0, done: 0, active: 0, blocked: 0, cancelled: 0 };
const expanded: ProgressSummary = { progress: { total: 20, done: 12, active: 4, blocked: 2, cancelled: 3 }, waves: { total: 4, done: 1 }, originalTaskCount: 10 };
const project = (id: string, visibility: Project['visibility'] = 'PUBLIC') => ({ id, slug: `slug-${id}`, visibility });
const backend = (id: string): BackendProgress => ({ project: project(id) as Project, progress: { ...expanded.progress }, waves: { ...expanded.waves }, originalBaseline: { projectId: id, taskCount: 10, waveCount: 2, confirmedAt: 1788800000000 } });

describe('published project progress presentation', () => {
  it('shows original achievement over 100 separately from incomplete expanded current scope', () => {
    const html = renderToStaticMarkup(createElement(ProjectProgress, { summary: expanded }));
    expect(html).toContain('<dt>Original plan</dt>');
    expect(html).toContain('<b>120%</b>');
    expect(html).toContain('>Waves</dt>');
    expect(html).toContain('<dt>Current scope</dt>');
    expect(html).toContain('<b>60%</b>');
    expect(html).toContain('12 of 10 planned');
    expect(html).toContain('12 of 20 quests');
    expect(html).toContain('1/4');
    expect(html).toContain('4 in progress');
    expect(html).toContain('2 blocked');
    expect(html).toContain('2 not started');
    expect(html).toContain('aria-valuemax="12" aria-valuenow="12"');
    expect(html).toContain('line marks 100% of the original plan');
  });

  it('omits a wave counter when there are no waves', () => {
    const html = renderToStaticMarkup(createElement(ProjectProgress, {
      summary: { progress: { ...empty, total: 1 }, waves: { total: 0, done: 0 }, originalTaskCount: null },
    }));
    expect(html).not.toContain('<dt>Waves</dt>');
    expect(html).toContain('0 of 1 quest<');
  });

  it('names the current scope once when it is the only measure, and labels both bars when an original plan exists', () => {
    const only = renderToStaticMarkup(createElement(ProjectProgress, { summary: { progress: { ...empty, total: 2 }, waves: { total: 1, done: 0 }, originalTaskCount: null } }));
    expect(only.split('Current scope<').length - 1).toBe(1);
    const both = renderToStaticMarkup(createElement(ProjectProgress, { summary: expanded }));
    expect(both).toContain('<span>Original plan</span>');
    expect(both).toContain('<span>Current scope</span>');
  });

  it('never rounds unfinished current scope up to complete and never invents an empty denominator', () => {
    expect(progressPercent(9999, 10000)).toBe(99.9);
    expect(progressPercent(10000, 10000)).toBe(100);
    expect(progressPercent(12, 10)).toBe(120);
    expect(progressPercent(0, 0)).toBeNull();
    const html = renderToStaticMarkup(createElement(ProjectProgress, { summary: { progress: empty, waves: { total: 0, done: 0 }, originalTaskCount: null } }));
    expect(html).not.toContain('%');
    expect(html).not.toContain('role="meter"');
    expect(html).toContain('No published quests yet.');
  });

  it('preserves a confirmed original zero after the current scope becomes empty', () => {
    const html = renderToStaticMarkup(createElement(ProjectProgress, { summary: { progress: { ...empty, cancelled: 4 }, waves: { total: 0, done: 0 }, originalTaskCount: 4 } }));
    expect(html).toContain('<b>0%</b>');
    expect(html).toContain('no quests in current scope');
    expect(html).not.toContain('100%');
    expect(html).not.toContain('No published quests yet');
  });

  it('labels a public project with a single quest in the singular', () => {
    const html = renderToStaticMarkup(createElement(PlanMeter, { plan: { done: 0, active: 0, open: 1, total: 1 } }));
    expect(html).toContain('0 of 1 quest delivered');
  });

  it('keeps completed-only original geometry independent of active scope beyond the baseline', () => {
    const html = renderToStaticMarkup(createElement(PlanMeter, { plan: { done: 5, active: 20, open: 5, total: 30 }, originalTotal: 10 }));
    expect(html).toContain('Original plan 50%');
    expect(html).toContain('style="width:50%"');
    expect(html).not.toContain('width:200%');
    expect(html.match(/style="width:/g)).toHaveLength(1);
    expect(html).toContain('20 in progress');
    const over = renderToStaticMarkup(createElement(PlanMeter, { plan: { done: 12, active: 4, open: 4, total: 20 }, originalTotal: 10 }));
    expect(over).toContain('Original plan 120%');
    expect(over).toContain('aria-valuemax="12" aria-valuenow="12"');
    expect(over).toContain('data-over="true"');
    expect(over).toContain('style="width:100%"');
  });

  it('passes only aggregate PR facts to public cards and the project view', () => {
    const linkedPulls = {
      total: 3, open: 2, drafts: 1, merged: 1, closed: 0, authors: 2, unknownAuthors: 0, openPassed: 1,
      openBounced: 0, reviewable: 1, oldestPass: 84000, ciPassed: 1, quests: 2,
    };
    const source = { ...backend('one'), linkedPulls: { ...linkedPulls, rawIdentity: 'do not send' } };
    const projected = projectProgressDisplay(source);
    source.linkedPulls.authors = 8;
    expect(projected.linkedPulls).toEqual(linkedPulls);
    expect(JSON.stringify(projected)).not.toContain('do not send');
  });

  it('drops extra data from the display and keeps its own copy of the counts', () => {
    const source = backend('one');
    const projected = projectProgressDisplay({ ...source, originalBaseline: { ...source.originalBaseline!, scope: 'private provenance' } } as BackendProgress);
    expect(projected).toEqual(expanded);
    expect(JSON.stringify(projected)).not.toMatch(/private provenance|projectId|confirmedAt|slug-/);
    source.progress.done = 1;
    expect(projected.progress.done).toBe(12);
  });
});

describe('discovery progress reads', () => {
  it('uses anonymous public scope and the real viewer for other visible projects, preserving each identity', async () => {
    const getProjectProgress = vi.fn(async (slug: string) => backend(slug.replace('slug-', '')));
    const result = await loadDiscoveryProgress({ getProjectProgress }, [project('public'), project('private', 'PRIVATE')], 'member');
    expect(getProjectProgress.mock.calls).toEqual([['slug-public', null], ['slug-private', 'member']]);
    expect(result).toEqual({ public: expanded, private: expanded });
  });

  it('does not substitute foreign results or hide an actual database failure', async () => {
    const foreign = { getProjectProgress: vi.fn(async () => backend('foreign')) };
    await expect(loadDiscoveryProgress(foreign, [project('one')], null)).rejects.toThrow('identity mismatch');
    const getProjectProgress = vi.fn(async () => { throw new DomainError('NOT_FOUND', 'Private'); });
    expect(await loadDiscoveryProgress({ getProjectProgress }, [project('one')], null)).toEqual({ one: null });
    getProjectProgress.mockRejectedValue(new Error('Database offline'));
    await expect(loadDiscoveryProgress({ getProjectProgress }, [project('one')], null)).rejects.toThrow('Database offline');
  });

  it('keeps at most four project reads in flight while eventually returning every result', async () => {
    const gates = new Map<string, () => void>();
    let active = 0, max = 0;
    const getProjectProgress: AppContract['getProjectProgress'] = async slug => {
      active += 1; max = Math.max(max, active);
      await new Promise<void>(resolve => gates.set(slug, resolve));
      active -= 1;
      return backend(slug.replace('slug-', ''));
    };
    const pending = loadDiscoveryProgress({ getProjectProgress }, Array.from({ length: 11 }, (_, i) => project(String(i))), null);
    expect(gates.size).toBe(4);
    for (let i = 0; i < 11; i++) {
      await vi.waitFor(() => expect(gates.has(`slug-${i}`)).toBe(true));
      gates.get(`slug-${i}`)!();
    }
    expect(Object.keys(await pending)).toHaveLength(11);
    expect(max).toBe(4);
  });
});
