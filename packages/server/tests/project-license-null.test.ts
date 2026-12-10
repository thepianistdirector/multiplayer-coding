import { afterEach, describe, expect, it } from 'vitest';
import { createTestApp, ownerTestPool, resetTestApp } from './helpers/test-app.js';

describe('ordinary public project license intent', () => {
  let app: Awaited<ReturnType<typeof createTestApp>>;
  afterEach(async () => {
    if (app) await resetTestApp(app);
  });

  it.each([
    { label: 'explicit null stays unknown', supplied: { licenseSpdx: null }, expected: null },
    {
      label: 'explicit license is retained',
      supplied: { licenseSpdx: 'AGPL-3.0' },
      expected: 'AGPL-3.0',
    },
    { label: 'omitted license retains the existing default', supplied: {}, expected: 'MIT' },
  ])('$label on creation and persisted public readback', async ({ supplied, expected }) => {
    app = await createTestApp();
    await app.createSeedUser({
      id: 'usr_license',
      username: 'licensefixture',
      displayName: 'License fixture',
      email: 'license-fixture@local.test',
      password: 'password123',
    });
    const project = await app.createSeedProject('usr_license', {
      name: 'License intent fixture',
      slug: 'license-intent-fixture',
      tagline: 'Ordinary local fixture',
      descriptionMarkdown: 'A public open-source project.',
      visibility: 'PUBLIC',
      kind: 'OPEN_SOURCE',
      ...supplied,
    });
    expect(project.licenseSpdx).toBe(expected);
    expect((await app.getPublicProject(project.slug, 'usr_license')).licenseSpdx).toBe(expected);
    {
      const saved = await ownerTestPool()!.query<{ license_spdx: string | null }>(
        'SELECT license_spdx FROM projects WHERE id=$1',
        [project.id],
      );
      expect(saved.rows).toEqual([{ license_spdx: expected }]);
      expect((await app.getPublicProject(project.slug, 'usr_license')).licenseSpdx).toBe(expected);
    }
  });
});
