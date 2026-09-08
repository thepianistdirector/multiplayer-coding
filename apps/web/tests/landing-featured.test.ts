import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppContract, Project } from '@multiplayer/server';
import {
  CHANNEL_LIMIT,
  VIEW_LIMIT,
  loadCampaign,
  loadFeaturedCampaigns,
  readBusiestThread,
} from '../lib/landing-featured';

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
    listProjectProposals: (slug: string, viewer: string | null) => read(`proposals:${slug}`, viewer),
    loadProjectWorkspace: (slug: string, viewer: string | null) => read(`workspace:${slug}`, viewer),
    listProjectReleases: (slug: string, viewer: string | null) => read(`releases:${slug}`, viewer),
    getScopedProposalView: (slug: string, id: string, viewer: string | null) => read(`poll:${slug}:${id}`, viewer),
    getScopedChannel: (slug: string, id: string, viewer: string | null) => read(`channel:${slug}:${id}`, viewer),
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

const proposal = (id: string, status: string) => ({ id, title: `Proposal ${id}`, body: '', status, advisory: null });
const view = (slug: string, id: string, status = 'VOTING') => ({
  project: { slug },
  proposal: proposal(id, status),
  options: [],
  totalVotes: 0,
});
const progress = (slug: string) => ({ project: project(slug), progress: { total: 10, done: 3, active: 2, blocked: 1, cancelled: 4 }, waves: { total: 2, done: 0 }, originalBaseline: { projectId: `id-${slug}`, taskCount: 5, waveCount: 1, confirmedAt: 1 } });
const task = (id: string, projectId: string, status = 'READY') => ({ id, projectId, title: `Task ${id}`, status });
const workspace = (owner: string, channels: { id: string; name: string }[] = []) => ({
  members: [{ role: 'OWNER', displayName: owner }, { role: 'MEMBER', displayName: 'someone' }],
  channels,
});

/** Answers every non-poll read of one project with plain rows that belong to it. */
function answerProject(
  fake: ReturnType<typeof controlledApp>,
  p: Project,
  proposals: ReturnType<typeof proposal>[],
) {
  fake.resolve(`tasks:${p.slug}`, { project: { slug: p.slug }, tasks: [task(`${p.slug}-t1`, p.id)] });
  fake.resolve(`workspace:${p.slug}`, workspace(`${p.slug} owner`));
  fake.resolve(`media:${p.slug}`, []);
  fake.resolve(`progress:${p.slug}`, progress(p.slug));
  fake.resolve(`releases:${p.slug}`, { releases: [{ id: `${p.slug}-r1` }] });
  fake.resolve(`proposals:${p.slug}`, { project: { slug: p.slug }, proposals });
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
    const pending = loadCampaign(fake.app, p); answerProject(fake, p, []);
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

    // Nothing has been answered, yet all six independent reads of every project are in flight.
    for (const p of [a, b, c, d]) {
      expect(fake.keys()).toContain(`tasks:${p.slug}`);
      expect(fake.keys()).toContain(`proposals:${p.slug}`);
      expect(fake.keys()).toContain(`workspace:${p.slug}`);
      expect(fake.keys()).toContain(`releases:${p.slug}`);
      expect(fake.keys()).toContain(`media:${p.slug}`);
      expect(fake.keys()).toContain(`progress:${p.slug}`);
    }
    expect(fake.started).toHaveLength(24);
    // Every read is anonymous.
    expect(fake.started.every((entry) => entry.viewer === null)).toBe(true);

    // Answer the last project first and the first project last.
    for (const p of [d, c, b, a]) {
      answerProject(fake, p, [proposal(`${p.slug}-p1`, 'VOTING')]);
      await settle();
      fake.resolve(`poll:${p.slug}:${p.slug}-p1`, view(p.slug, `${p.slug}-p1`));
    }
    const loaded = await pending;
    expect(loaded.map((entry) => entry.project.slug)).toEqual(['alpha', 'beta', 'gamma', 'delta']);
    expect(loaded.map((entry) => entry.owner)).toEqual(['alpha owner', 'beta owner', 'gamma owner', 'delta owner']);
    expect(loaded.map((entry) => entry.views.map((v) => v.proposal.id))).toEqual([
      ['alpha-p1'],
      ['beta-p1'],
      ['gamma-p1'],
      ['delta-p1'],
    ]);
    expect(loaded.map((entry) => entry.tasks.map((t) => t.id))).toEqual([['alpha-t1'], ['beta-t1'], ['gamma-t1'], ['delta-t1']]);
    expect(loaded.map((entry) => entry.releases)).toEqual([1, 1, 1, 1]);
    expect(loaded.map((entry) => entry.members)).toEqual([2, 2, 2, 2]);
    expect(loaded.map(entry => entry.projectProgress)).toEqual([a, b, c, d].map(p => progress(p.slug)));
    expect(loaded.every(entry => entry.projectProgress.progress.total !== entry.tasks.length)).toBe(true);
  });

  it('starts one project’s poll reads as soon as its proposals are known, without waiting for another project', async () => {
    const fake = controlledApp();
    const [a, b] = ['alpha', 'beta'].map(project) as [Project, Project];
    const pending = loadFeaturedCampaigns(fake.app, [a, b]);
    await settle();

    // Only beta's proposals answer. Its poll reads must begin while every alpha read is still open.
    fake.resolve('proposals:beta', { project: { slug: 'beta' }, proposals: [proposal('beta-p1', 'DISCUSSION')] });
    await settle();
    expect(fake.keys()).toContain('poll:beta:beta-p1');
    expect(fake.keys().filter((key) => key.startsWith('poll:alpha'))).toEqual([]);

    answerProject(fake, a, [proposal('alpha-p1', 'VOTING')]);
    fake.resolve('tasks:beta', { project: { slug: 'beta' }, tasks: [] });
    fake.resolve('workspace:beta', workspace('beta owner'));
    fake.resolve('media:beta', []);
    fake.resolve('progress:beta', progress('beta'));
    fake.resolve('releases:beta', { releases: [] });
    await settle();
    fake.resolve('poll:alpha:alpha-p1', view('alpha', 'alpha-p1'));
    fake.resolve('poll:beta:beta-p1', view('beta', 'beta-p1', 'DISCUSSION'));
    const loaded = await pending;
    expect(loaded.map((entry) => entry.project.slug)).toEqual(['alpha', 'beta']);
    expect(loaded[1]?.views.map((v) => v.proposal.id)).toEqual(['beta-p1']);
  });

  it('requests the chosen polls together, keeps them in chosen order, and drops a view for another project', async () => {
    const fake = controlledApp();
    const p = project('alpha');
    const pending = loadCampaign(fake.app, p);
    await settle();

    // Six proposals: open ones first by id, then closed by id, cut at VIEW_LIMIT.
    fake.resolve('proposals:alpha', {
      project: { slug: 'alpha' },
      proposals: [
        proposal('p6', 'DECIDED_APPROVED'),
        proposal('p3', 'VOTING'),
        proposal('p5', 'DECIDED_REJECTED'),
        proposal('p1', 'DISCUSSION'),
        proposal('p2', 'VOTING'),
        proposal('p4', 'DEFERRED'),
      ],
    });
    await settle();
    const polls = fake.keys().filter((key) => key.startsWith('poll:'));
    // All chosen views are in flight at once, in the chosen order, while tasks, workspace and releases are still open.
    expect(polls).toEqual(['poll:alpha:p1', 'poll:alpha:p2', 'poll:alpha:p3', 'poll:alpha:p4']);
    expect(polls).toHaveLength(VIEW_LIMIT);

    // Answer them backwards; p2 comes back for another project and must be dropped.
    fake.resolve('poll:alpha:p4', view('alpha', 'p4', 'DEFERRED'));
    fake.resolve('poll:alpha:p3', view('alpha', 'p3'));
    fake.resolve('poll:alpha:p2', view('omega', 'p2'));
    fake.resolve('poll:alpha:p1', view('alpha', 'p1', 'DISCUSSION'));
    // A task listed under alpha but belonging to another project is dropped too.
    fake.resolve('tasks:alpha', {
      project: { slug: 'alpha' },
      tasks: [task('t1', 'id-alpha'), task('t2', 'id-omega'), task('t3', 'id-alpha', 'DONE')],
    });
    fake.resolve('workspace:alpha', workspace('alpha owner', [{ id: 'c1', name: 'general' }]));
    fake.resolve('media:alpha', []);
    fake.resolve('progress:alpha', progress('alpha'));
    fake.resolve('releases:alpha', { releases: [] });

    const loaded = await pending;
    expect(loaded.views.map((v) => v.proposal.id)).toEqual(['p1', 'p3', 'p4']);
    expect(loaded.proposals).toHaveLength(6);
    expect(loaded.tasks.map((t) => t.id)).toEqual(['t1', 't3']);
    expect(loaded.channels).toEqual([{ id: 'c1', name: 'general' }]);
    expect(warn).toHaveBeenCalledWith('[landing] poll p2 for alpha came back for omega; dropped');
    expect(warn).toHaveBeenCalledWith('[landing] task t2 listed under alpha belongs to project id-omega');
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('keeps no proposals and reads no polls when the proposal list came back for another project', async () => {
    const fake = controlledApp();
    const p = project('alpha');
    const pending = loadCampaign(fake.app, p);
    await settle();
    fake.resolve('proposals:alpha', { project: { slug: 'omega' }, proposals: [proposal('p1', 'VOTING')] });
    fake.resolve('tasks:alpha', { project: { slug: 'omega' }, tasks: [task('t1', 'id-alpha')] });
    fake.resolve('workspace:alpha', workspace('alpha owner'));
    fake.resolve('media:alpha', []);
    fake.resolve('progress:alpha', progress('alpha'));
    fake.resolve('releases:alpha', { releases: [] });
    const loaded = await pending;
    expect(loaded.proposals).toEqual([]);
    expect(loaded.views).toEqual([]);
    expect(loaded.tasks).toEqual([]);
    expect(fake.keys().some((key) => key.startsWith('poll:'))).toBe(false);
    expect(warn).toHaveBeenCalledWith('[landing] proposals for alpha came back for omega; dropped');
    expect(warn).toHaveBeenCalledWith('[landing] tasks for alpha came back for omega; dropped');
  });

  it('rejects the whole load when one read fails, as the sequential loop did', async () => {
    const fake = controlledApp();
    const [a, b] = ['alpha', 'beta'].map(project) as [Project, Project];
    const pending = loadFeaturedCampaigns(fake.app, [a, b]);
    await settle();
    fake.resolve('proposals:alpha', { project: { slug: 'alpha' }, proposals: [proposal('p1', 'VOTING')] });
    await settle();
    fake.reject('poll:alpha:p1', new Error('poll unavailable'));
    await expect(pending).rejects.toThrow('poll unavailable');
  });

  it('reads at most four channels at once and keeps the earliest of equally busy ones', async () => {
    const fake = controlledApp();
    const channels = ['c1', 'c2', 'c3', 'c4', 'c5'].map((id) => ({ id, name: id }));
    const pending = readBusiestThread(fake.app, { slug: 'alpha' }, channels as never);
    await settle();
    const reads = fake.keys();
    expect(reads).toEqual(['channel:alpha:c1', 'channel:alpha:c2', 'channel:alpha:c3', 'channel:alpha:c4']);
    expect(reads).toHaveLength(CHANNEL_LIMIT);
    expect(fake.started.every((entry) => entry.viewer === null)).toBe(true);

    // Answer backwards; c2 and c4 tie at two messages, c2 comes first in the project's order.
    fake.resolve('channel:alpha:c4', { messages: [{ id: 'm1' }, { id: 'm2' }] });
    fake.resolve('channel:alpha:c3', { messages: [] });
    fake.resolve('channel:alpha:c2', { messages: [{ id: 'm3' }, { id: 'm4' }] });
    fake.resolve('channel:alpha:c1', { messages: [{ id: 'm5' }] });
    const thread = await pending;
    expect(thread?.channel.id).toBe('c2');
    expect(thread?.messages.map((m) => (m as { id: string }).id)).toEqual(['m3', 'm4']);
  });

  it('returns null when no channel has a message or there are no channels', async () => {
    const fake = controlledApp();
    const silent = readBusiestThread(fake.app, { slug: 'alpha' }, [{ id: 'c1', name: 'c1' }] as never);
    await settle();
    fake.resolve('channel:alpha:c1', { messages: [] });
    expect(await silent).toBeNull();

    const none = controlledApp();
    expect(await readBusiestThread(none.app, { slug: 'alpha' }, [])).toBeNull();
    expect(none.started).toHaveLength(0);
  });
});
