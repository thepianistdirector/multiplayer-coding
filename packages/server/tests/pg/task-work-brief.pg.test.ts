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
    const project = await harness.app.createSeedProject(
      'usr_owner',
      projectInput('field-atlas', { name: 'Field **Atlas**', category: 'civic' }),
    );
    const task = await harness.app.createTask('usr_owner', project.id, fields);

    // This original read fixture represents a legacy task, not a new maintainer draft.
    await harness.owner.query("UPDATE task_publication_entries SET state = 'LEGACY_UNREVIEWED' WHERE task_id = $1", [task.id]);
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

  it.each([
    ['repo_field_atlas', 'The saved task repository ID matches this connection record.'],
    [null, 'No repository ID is saved in this task revision.'],
    ['repo_different', 'The saved task repository ID differs from this connection.'],
  ])('ordinary connected repository task brief pg preserves saved ID %s and current location', async (repositoryId, label) => {
    const project = await harness.app.createSeedProject('usr_owner', projectInput('connected-brief'));
    const task = await harness.app.createTask('usr_owner', project.id, { ...fields, repositoryId });
    await harness.owner.query(`INSERT INTO repositories (
      id, project_id, name, external_id, created_at, provider, installation_id,
      provider_repository_id, repository_node_id, owner_provider_id, owner_node_id,
      owner_login, full_name, html_url, default_branch, visibility, connected_by_user_id, refreshed_at
    ) VALUES ('repo_field_atlas', $1, 'atlas', '2', 1, 'github', 1, '2', 'R_2', '3', 'U_3',
      'fixture', 'fixture/atlas', 'https://github.com/fixture/atlas', 'unverified-default-branch', 'PUBLIC', 'usr_owner', 2)`, [project.id]);
    const before = await harness.owner.query('SELECT * FROM tasks WHERE id = $1', [task.id]);
    const first = await harness.app.getTaskWorkBrief(project.slug, task.id, 'usr_owner');
    expect(first.markdown).toContain('https://github.com/fixture/atlas');
    expect(first.markdown).toContain(label);
    expect(first.markdown).toContain('outside any approved immutable task revision and its publication content hash');
    expect(first.markdown).toContain('```text\nabc123\n```');
    expect(first.markdown).not.toContain('unverified-default-branch');
    await harness.owner.query("UPDATE repositories SET html_url = 'https://github.com/fixture/replacement', full_name = 'fixture/replacement' WHERE id = 'repo_field_atlas'");
    const reloaded = await harness.app.getTaskWorkBrief(project.slug, task.id, 'usr_owner');
    expect(reloaded.markdown).toContain('https://github.com/fixture/replacement');
    expect(reloaded.markdown).not.toContain('https://github.com/fixture/atlas');
    expect((await harness.owner.query('SELECT * FROM tasks WHERE id = $1', [task.id])).rows).toEqual(before.rows);
  });

});
