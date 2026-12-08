import { describe, expect, it, vi } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import type { ProjectMedia } from '../lib/project-media-form';
import { loadPublicProjectCovers } from '../lib/discovery-project-covers';
import { loadPublicDiscoveryCards } from '../lib/project-progress';

const project = (id: string, visibility = 'PUBLIC') => ({ id, slug: id, visibility });
const media = (projectId: string, position = 0): ProjectMedia => ({
  id: `${projectId}-image-${position}`, projectId, position, altText: 'Saved cover words',
  caption: 'Saved caption', isReference: false, contentType: 'image/png', byteSize: 123,
  createdAt: 1, expiresAt: null,
});

describe('public discovery image reads', () => {
  it('uses anonymous reads only for public projects and returns the saved first image', async () => {
    const first = media('public');
    const listProjectMedia = vi.fn().mockResolvedValue([first, media('public', 1)]);
    expect(await loadPublicProjectCovers({ listProjectMedia }, [
      project('public'), project('private', 'PRIVATE'), project('unlisted', 'UNLISTED'),
    ])).toEqual({ public: first });
    expect(listProjectMedia.mock.calls).toEqual([['public', null]]);
  });

  it('does not display an unrelated or staged image or promote a non-cover image', async () => {
    for (const first of [media('other'), { ...media('public'), projectId: null }, media('public', 1)]) {
      const listProjectMedia = vi.fn().mockResolvedValue([first, media('public')]);
      expect(await loadPublicProjectCovers({ listProjectMedia }, [project('public')]))
        .toEqual({ public: null });
    }
  });

  it('falls back when an empty gallery or visibility change removes public access', async () => {
    const listProjectMedia = vi.fn().mockResolvedValueOnce([])
      .mockRejectedValueOnce(new DomainError('NOT_FOUND', 'Project not found'));
    expect(await loadPublicProjectCovers({ listProjectMedia }, [project('empty'), project('revoked')]))
      .toEqual({ empty: null, revoked: null });
  });

  it('does not misreport a database failure as an empty saved gallery', async () => {
    const failure = new Error('Database unavailable');
    const listProjectMedia = vi.fn().mockRejectedValue(failure);
    await expect(loadPublicProjectCovers({ listProjectMedia }, [project('public')]))
      .rejects.toBe(failure);
  });

  it('bounds simultaneous gallery reads while covering every public result', async () => {
    let running = 0;
    let peak = 0;
    const listProjectMedia = vi.fn(async (slug: string) => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 1));
      running -= 1;
      return [media(slug)];
    });
    const results = await loadPublicProjectCovers({ listProjectMedia },
      Array.from({ length: 13 }, (_, index) => project(`public-${index}`)));
    expect(Object.keys(results)).toHaveLength(13);
    expect(listProjectMedia).toHaveBeenCalledTimes(13);
    expect(peak).toBeLessThanOrEqual(4);
    expect(running).toBe(0);
  });
});

describe('batched public discovery cards', () => {
  const progress = (id: string) => ({
    project: { id }, progress: { total: 3, done: 1, active: 0, blocked: 0, cancelled: 1 },
    waves: { total: 1, done: 0 }, originalBaseline: null,
  });
  it('reads every public project in one call and maps cover and progress by project', async () => {
    const listPublicProjectCards = vi.fn().mockResolvedValue([
      { progress: progress('a'), cover: media('a') },
      { progress: progress('b'), cover: media('b', 1) },
    ]);
    const result = await loadPublicDiscoveryCards({ listPublicProjectCards } as never, [{ id: 'a' }, { id: 'b' }, { id: 'gone' }]);
    expect(listPublicProjectCards.mock.calls).toEqual([[['a', 'b', 'gone']]]);
    expect(result.covers).toEqual({ a: media('a'), b: null, gone: null });
    expect(result.progress.a).toEqual({ progress: { total: 3, done: 1, active: 0, blocked: 0, cancelled: 1 }, waves: { total: 1, done: 0 }, originalTaskCount: null });
    expect(result.progress.gone).toBeNull();
  });
  it('skips the read with no public projects and rejects a card for another project', async () => {
    const none = vi.fn();
    expect(await loadPublicDiscoveryCards({ listPublicProjectCards: none } as never, [])).toEqual({ covers: {}, progress: {} });
    expect(none).not.toHaveBeenCalled();
    const wrong = vi.fn().mockResolvedValue([{ progress: progress('x'), cover: null }]);
    await expect(loadPublicDiscoveryCards({ listPublicProjectCards: wrong } as never, [{ id: 'a' }])).rejects.toThrow('identity mismatch');
  });
});
