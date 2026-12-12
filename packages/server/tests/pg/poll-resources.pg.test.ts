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
  const databaseName = `tanduna_poll_resources_upgrade_${process.pid}_${Date.now()}`;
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

describe.skipIf(!PG_ENABLED)('poll developer estimates pg', () => {
  let harness: HistoryHarness;

  beforeAll(async () => {
    harness = await openHistoryHarness();
  });

  beforeEach(async () => {
    await resetHarness(harness);
    await insertUser(harness.owner, {
      id: 'usr_resource_owner',
      email: 'resource-owner@local.test',
      username: 'resource-owner',
    });
  });

  afterAll(async () => {
    await harness?.close();
  });

  it('round-trips developer estimates and keeps unknown and zero distinct', async () => {
    const project = await harness.app.createSeedProject(
      'usr_resource_owner',
      projectInput('poll-resources'),
    );
    const proposal = await harness.app.createProposal(
      'usr_resource_owner',
      project.id,
      'Choose effort',
      'Compare person-minute effort.',
      {
        options: [
          {
            key: 'zero',
            label: 'Already complete',
            explanation: 'No remaining developer effort.',
            estimatedTokens: {
              min: 0,
              max: 10,
              basis: 'token sample',
              provenance: 'proposal author',
            },
            estimatedDeveloperMinutes: {
              min: 0,
              max: 0,
              basis: 'completed prerequisite',
              provenance: 'proposal author',
            },
            risks: [],
          },
          {
            key: 'range',
            label: 'Bounded range',
            explanation: 'A bounded implementation.',
            estimatedTokens: null,
            estimatedDeveloperMinutes: {
              min: 120,
              max: 240,
              basis: 'task breakdown',
              provenance: 'maintainer estimate',
            },
            risks: ['Integration may add effort'],
          },
          {
            key: 'unknown',
            label: 'Unknown effort',
            explanation: 'No estimate supplied.',
            estimatedTokens: null,
            risks: [],
          },
        ],
      },
    );

    const view = await harness.app.getScopedProposalView(
      project.slug,
      proposal.id,
      'usr_resource_owner',
    );
    expect(view.options.map((option) => option.estimatedDeveloperMinutes)).toEqual([
      {
        min: 0,
        max: 0,
        basis: 'completed prerequisite',
        provenance: 'proposal author',
      },
      {
        min: 120,
        max: 240,
        basis: 'task breakdown',
        provenance: 'maintainer estimate',
      },
      null,
    ]);
    expect(view.options[0]?.estimatedTokens).toEqual({
      min: 0,
      max: 10,
      basis: 'token sample',
      provenance: 'proposal author',
    });

    const rows = await harness.owner.query<{
      option_key: string;
      estimated_developer_minutes_min: string | null;
      estimated_developer_minutes_max: string | null;
      developer_estimate_basis: string | null;
      developer_estimate_provenance: string | null;
    }>(
      `SELECT option_key, estimated_developer_minutes_min, estimated_developer_minutes_max,
              developer_estimate_basis, developer_estimate_provenance
       FROM proposal_options
       WHERE proposal_id = $1
       ORDER BY sort_order`,
      [proposal.id],
    );
    expect(rows.rows).toEqual([
      {
        option_key: 'zero',
        estimated_developer_minutes_min: '0',
        estimated_developer_minutes_max: '0',
        developer_estimate_basis: 'completed prerequisite',
        developer_estimate_provenance: 'proposal author',
      },
      {
        option_key: 'range',
        estimated_developer_minutes_min: '120',
        estimated_developer_minutes_max: '240',
        developer_estimate_basis: 'task breakdown',
        developer_estimate_provenance: 'maintainer estimate',
      },
      {
        option_key: 'unknown',
        estimated_developer_minutes_min: null,
        estimated_developer_minutes_max: null,
        developer_estimate_basis: null,
        developer_estimate_provenance: null,
      },
    ]);

    await expect(
      harness.owner.query(
        `UPDATE proposal_options
         SET estimated_developer_minutes_min = 1,
             estimated_developer_minutes_max = 2
         WHERE proposal_id = $1 AND option_key = 'unknown'`,
        [proposal.id],
      ),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('upgrades 0029 data to 0030 without changing existing poll content', async () => {
    await withUpgradeDatabase(async (url, owner) => {
      await migrateThrough(owner, '0029_structured_polls.sql');
      await insertUser(owner, {
        id: 'usr_upgrade_resource',
        email: 'upgrade-resource@local.test',
        username: 'upgrade-resource',
      });
      const createdAt = Date.now();
      const policy = {
        baseWeight: 1,
        roleWeights: { OWNER: 2 },
        roleWeightCap: 2,
        tenureUnitDays: 1,
        tenureWeightPerUnit: 0,
        tenureWeightCap: 0,
        contributionWeightPerUnit: 0,
        contributionWeightCap: 0,
        totalWeightCap: 3,
      };
      const advisory = {
        recommendedOptionKey: 'kept',
        explanation: 'Keep the saved recommendation.',
        source: 'saved author input',
        model: 'unverified-model-label',
        provenance: 'pre-0030 fixture',
      };
      await owner.query(
        `INSERT INTO projects (
           id, organization_id, owner_user_id, slug, name, tagline, description_markdown,
           visibility, kind, status, license_spdx, cover_object_key, category, created_at, archived_at
         ) VALUES (
           'prj_resource_upgrade', NULL, 'usr_upgrade_resource', 'resource-upgrade',
           'Resource upgrade', 'Resource upgrade', 'Resource upgrade', 'PUBLIC', 'OPEN_SOURCE',
           'ACTIVE', 'MIT', NULL, 'tools', $1, NULL
         )`,
        [createdAt],
      );
      await owner.query(
        `INSERT INTO project_members (project_id, user_id, role, sponsored, created_at)
         VALUES ('prj_resource_upgrade', 'usr_upgrade_resource', 'OWNER', false, $1)`,
        [createdAt],
      );
      await owner.query(
        `INSERT INTO proposals (
           id, project_id, author_user_id, title, body, status, revision, poll_mode,
           poll_policy, advisory, vote_opened_at, vote_snapshot, created_at
         ) VALUES (
           'prp_resource_upgrade', 'prj_resource_upgrade', 'usr_upgrade_resource',
           'Preserved poll', 'Preserved body', 'VOTING', 1, 'LEGACY_EQUAL',
           $1::jsonb, $2::jsonb, NULL, '[]'::jsonb, $3
         )`,
        [JSON.stringify(policy), JSON.stringify(advisory), createdAt],
      );
      await owner.query(
        `INSERT INTO proposal_options (
           id, proposal_id, option_key, label, explanation, estimated_token_min,
           estimated_token_max, estimate_basis, estimate_provenance, risks, sort_order
         ) VALUES (
           'opt_resource_kept', 'prp_resource_upgrade', 'kept', 'Kept option',
           'Keep all existing metadata.', 400, 800, 'token sample', 'pre-0030 fixture',
           '["Existing risk"]'::jsonb, 0
         )`,
      );
      await owner.query(
        `INSERT INTO votes (proposal_id, user_id, option)
         VALUES ('prp_resource_upgrade', 'usr_upgrade_resource', 'kept')`,
      );

      await migrate(owner);

      const migrated = await owner.query<{
        option_key: string;
        estimated_token_min: string;
        estimated_token_max: string;
        estimate_basis: string;
        estimate_provenance: string;
        risks: unknown;
        estimated_developer_minutes_min: string | null;
        estimated_developer_minutes_max: string | null;
        developer_estimate_basis: string | null;
        developer_estimate_provenance: string | null;
      }>(
        `SELECT option_key, estimated_token_min, estimated_token_max, estimate_basis,
                estimate_provenance, risks, estimated_developer_minutes_min,
                estimated_developer_minutes_max, developer_estimate_basis,
                developer_estimate_provenance
         FROM proposal_options
         WHERE id = 'opt_resource_kept'`,
      );
      expect(migrated.rows).toEqual([
        {
          option_key: 'kept',
          estimated_token_min: '400',
          estimated_token_max: '800',
          estimate_basis: 'token sample',
          estimate_provenance: 'pre-0030 fixture',
          risks: ['Existing risk'],
          estimated_developer_minutes_min: null,
          estimated_developer_minutes_max: null,
          developer_estimate_basis: null,
          developer_estimate_provenance: null,
        },
      ]);
      const preservedProposal = await owner.query<{
        title: string;
        body: string;
        poll_policy: unknown;
        advisory: unknown;
      }>(
        `SELECT title, body, poll_policy, advisory FROM proposals
         WHERE id = 'prp_resource_upgrade'`,
      );
      expect(preservedProposal.rows).toEqual([
        {
          title: 'Preserved poll',
          body: 'Preserved body',
          poll_policy: policy,
          advisory,
        },
      ]);

      const appPool = createPool(appDatabaseUrl(url), { max: 2 });
      const servicePool = createServicePool(url, { max: 2 });
      const app = new PlanHistoryFixture({ pool: appPool, servicePool });
      try {
        const view = await app.getScopedProposalView(
          'resource-upgrade',
          'prp_resource_upgrade',
          'usr_upgrade_resource',
        );
        expect(view.proposal.pollPolicy).toEqual(policy);
        expect(view.proposal.advisory).toEqual(advisory);
        expect(view.options).toEqual([
          expect.objectContaining({
            key: 'kept',
            estimatedTokens: {
              min: 400,
              max: 800,
              basis: 'token sample',
              provenance: 'pre-0030 fixture',
            },
            estimatedDeveloperMinutes: null,
            risks: ['Existing risk'],
          }),
        ]);
        expect(view.votes).toEqual([
          { proposalId: 'prp_resource_upgrade', userId: 'usr_upgrade_resource', option: 'kept' },
        ]);
      } finally {
        await appPool.end();
        await servicePool.end();
      }
    });
  });
});
