import { describe, expect, it } from 'vitest';
import { createTestApp } from './helpers/test-app.js';

/*
 * A project's slug is its page address. The browser form checks it, but agents
 * create projects through MCP, so the server has to refuse one that is not an address.
 */
describe('project address', () => {
  it('is refused unless it is lowercase words joined by single dashes, at most 48 characters', async () => {
    const app = await createTestApp();
    const owner = await app.createLocalUser({
      email: 'owner@local.test',
      username: 'owneruser',
      displayName: 'Owner',
      password: 'password123',
    });
    const create = (slug: string) =>
      app.createSeedProject(owner.id, {
        name: 'Night market',
        slug,
        tagline: 't',
        descriptionMarkdown: 'd',
        visibility: 'PUBLIC',
        kind: 'OPEN_SOURCE',
      });

    for (const slug of ['', 'Night Market', 'night/market', 'night--market', '-night', 'night-', 'n'.repeat(49)]) {
      await expect(create(slug), JSON.stringify(slug)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    }
    await expect(create('night-market-2')).resolves.toMatchObject({ slug: 'night-market-2' });
    await expect(create('n'.repeat(48))).resolves.toMatchObject({ slug: 'n'.repeat(48) });
  });
});
