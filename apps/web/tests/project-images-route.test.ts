import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ revalidate: vi.fn(), update: vi.fn(), app: {} }));
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidate }));
vi.mock('../lib/app-instance', () => ({ getApp: async () => mocks.app }));
vi.mock('../lib/session', () => ({ readSessionToken: async () => 'scoped-session' }));
vi.mock('../lib/project-media-handlers', () => ({ handleUpdateProjectMedia: mocks.update }));
import { PUT } from '../app/api/v1/projects/[projectSlug]/images/route';
describe('saved gallery invalidation', () => {
  beforeEach(() => vi.clearAllMocks());
  it.each([200, 409, 503])('invalidates the homepage and story picker only after confirmed save (%i)', async (status) => {
    mocks.update.mockResolvedValue(new Response(null, { status }));
    const result = await PUT(new Request('https://tanduna.test/api/v1/projects/example/images', { method: 'PUT' }), { params: Promise.resolve({ projectSlug: 'example' }) });
    expect(result.status).toBe(status);
    if (status === 200) {
      expect(mocks.revalidate).toHaveBeenCalledWith('/');
      expect(mocks.revalidate).toHaveBeenCalledWith('/projects/example/settings/story');
      expect(mocks.revalidate).toHaveBeenCalledWith('/projects/example');
    } else expect(mocks.revalidate).not.toHaveBeenCalled();
  });
});
