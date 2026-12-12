import { openHistoryHarness, type HistoryHarness, PlanHistoryFixture } from '../helpers/history/app.js';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  appDatabaseUrl,
  createPool,
  createServicePool,
  migrate,
  migrationsDir,
} from '@multiplayer/db';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { requiredDatabaseUrl } from '../helpers/test-app.js';
import { insertUser, PG_ENABLED, projectInput, resetHarness } from './harness.js';

async function migrateThrough(pool: Pool, lastFile: string): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  const files = (await readdir(migrationsDir()))
    .filter((name) => name.endsWith('.sql') && name.localeCompare(lastFile) <= 0)
    .sort((left, right) => left.localeCompare(right));
  for (const file of files) {
    const sql = await readFile(path.join(migrationsDir(), file), 'utf8');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO _migrations (id) VALUES ($1)', [file]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}

async function withUpgradeDatabase(run: (url: string, owner: Pool) => Promise<void>): Promise<void> {
  const source = new URL(requiredDatabaseUrl());
  const databaseName = `tanduna_poll_upgrade_${process.pid}_${Date.now()}`;
  const adminUrl = new URL(source);
  adminUrl.pathname = '/postgres';
  const databaseUrl = new URL(source);
  databaseUrl.pathname = `/${databaseName}`;
  const admin = createPool(adminUrl.toString(), { max: 1 });
  let owner: Pool | null = null;
  try {
    await admin.query(`CREATE DATABASE "${databaseName}"`);
    owner = createPool(databaseUrl.toString(), { max: 2 });
    await run(databaseUrl.toString(), owner);
  } finally {
    try {
      await owner?.end();
      // Pool shutdown can resolve before PostgreSQL finishes closing the socket.
      // A normal drop preserves connection-leak failures without terminating it mid-close.
      await admin.query(`DROP DATABASE IF EXISTS "${databaseName}"`);
    } finally {
      await admin.end();
    }
  }
}

describe.skipIf(!PG_ENABLED)('structured polls pg', () => {
  let harness: HistoryHarness;

  beforeAll(async () => {
    harness = await openHistoryHarness();
  });

  beforeEach(async () => {
    await resetHarness(harness);
    await insertUser(harness.owner, { id: 'usr_owner', email: 'owner@local.test', username: 'owner' });
    await insertUser(harness.owner, { id: 'usr_member', email: 'member@local.test', username: 'member' });
    await insertUser(harness.owner, { id: 'usr_late', email: 'late@local.test', username: 'late' });
  });

  afterAll(async () => {
    await harness?.close();
  });

  it('persists structured metadata and uses one immutable weighted snapshot', async () => {
    const project = await harness.app.createSeedProject('usr_owner', projectInput('weighted-poll'));
    await harness.app.joinCommunity('usr_member', project.id);
    await harness.owner.query(
      'UPDATE project_members SET created_at = $1 WHERE project_id = $2 AND user_id = $3',
      [Date.now() - 100 * 24 * 60 * 60 * 1000, project.id, 'usr_member'],
    );
    const proposal = await harness.app.createProposal(
      'usr_member',
      project.id,
      'Choose scope',
      'A weighted comparison.',
      {
        options: [
          {
            key: 'focused',
            label: 'Focused',
            explanation: 'Deliver the smallest coherent slice.',
            estimatedTokens: {
              min: 8_000,
              max: 13_000,
              basis: 'file-count estimate',
              provenance: 'saved proposal input',
            },
            risks: ['Some follow-up remains'],
          },
          {
            key: 'broad',
            label: 'Broad',
            explanation: 'Deliver all related work.',
            estimatedTokens: null,
            risks: ['Estimate unavailable'],
          },
        ],
        advisory: {
          recommendedOptionKey: 'focused',
          explanation: 'The focused option is easier to review.',
          source: 'saved author-supplied advisory',
          model: 'unverified-model-label',
          provenance: 'proposal input; no live generation',
        },
        policy: {
          roleWeights: { MEMBER: 3 },
          roleWeightCap: 2,
          tenureUnitDays: 30,
          tenureWeightPerUnit: 2,
          tenureWeightCap: 3,
          totalWeightCap: 6,
        },
      },
    );

    const opened = await harness.app.openVote('usr_owner', proposal.id);
    const originalSnapshot = structuredClone(opened.voteSnapshot);
    expect(originalSnapshot.find((item) => item.userId === 'usr_member')).toMatchObject({
      roleWeight: 2,
      tenureWeight: 3,
      contributionWeight: 0,
      totalWeight: 6,
    });

    await harness.owner.query(
      "UPDATE project_members SET role = 'BUILDER', created_at = $1 WHERE project_id = $2 AND user_id = $3",
      [Date.now(), project.id, 'usr_member'],
    );
    await harness.app.joinCommunity('usr_late', project.id);
    expect((await harness.app.openVote('usr_owner', proposal.id)).voteSnapshot).toEqual(originalSnapshot);

    await expect(harness.app.vote('usr_member', proposal.id, 'unknown')).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    await expect(harness.app.vote('usr_late', proposal.id, 'focused')).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await harness.app.vote('usr_member', proposal.id, 'focused');
    await harness.app.vote('usr_member', proposal.id, 'broad');

    const view = await harness.app.getScopedProposalView(project.slug, proposal.id, 'usr_member');
    expect(view.options).toEqual([
      expect.objectContaining({ key: 'focused', estimatedTokens: expect.objectContaining({ min: 8_000, max: 13_000 }) }),
      expect.objectContaining({ key: 'broad', estimatedTokens: null }),
    ]);
    expect(view.proposal.advisory?.recommendedOptionKey).toBe('focused');
    expect(view.weightedTallies).toEqual([
      { optionKey: 'focused', ballots: 0, weight: 0 },
      { optionKey: 'broad', ballots: 1, weight: 6 },
    ]);
    expect(view).toMatchObject({ totalVotes: 1, totalWeight: 6, currentViewerWeight: 6 });
    expect(view.weightedOutcome).toEqual({ kind: 'WINNER', optionKeys: ['broad'], weight: 6 });
  });

  it('keeps positional callers as equal-weight yes/no polls', async () => {
    const project = await harness.app.createSeedProject('usr_owner', projectInput('legacy-poll'));
    const proposal = await harness.app.createProposal('usr_owner', project.id, 'Legacy', 'Body');
    await harness.app.openVote('usr_owner', proposal.id);
    await harness.app.vote('usr_owner', proposal.id, 'yes');
    const view = await harness.app.getScopedProposalView(project.slug, proposal.id, 'usr_owner');
    expect(view.options.map((option) => ({ key: option.key, estimate: option.estimatedTokens }))).toEqual([
      { key: 'yes', estimate: null },
      { key: 'no', estimate: null },
    ]);
    expect(view).toMatchObject({ yes: 1, no: 0, totalVotes: 1, totalWeight: 1 });
  });

  it('upgrades 0028 arbitrary ballots and preserves legacy open and decided equality', async () => {
    await withUpgradeDatabase(async (url, owner) => {
      await migrateThrough(owner, '0028_wave2_recoverable_oauth_completion.sql');
      await insertUser(owner, {
        id: 'usr_upgrade_owner',
        email: 'upgrade-owner@local.test',
        username: 'upgrade-owner',
      });
      await insertUser(owner, {
        id: 'usr_departed',
        email: 'departed@local.test',
        username: 'departed',
      });
      const createdAt = Date.now();
      await owner.query(
        `INSERT INTO projects (
           id, organization_id, owner_user_id, slug, name, tagline, description_markdown,
           visibility, kind, status, license_spdx, cover_object_key, category, created_at, archived_at
         ) VALUES (
           'prj_upgrade', NULL, 'usr_upgrade_owner', 'legacy-upgrade', 'Legacy upgrade',
           'Legacy upgrade', 'Legacy upgrade', 'PUBLIC', 'OPEN_SOURCE', 'ACTIVE', 'MIT', NULL,
           'tools', $1, NULL
         )`,
        [createdAt],
      );
      await owner.query(
        `INSERT INTO project_members (project_id, user_id, role, sponsored, created_at)
         VALUES ('prj_upgrade', 'usr_upgrade_owner', 'OWNER', false, $1)`,
        [createdAt],
      );
      await owner.query(
        `INSERT INTO proposals (
           id, project_id, author_user_id, title, body, status, revision, created_at
         ) VALUES
           ('prp_upgrade_open', 'prj_upgrade', 'usr_upgrade_owner', 'Open', 'Open', 'VOTING', 1, $1),
           ('prp_upgrade_decided', 'prj_upgrade', 'usr_upgrade_owner', 'Decided', 'Decided', 'DECIDED_APPROVED', 1, $1),
           ('prp_upgrade_discussion', 'prj_upgrade', 'usr_upgrade_owner', 'Discussion', 'Discussion', 'DISCUSSION', 1, $1)`,
        [createdAt],
      );
      await owner.query(
        `INSERT INTO votes (proposal_id, user_id, option) VALUES
           ('prp_upgrade_open', 'usr_departed', 'maybe'),
           ('prp_upgrade_decided', 'usr_departed', 'later')`,
      );

      await migrate(owner);
      const migrated = await owner.query<{
        proposal_id: string;
        option_key: string;
        label: string;
        explanation: string;
        estimated_token_min: string | null;
        risks: unknown;
      }>(
        `SELECT proposal_id, option_key, label, explanation, estimated_token_min, risks
         FROM proposal_options
         WHERE option_key IN ('maybe', 'later')
         ORDER BY proposal_id`,
      );
      expect(migrated.rows).toEqual([
        {
          proposal_id: 'prp_upgrade_decided',
          option_key: 'later',
          label: 'later',
          explanation: '',
          estimated_token_min: null,
          risks: [],
        },
        {
          proposal_id: 'prp_upgrade_open',
          option_key: 'maybe',
          label: 'maybe',
          explanation: '',
          estimated_token_min: null,
          risks: [],
        },
      ]);

      const appPool = createPool(appDatabaseUrl(url), { max: 2 });
      const servicePool = createServicePool(url, { max: 2 });
      const app = new PlanHistoryFixture({ pool: appPool, servicePool });
      try {
        const openBefore = await app.getScopedProposalView(
          'legacy-upgrade',
          'prp_upgrade_open',
          'usr_upgrade_owner',
        );
        expect(openBefore.proposal).toMatchObject({
          status: 'VOTING',
          pollMode: 'LEGACY_EQUAL',
          voteOpenedAt: null,
          voteSnapshot: [],
        });
        expect(openBefore.weightedTallies.find((item) => item.optionKey === 'maybe')).toEqual({
          optionKey: 'maybe',
          ballots: 1,
          weight: 1,
        });
        expect(openBefore).toMatchObject({ totalVotes: 1, totalWeight: 1, currentViewerWeight: 1 });

        await app.vote('usr_upgrade_owner', 'prp_upgrade_open', 'yes');
        const openAfter = await app.getScopedProposalView(
          'legacy-upgrade',
          'prp_upgrade_open',
          'usr_upgrade_owner',
        );
        expect(openAfter).toMatchObject({ totalVotes: 2, totalWeight: 2 });

        const decided = await app.getScopedProposalView(
          'legacy-upgrade',
          'prp_upgrade_decided',
          'usr_upgrade_owner',
        );
        expect(decided.proposal).toMatchObject({
          status: 'DECIDED_APPROVED',
          pollMode: 'LEGACY_EQUAL',
        });
        expect(decided.weightedTallies.find((item) => item.optionKey === 'later')).toEqual({
          optionKey: 'later',
          ballots: 1,
          weight: 1,
        });
        expect(decided).toMatchObject({ totalVotes: 1, totalWeight: 1 });

        const firstOpen = await app.openVote('usr_upgrade_owner', 'prp_upgrade_discussion');
        expect(firstOpen).toMatchObject({
          status: 'VOTING',
          pollMode: 'SNAPSHOT_WEIGHTED',
        });
        expect(firstOpen.voteOpenedAt).not.toBeNull();
        expect(
          firstOpen.voteSnapshot.find((item) => item.userId === 'usr_upgrade_owner'),
        ).toMatchObject({ totalWeight: 1 });
        expect(firstOpen.voteSnapshot.some((item) => item.userId === 'usr_departed')).toBe(false);
        await app.joinCommunity('usr_departed', 'prj_upgrade');
        await expect(
          app.vote('usr_departed', 'prp_upgrade_discussion', 'yes'),
        ).rejects.toMatchObject({ code: 'FORBIDDEN' });
        await app.vote('usr_upgrade_owner', 'prp_upgrade_discussion', 'yes');
        const firstOpenView = await app.getScopedProposalView(
          'legacy-upgrade',
          'prp_upgrade_discussion',
          'usr_upgrade_owner',
        );
        expect(firstOpenView).toMatchObject({ totalVotes: 1, totalWeight: 1 });
      } finally {
        await appPool.end();
        await servicePool.end();
      }
    });
  });
});
