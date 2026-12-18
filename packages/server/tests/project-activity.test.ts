import type { TaskRevisionFields } from '@multiplayer/domain';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSeededTestApp, testQuery, type TestApp } from './helpers/test-app.js';

const fields: TaskRevisionFields = {
  title: 'Add a night theme',
  goal: 'The site is readable at night.',
  body: 'Add a night theme from the same tokens.',
  acceptanceCriteria: ['Every page passes AA contrast at night.'],
  repositoryId: null,
  baseSha: null,
  allowedPaths: ['apps/web/**'],
  prohibitedPaths: [],
  requiredCommands: ['pnpm test'],
  networkPolicy: 'none',
  secretScope: [],
  maxExecutionPermissions: ['workspace-write'],
  expectedArtifactType: 'pull_request',
};

const HOUR = 3_600_000;
const START = Date.UTC(2026, 11, 10, 12);

describe('recent activity on a public project card', () => {
  let app: TestApp;
  let projectId: string;
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(START);
    app = await createSeededTestApp();
    projectId = (await app.getProjectBySlug('neon-colony', 'usr_bob')).id;
    // The project's one connected repository: publishing needs it, and the pull requests below are opened in it.
    await testQuery(
      `INSERT INTO repositories (id, project_id, provider, installation_id, provider_repository_id, repository_node_id, owner_provider_id,
         owner_node_id, owner_login, name, full_name, html_url, default_branch, visibility, connected_by_user_id, created_at, refreshed_at)
       VALUES ('conn_activity', $1, 'github', 1, '4242', 'R', 'O', 'O', 'octo', 'activity', 'octo/activity', 'https://github.com/octo/activity', 'main', 'PUBLIC', 'usr_bob', 1, 1)`,
      [projectId],
    );
  });
  afterEach(() => vi.useRealTimers());

  const activity = async () => (await app.listPublicProjectCards([projectId]))[0]!.activity;

  it('is empty until a quest is published, so a draft never shows', async () => {
    await app.createTask('usr_bob', projectId, { ...fields, title: 'Unannounced work' });
    expect(await activity()).toBeNull();
  });

  it('names the latest thing that happened to a published quest', async () => {
    const task = await app.createTask('usr_bob', projectId, fields);
    await app.publishQuest('usr_bob', task.id);
    expect(await activity()).toEqual({ kind: 'added', taskId: task.id, questTitle: fields.title, at: START });

    vi.setSystemTime(START + HOUR);
    await app.claimTask('usr_alice', task.id);
    expect(await activity()).toEqual({ kind: 'claimed', taskId: task.id, questTitle: fields.title, at: START + HOUR });

    vi.setSystemTime(START + 2 * HOUR);
    await app.markQuestDone('usr_bob', task.id, 7);
    // The maintainer can record an older merge today. Only a GitHub record identifies the merge time.
    expect(await activity()).toEqual({ kind: 'completed', taskId: task.id, questTitle: fields.title, at: START + 2 * HOUR });
  });

  /** A published quest with one pull request on it, opened an hour in. */
  async function questWithPull(state: 'open' | 'merged', draft: boolean) {
    const task = await app.createTask('usr_bob', projectId, fields);
    await app.publishQuest('usr_bob', task.id);
    await testQuery(
      `INSERT INTO gauntlet_pulls (id, provider, provider_repository_id, pull_number, project_id, connection_id, task_id, title, html_url,
         pull_state, draft, head_sha, requested_at, publish_state, created_at, updated_at)
       VALUES ('gpr_activity', 'github', '4242', 1, $1, 'conn_activity', $2, 'Night theme', 'https://github.com/octo/activity/pull/1',
         $3, $4, $5, $6, 'NONE', $6, $6)`,
      [projectId, task.id, state, draft, 'a'.repeat(40), START + HOUR],
    );
    return task;
  }

  it('counts distinct visible work and public authors once across quests, with identical card and detail totals', async () => {
    const first = await questWithPull('open', true);
    const second = await app.createTask('usr_bob', projectId, { ...fields, title: 'Polish the preview' });
    await app.publishQuest('usr_bob', second.id);
    const hidden = await app.createTask('usr_bob', projectId, { ...fields, title: 'Unpublished brief' });
    const head = 'a'.repeat(40);
    await testQuery(
      "UPDATE gauntlet_pulls SET author_login='Anna',status='PASSED',evaluated_sha=head_sha,evaluated_at=$1 WHERE id='gpr_activity'",
      [START],
    );
    await testQuery(
      `INSERT INTO gauntlet_pulls
         (id,provider,provider_repository_id,pull_number,project_id,connection_id,task_id,title,html_url,pull_state,draft,
          head_sha,author_login,status,checks,requested_at,evaluated_at,evaluated_sha,publish_state,check_run_id,check_run_sha,
          published_at,created_at,updated_at)
       SELECT 'extra_'||i,'github','4242',i,$1,'conn_activity',
         CASE WHEN i=6 THEN $4::text WHEN i=7 THEN NULL WHEN i=2 THEN $2::text ELSE $3::text END,
         'Pull '||i,'https://github.com/octo/activity/pull/'||i,
         CASE i WHEN 2 THEN 'merged' WHEN 3 THEN 'closed' ELSE 'open' END,false,
         $5::text,CASE WHEN i=3 THEN NULL WHEN i=2 THEN 'ANNA' WHEN i>5 THEN 'Unpublished' ELSE 'ben' END,
         'PASSED','[{"key":"ci","status":"pass","summary":"CI passed.","details":[]}]'::jsonb,1,$6::bigint,
         CASE WHEN i=5 THEN repeat('b',40) ELSE $5::text END,
         -- GitHub confirmed each check run: an unconfirmed pass is never counted as reviewable.
         'PUBLISHED',i::text,$5::text,$6::bigint,1,1 FROM generate_series(2,7) AS i`,
      [projectId, first.id, second.id, hidden.id, head, START + HOUR],
    );
    const expected = {
      total: 5, open: 3, drafts: 1, merged: 1, closed: 1, authors: 2, unknownAuthors: 1,
      openPassed: 2, openBounced: 0, reviewable: 1, oldestPass: START + HOUR, ciPassed: 3, quests: 2,
    };
    const [card] = await app.listPublicProjectCards([projectId, projectId]);
    expect(card?.progress.linkedPulls).toEqual(expected);
    for (const reader of [null, 'usr_bob']) {
      expect((await app.getProjectProgress('neon-colony', reader)).linkedPulls).toEqual(expected);
    }
    const other = await app.createSeedProject('usr_bob', {
      name: 'Other', slug: 'other-activity', tagline: 'Tools', descriptionMarkdown: 'Fixture', visibility: 'PUBLIC', kind: 'OPEN_SOURCE',
    });
    const otherCard = (await app.listPublicProjectCards([other.id]))[0]!;
    expect(otherCard.progress.linkedPulls).toMatchObject({ total: 0, open: 0, authors: 0, quests: 0, oldestPass: null });
    await testQuery("UPDATE tasks SET status='CANCELLED' WHERE id=$1", [second.id]);
    expect((await app.getProjectProgress('neon-colony', null)).linkedPulls).toMatchObject({
      total: 2, drafts: 1, merged: 1, authors: 1, quests: 1, oldestPass: null,
    });
    await testQuery("UPDATE projects SET visibility='PRIVATE' WHERE id=$1", [projectId]);
    expect(await app.listPublicProjectCards([projectId])).toEqual([]);
    await expect(app.getProjectProgress('neon-colony', null)).rejects.toBeDefined();
  });

  it('says a quest is in review only once its pull request leaves draft', async () => {
    const task = await questWithPull('open', true);
    expect(await activity()).toMatchObject({ kind: 'added' });

    await testQuery("UPDATE gauntlet_pulls SET draft = false WHERE id = 'gpr_activity'");
    expect(await activity()).toEqual({ kind: 'review', taskId: task.id, questTitle: fields.title, at: START + HOUR });

    // Re-running the checks days later touches the row, but nothing new went to review.
    await testQuery("UPDATE gauntlet_pulls SET updated_at = $1 WHERE id = 'gpr_activity'", [START + 72 * HOUR]);
    expect(await activity()).toEqual({ kind: 'review', taskId: task.id, questTitle: fields.title, at: START + HOUR });
  });

  it('dates a pass from the current head, ignoring reruns, drafts and old verdicts', async () => {
    const task = await questWithPull('open', false);
    const markPassed = (hour: number) => testQuery(
      "UPDATE gauntlet_pulls SET status='PASSED', evaluated_sha=head_sha, evaluated_at=$1 WHERE id='gpr_activity'",
      [START + hour * HOUR],
    );
    await markPassed(2);
    const event = { kind: 'passed', taskId: task.id, questTitle: fields.title, at: START + 2 * HOUR };
    expect(await activity()).toEqual(event);
    await markPassed(4);
    expect(await activity()).toEqual(event);
    await testQuery("UPDATE gauntlet_pulls SET head_sha=$1 WHERE id='gpr_activity'", ['c'.repeat(40)]);
    expect(await activity()).toMatchObject({ kind: 'review', at: START + HOUR });
    await markPassed(6);
    expect(await activity()).toEqual({ ...event, at: START + 6 * HOUR });
    await testQuery("UPDATE gauntlet_pulls SET draft=true WHERE id='gpr_activity'");
    expect(await activity()).toMatchObject({ kind: 'added' });
    await testQuery("UPDATE gauntlet_pulls SET draft=false, status='BOUNCED' WHERE id='gpr_activity'");
    expect(await activity()).toMatchObject({ kind: 'review' });
  });

  it('dates a merge from the quest record, whatever touches the pull request later', async () => {
    const task = await questWithPull('merged', false);
    await testQuery(
      `INSERT INTO quest_records (id, user_id, project_id, task_id, provider, provider_repository_id, pull_number, html_url, merged_sha, merged_at, recorded_at)
       VALUES ('qr_activity', 'usr_alice', $1, $2, 'github', '4242', 1, 'https://github.com/octo/activity/pull/1', $3, $4, $4)`,
      [projectId, task.id, 'b'.repeat(40), START + 2 * HOUR],
    );
    // Editing a merged pull request days later touches its row.
    await testQuery("UPDATE gauntlet_pulls SET updated_at = $1 WHERE id = 'gpr_activity'", [START + 72 * HOUR]);
    expect(await activity()).toEqual({ kind: 'merged', taskId: task.id, questTitle: fields.title, at: START + 2 * HOUR });
  });
});
