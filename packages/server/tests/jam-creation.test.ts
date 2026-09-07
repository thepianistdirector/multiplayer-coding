import { describe, expect, it } from 'vitest';
import { createTestApp } from './helpers/test-app.js';

describe('Build Jam address identity', () => {
  it('rejects duplicate and simultaneous creation without changing the existing URL destination', async () => {
    const app = await createTestApp();
    await app.createSeedUser({ id: 'host', username: 'jam_host', email: 'host@jam-qa.local.test', displayName: 'Host', password: 'password123', isJamHost: true });
    const input = { slug: 'qa-jam', name: 'Original Jam', description: 'Preserved original description', startsAt: Date.now(), endsAt: Date.now() + 86400000 };
    const first = await app.createJam('host', input);
    await expect(app.createJam('host', { ...input, name: 'Another jam' })).rejects.toMatchObject({ code: 'CONFLICT' });
    expect((await app.getJamBySlug(input.slug)).jam).toEqual({ ...input, id: first.id });
    const raced = await Promise.allSettled([
      app.createJam('host', { ...input, slug: 'racing-jam' }),
      app.createJam('host', { ...input, slug: 'racing-jam' }),
    ]);
    expect(raced.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(raced.filter((result) => result.status === 'rejected')).toMatchObject([{ reason: { code: 'CONFLICT' } }]);
  });
});
