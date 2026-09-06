import { afterEach, describe, expect, it } from 'vitest';
import { createTestApp, resetTestApp } from './helpers/test-app.js';
import { hydrateDatabase } from '../src/models.js';

const input = (slug: string) => ({ name: slug, slug, tagline: 'Ordinary beta fixture', descriptionMarkdown: 'A public open-source project.', visibility: 'PUBLIC' as const, kind: 'OPEN_SOURCE' as const, licenseSpdx: 'AGPL-3.0' });
describe('ordinary public beta creation', () => {
  let app: Awaited<ReturnType<typeof createTestApp>>;
  afterEach(async () => { if (app) await resetTestApp(app); });
  it('creates a fifth public project and concurrent additional projects without a paid plan', async () => {
    app = await createTestApp();
    await app.createSeedUser({ id: 'usr_beta', username: 'beta', displayName: 'Beta creator', email: 'beta@local.test', password: 'password123' });
    for (let n = 1; n <= 4; n++) await app.createSeedProject('usr_beta', input(`beta-${n}`));
    const fifth = await app.createSeedProject('usr_beta', input('beta-5'));
    expect(fifth.betaFree).toBe(true);
    const more = await Promise.all([app.createSeedProject('usr_beta', input('beta-6')), app.createSeedProject('usr_beta', input('beta-7'))]);
    expect(more).toHaveLength(2);
    for (const project of [fifth, ...more]) {
      const saved = await app.getPublicProject(project.slug, 'usr_beta');
      expect(saved.betaFree).toBe(true);
      expect(saved.licenseSpdx).toBe('AGPL-3.0');
      expect(saved.ownerUserId).toBe('usr_beta');
    }
  });
  it('preserves the beta grandfathering marker when old file data is loaded', async () => {
    app = await createTestApp();
    await app.createSeedUser({ id: 'usr_beta', username: 'beta', displayName: 'Beta creator', email: 'beta@local.test', password: 'password123' });
    const project = await app.createSeedProject('usr_beta', input('legacy-beta'));
    const { betaFree: _betaFree, ...legacy } = project;
    const loaded = hydrateDatabase({ projects: [legacy] });
    expect(loaded.projects[0]?.betaFree).toBe(true);
    expect(hydrateDatabase({ projects: [{ ...project, betaFree: false }] }).projects[0]?.betaFree).toBe(false);
  });
});
