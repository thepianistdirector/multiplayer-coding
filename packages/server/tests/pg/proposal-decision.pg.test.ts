import { openHistoryHarness, type HistoryHarness, PlanHistoryFixture } from '../helpers/history/app.js';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { appDatabaseUrl, createPool, createServicePool, migrate, migrationsDir } from '@multiplayer/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { comparison } from '../helpers/proposal-decision-fixture.js';
import { requiredDatabaseUrl } from '../helpers/test-app.js';
import { insertUser, PG_ENABLED, projectInput, resetHarness } from './harness.js';

describe.skipIf(!PG_ENABLED)('ordinary recorded poll decision pg', () => {
  let harness: HistoryHarness;
  beforeAll(async () => { harness = await openHistoryHarness(); });
  beforeEach(async () => {
    await resetHarness(harness);
    await insertUser(harness.owner, { id: 'owner', email: 'owner@local.test', username: 'owner' });
  });
  afterAll(async () => { await harness?.close(); });

  it('round trips explicit choice while preserving options, frozen voters and contrary ballot/advice', async () => {
    const project = await harness.app.createSeedProject('owner', projectInput('decision'));
    const proposal = await harness.app.createProposal('owner', project.id, 'Choose plan', 'Context', comparison);
    await harness.app.openVote('owner', proposal.id);
    await harness.app.vote('owner', proposal.id, 'small');
    const before = await harness.app.getScopedProposalView(project.slug, proposal.id, null);
    await expect(harness.app.decideProposal('owner', proposal.id, true)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(harness.app.decideProposal('owner', proposal.id, true, 'missing')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect((await harness.app.getScopedProposal(project.slug, proposal.id, null)).proposal.status).toBe('VOTING');
    expect((await harness.app.decideProposal('owner', proposal.id, true, 'large')).approvedOptionKey).toBe('large');
    const read = await harness.app.getScopedProposalView(project.slug, proposal.id, null);
    expect(read.proposal.approvedOptionKey).toBe('large');
    expect(read.proposal.advisory?.recommendedOptionKey).toBe('small');
    expect(read.votes[0]?.option).toBe('small');
    expect(read.options).toEqual(before.options);
    expect(read.proposal.voteSnapshot).toEqual(before.proposal.voteSnapshot);
    await expect(harness.app.decideProposal('owner', proposal.id, true, 'small')).rejects.toMatchObject({ code: 'INVALID_STATE' });
    expect((await harness.owner.query('SELECT approved_option_key FROM proposals WHERE id = $1', [proposal.id])).rows[0]?.approved_option_key).toBe('large');
  });

  it('retains compatible unknown binary approvals and null rejection choices', async () => {
    const project = await harness.app.createSeedProject('owner', projectInput('binary'));
    const binary = await harness.app.createProposal('owner', project.id, 'Binary', 'Context');
    await harness.app.openVote('owner', binary.id);
    expect((await harness.app.decideProposal('owner', binary.id, true)).approvedOptionKey).toBeNull();
    const rejected = await harness.app.createProposal('owner', project.id, 'Reject', 'Context', comparison);
    await harness.app.openVote('owner', rejected.id);
    expect((await harness.app.decideProposal('owner', rejected.id, false)).approvedOptionKey).toBeNull();
  });

  it('upgrades populated 0036 decisions without guessing an alternative or changing prior content', async () => {
    const url = new URL(requiredDatabaseUrl());
    const name = `tanduna_qa09_upgrade_${process.pid}_${Date.now()}`;
    url.pathname = '/postgres';
    const admin = createPool(url.toString());
    await admin.query(`CREATE DATABASE "${name}"`);
    url.pathname = `/${name}`;
    const owner = createPool(url.toString());
    const pool = createPool(appDatabaseUrl(url.toString()));
    const servicePool = createServicePool(url.toString());
    try {
      await owner.query('CREATE TABLE _migrations (id text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
      for (const file of (await readdir(migrationsDir())).filter((file) => file.endsWith('.sql') && file < '0037').sort()) {
        await owner.query(await readFile(path.join(migrationsDir(), file), 'utf8'));
        await owner.query('INSERT INTO _migrations(id) VALUES ($1)', [file]);
      }
      await insertUser(owner, { id: 'owner', email: 'owner@local.test', username: 'owner' });
      const oldApp = new PlanHistoryFixture({ pool, servicePool });
      const project = await oldApp.createSeedProject('owner', projectInput('old-decisions'));
      const proposal = await oldApp.createProposal('owner', project.id, 'Old comparison', 'Preserved', comparison);
      await oldApp.openVote('owner', proposal.id);
      await oldApp.vote('owner', proposal.id, 'small');
      await owner.query("UPDATE proposals SET status = 'DECIDED_APPROVED' WHERE id = $1", [proposal.id]);
      const before = (await owner.query('SELECT * FROM proposals')).rows;
      const options = (await owner.query('SELECT * FROM proposal_options ORDER BY id')).rows;
      await migrate(owner);
      await migrate(owner);
      const after = (await owner.query('SELECT * FROM proposals')).rows;
      expect(after.map(({ approved_option_key: selected, ...row }) => { expect(selected).toBeNull(); return row; })).toEqual(before);
      expect((await owner.query('SELECT * FROM proposal_options ORDER BY id')).rows).toEqual(options);
      expect((await oldApp.getScopedProposalView(project.slug, proposal.id, null)).proposal.approvedOptionKey).toBeNull();
    } finally {
      try {
        await pool.end(); await servicePool.end(); await owner.end();
        await admin.query(`DROP DATABASE "${name}"`);
      } finally {
        await admin.end();
      }
    }
  });
});
