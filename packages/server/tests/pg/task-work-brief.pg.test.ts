import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { TaskRevisionFields } from '@multiplayer/domain';
import {
  insertUser,
  openPgHarness,
  PG_ENABLED,
  projectInput,
  resetHarness,
  type PgHarness,
} from './harness.js';

const fields: TaskRevisionFields = {
  title: 'Map `survey` sites',
  goal: 'Document the **current** mapping gap.',
  body: 'Keep this Markdown.\n\n```ts\nconst marker = "saved";\n```\n\nDo not rewrite it.',
  acceptanceCriteria: ['Preserve `siteId`.', 'Render:\n\n- first\n- second'],
  repositoryId: 'repo_field_atlas',
  baseSha: 'abc123',
  allowedPaths: ['src/maps/**', 'docs/field-notes.md'],
  prohibitedPaths: ['.env'],
  requiredCommands: ['pnpm test -- --runInBand', 'pnpm typecheck'],
  networkPolicy: 'full',
  secretScope: ['PRIVATE_TOKEN_VALUE'],
  maxExecutionPermissions: ['workspace-write-private-marker'],
  expectedArtifactType: 'pull_request',
};

describe.skipIf(!PG_ENABLED)('saved task work brief pg', () => {
  let harness: PgHarness;

  beforeAll(async () => {
    harness = await openPgHarness();
  });

  beforeEach(async () => {
    await resetHarness(harness);
    await insertUser(harness.owner, {
      id: 'usr_owner',
      email: 'owner@local.test',
      username: 'owner',
    });
  });

  afterAll(async () => {
    await harness?.close();
  });

  it('reads the saved task fields and returns stable Markdown without protocol metadata', async () => {
    const project = await harness.app.createProject(
      'usr_owner',
      projectInput('field-atlas', { name: 'Field **Atlas**', category: 'civic' }),
    );
    const task = await harness.app.createTask('usr_owner', project.id, fields);

    const first = await harness.app.getTaskWorkBrief(project.slug, task.id, null);
    const second = await harness.app.getTaskWorkBrief(project.slug, task.id, null);

    expect(second).toEqual(first);
    expect(first.filename).toBe(`field-atlas-${task.id}-work-brief.md`);
    expect(first.markdown).toContain(`\`\`\`text\n${project.id}\n\`\`\``);
    expect(first.markdown).toContain(`\`\`\`text\n${task.id}\n\`\`\``);
    expect(first.markdown).toContain('```text\n1\n```');
    expect(first.markdown).toContain(fields.goal);
    expect(first.markdown).toContain(fields.body);
    expect(first.markdown).toContain(fields.acceptanceCriteria[1]);
    expect(first.markdown).toContain('```text\nrepo_field_atlas\n```');
    expect(first.markdown).toContain('```text\nabc123\n```');
    expect(first.markdown).toContain('```text\nsrc/maps/**\n```');
    expect(first.markdown).toContain('```sh\npnpm typecheck\n```');
    expect(first.markdown).not.toContain(task.revisionId);
    expect(first.markdown).not.toContain(task.revisionHash);
    expect(first.markdown).not.toContain('PRIVATE_TOKEN_VALUE');
    expect(first.markdown).not.toContain('workspace-write-private-marker');
  });
});
