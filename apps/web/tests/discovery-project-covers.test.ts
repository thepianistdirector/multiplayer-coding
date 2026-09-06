import { describe, expect, it, vi } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import type { ProjectMedia } from '../lib/project-media-form';
import { loadPublicProjectCovers } from '../lib/discovery-project-covers';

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
