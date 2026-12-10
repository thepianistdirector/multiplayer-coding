import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppContract, Project } from '@multiplayer/server';
import { loadCampaign, loadFeaturedCampaigns } from '../lib/landing-featured';

/*
 * Every app response here is a promise the test resolves by hand, so the tests
 * can observe which reads have started before any earlier one has answered, and
 * then answer them in a deliberately wrong order. No timers, no wall clock.
 */

type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void; reject: (reason: unknown) => void };

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Lets every pending continuation run. A macrotask turn, not a duration. */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

type Started = { key: string; viewer: string | null };

/**
 * An app whose reads are all gated: each call records itself and returns a
 * promise the test settles later by key. Keys name the method, slug and id.
 */
function controlledApp() {
  const started: Started[] = [];
  const gates = new Map<string, Deferred<unknown>>();
  const gate = (key: string): Deferred<unknown> => {
    let entry = gates.get(key);
    if (!entry) {
      entry = deferred<unknown>();
      gates.set(key, entry);
    }
    return entry;
  };
  const read = (key: string, viewer: string | null) => {
    started.push({ key, viewer });
    return gate(key).promise;
  };
  const app = {
    getProjectProgress: (slug: string, viewer: string | null) => read(`progress:${slug}`, viewer),
    listProjectMedia: (slug: string, viewer: string | null) => read(`media:${slug}`, viewer),
    listProjectTasks: (slug: string, viewer: string | null) => read(`tasks:${slug}`, viewer),
    loadProjectWorkspace: (slug: string, viewer: string | null) => read(`workspace:${slug}`, viewer),
  } as unknown as AppContract;
  return {
    app,
    started,
    keys: () => started.map((entry) => entry.key),
    resolve: (key: string, value: unknown) => gate(key).resolve(value),
    reject: (key: string, reason: unknown) => gate(key).reject(reason),
  };
}

function project(slug: string): Project {
  return {
    id: `id-${slug}`,
    slug,
    name: slug,
    tagline: `${slug} tagline`,
    category: '',
    descriptionMarkdown: '',
    kind: 'OPEN_SOURCE',
    visibility: 'PUBLIC',
    licenseSpdx: 'MIT',
  } as unknown as Project;
}

const progress = (slug: string) => ({ project: project(slug), progress: { total: 10, done: 3, active: 2, blocked: 1, cancelled: 4 }, waves: { total: 2, done: 0 }, originalBaseline: { projectId: `id-${slug}`, taskCount: 5, waveCount: 1, confirmedAt: 1 } });
const task = (id: string, projectId: string, status = 'READY') => ({ id, projectId, title: `Task ${id}`, status });
const workspace = (owner: string) => ({
  members: [{ role: 'OWNER', displayName: owner }, { role: 'MEMBER', displayName: 'someone' }],
});

/** Answers every read of one project with plain rows that belong to it. */
function answerProject(fake: ReturnType<typeof controlledApp>, p: Project) {
  fake.resolve(`tasks:${p.slug}`, { project: { slug: p.slug }, tasks: [task(`${p.slug}-t1`, p.id)] });
  fake.resolve(`workspace:${p.slug}`, workspace(`${p.slug} owner`));
  fake.resolve(`media:${p.slug}`, []);
  fake.resolve(`progress:${p.slug}`, progress(p.slug));
}

describe('featured landing reads', () => {
  let warn: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    warn.mockRestore();
  });

  it('loads only the scoped public first cover, and does not substitute another project image', async () => {
    const fake = controlledApp(); const p = project('alpha');
    const foreign = { id: 'foreign', projectId: 'id-omega', position: 0 };
    const second = { id: 'second', projectId: p.id, position: 1 };
    const first = { id: 'first', projectId: p.id, position: 0 };
    const media = vi.fn().mockResolvedValue([foreign, second, first]); fake.app.listProjectMedia = media;
    const pending = loadCampaign(fake.app, p); answerProject(fake, p);
    expect((await pending).cover).toEqual(first); expect(media).toHaveBeenCalledWith('alpha', null);
    media.mockResolvedValue([foreign, second]);
    expect((await loadCampaign(fake.app, p)).cover).toBeNull();
    media.mockRejectedValue(new Error('Read unavailable'));
    await expect(loadCampaign(fake.app, p)).rejects.toThrow('Read unavailable');
  });

  it('starts every featured project’s reads before the first project has answered, and keeps the featured order', async () => {
    const fake = controlledApp();
    const [a, b, c, d] = ['alpha', 'beta', 'gamma', 'delta'].map(project) as [Project, Project, Project, Project];
    const pending = loadFeaturedCampaigns(fake.app, [a, b, c, d]);
    await settle();

    // Nothing has been answered, yet all four independent reads of every project are in flight.
    for (const p of [a, b, c, d]) {
      expect(fake.keys()).toContain(`tasks:${p.slug}`);
      expect(fake.keys()).toContain(`workspace:${p.slug}`);
      expect(fake.keys()).toContain(`media:${p.slug}`);
      expect(fake.keys()).toContain(`progress:${p.slug}`);
    }
    expect(fake.started).toHaveLength(16);
    // Every read is anonymous.
    expect(fake.started.every((entry) => entry.viewer === null)).toBe(true);

    // Answer the last project first and the first project last.
    for (const p of [d, c, b, a]) {
      answerProject(fake, p);
      await settle();
    }
    const loaded = await pending;
    expect(loaded.map((entry) => entry.project.slug)).toEqual(['alpha', 'beta', 'gamma', 'delta']);
    expect(loaded.map((entry) => entry.owner)).toEqual(['alpha owner', 'beta owner', 'gamma owner', 'delta owner']);
    expect(loaded.map((entry) => entry.tasks.map((t) => t.id))).toEqual([['alpha-t1'], ['beta-t1'], ['gamma-t1'], ['delta-t1']]);
    expect(loaded.map((entry) => entry.members)).toEqual([2, 2, 2, 2]);
    expect(loaded.map(entry => entry.projectProgress)).toEqual([a, b, c, d].map(p => progress(p.slug)));
    expect(loaded.every(entry => entry.projectProgress.progress.total !== entry.tasks.length)).toBe(true);
  });

  it('drops a task that belongs to another project', async () => {
    const fake = controlledApp();
    const p = project('alpha');
    const pending = loadCampaign(fake.app, p);
    fake.resolve('tasks:alpha', {
      project: { slug: 'alpha' },
      tasks: [task('t1', 'id-alpha'), task('t2', 'id-omega'), task('t3', 'id-alpha', 'DONE')],
    });
    fake.resolve('workspace:alpha', workspace('alpha owner'));
    fake.resolve('media:alpha', []);
    fake.resolve('progress:alpha', progress('alpha'));
    const loaded = await pending;
    expect(loaded.tasks.map((t) => t.id)).toEqual(['t1', 't3']);
    expect(warn).toHaveBeenCalledWith('[landing] task t2 listed under alpha belongs to project id-omega');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('keeps no tasks when the task list came back for another project', async () => {
    const fake = controlledApp();
    const p = project('alpha');
    const pending = loadCampaign(fake.app, p);
    fake.resolve('tasks:alpha', { project: { slug: 'omega' }, tasks: [task('t1', 'id-alpha')] });
    fake.resolve('workspace:alpha', workspace('alpha owner'));
    fake.resolve('media:alpha', []);
    fake.resolve('progress:alpha', progress('alpha'));
    expect((await pending).tasks).toEqual([]);
    expect(warn).toHaveBeenCalledWith('[landing] tasks for alpha came back for omega; dropped');
  });

  it('rejects the whole load when one read fails, as the sequential loop did', async () => {
    const fake = controlledApp();
    const [a, b] = ['alpha', 'beta'].map(project) as [Project, Project];
    const pending = loadFeaturedCampaigns(fake.app, [a, b]);
    await settle();
    fake.reject('tasks:alpha', new Error('tasks unavailable'));
    await expect(pending).rejects.toThrow('tasks unavailable');
  });
});
