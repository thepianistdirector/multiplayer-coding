import { openHistoryHarness, type HistoryHarness } from '../helpers/history/app.js';
import type { ProposalAnalysisUpdateInput, ProposalPollInput } from '@multiplayer/domain';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { insertUser, PG_ENABLED, projectInput, resetHarness } from './harness.js';

function poll(): ProposalPollInput {
  return {
    options: [
      {
        key: 'focused',
        label: 'Focused delivery',
        explanation: 'Ship the bounded change.',
        estimatedTokens: null,
        estimatedDeveloperMinutes: null,
        risks: [],
      },
      {
        key: 'broad',
        label: 'Broad delivery',
        explanation: 'Ship the full related surface.',
        estimatedTokens: null,
        estimatedDeveloperMinutes: null,
        risks: ['The review surface is larger'],
      },
    ],
    policy: {
      roleWeights: { MEMBER: 1 },
      roleWeightCap: 1,
      tenureUnitDays: 30,
      tenureWeightPerUnit: 1,
      tenureWeightCap: 1,
      totalWeightCap: 3,
    },
  };
}

function analysis(expectedRevision: number, recommendation = 'focused'): ProposalAnalysisUpdateInput {
  return {
    expectedRevision,
    options: [
      {
        key: 'focused',
        estimatedTokens: {
          min: 5_000,
          max: 8_000,
          basis: 'repository inspection',
          provenance: 'saved proposal analysis',
        },
        estimatedDeveloperMinutes: {
          min: 60,
          max: 100,
          basis: 'task breakdown',
          provenance: 'saved proposal analysis',
        },
        risks: ['A follow-up may remain'],
      },
      {
        key: 'broad',
        estimatedTokens: {
          min: 13_000,
          max: 21_000,
          basis: 'repository inspection',
          provenance: 'saved proposal analysis',
        },
        estimatedDeveloperMinutes: {
          min: 180,
          max: 300,
          basis: 'task breakdown',
          provenance: 'saved proposal analysis',
        },
        risks: ['The review surface is larger'],
      },
    ],
    advisory: {
      recommendedOptionKey: recommendation,
      explanation: `${recommendation} is the current recommendation.`,
      source: 'saved proposal analysis',
      model: 'maintainer assessment',
      provenance: 'ordinary proposal edit',
    },
  };
}

describe.skipIf(!PG_ENABLED)('proposal analysis updates pg', () => {
  let harness: HistoryHarness;

  beforeAll(async () => {
    harness = await openHistoryHarness();
  });

  beforeEach(async () => {
    await resetHarness(harness);
    await insertUser(harness.owner, {
      id: 'usr_owner',
      email: 'owner@local.test',
      username: 'owner',
    });
    await insertUser(harness.owner, {
      id: 'usr_author',
      email: 'author@local.test',
      username: 'author',
    });
    await insertUser(harness.owner, {
      id: 'usr_maintainer',
      email: 'maintainer@local.test',
      username: 'maintainer',
    });
  });

  afterAll(async () => {
    await harness?.close();
  });

  it('round-trips author and maintainer edits, conflicts atomically, and freezes on open', async () => {
    const project = await harness.app.createSeedProject('usr_owner', projectInput('analysis-update'));
    await harness.app.joinCommunity('usr_author', project.id);
    await harness.app.joinCommunity('usr_maintainer', project.id);
    await harness.owner.query(
      `UPDATE project_members SET role = 'MAINTAINER'
       WHERE project_id = $1 AND user_id = $2`,
      [project.id, 'usr_maintainer'],
    );
    const proposal = await harness.app.createProposal(
      'usr_author',
      project.id,
      'Choose delivery scope',
      'Compare the same two delivery options.',
      poll(),
    );
    const original = await harness.app.getScopedProposalView(
      project.slug,
      proposal.id,
      'usr_author',
    );

    expect((await harness.app.updateProposalAnalysis('usr_author', proposal.id, analysis(1))).revision)
      .toBe(2);
    expect(
      (
        await harness.app.updateProposalAnalysis(
          'usr_maintainer',
          proposal.id,
          analysis(2, 'broad'),
        )
      ).revision,
    ).toBe(3);

    const saved = await harness.app.getScopedProposalView(project.slug, proposal.id, 'usr_author');
    expect(saved.proposal).toMatchObject({
      id: original.proposal.id,
      authorUserId: proposal.authorUserId,
      title: original.proposal.title,
      body: original.proposal.body,
      status: 'DISCUSSION',
      revision: 3,
      pollMode: original.proposal.pollMode,
      pollPolicy: original.proposal.pollPolicy,
      voteOpenedAt: null,
      voteSnapshot: [],
      advisory: expect.objectContaining({ recommendedOptionKey: 'broad' }),
    });
    expect(
      saved.options.map(({ id, key, label, explanation, sortOrder }) => ({
        id,
        key,
        label,
        explanation,
        sortOrder,
      })),
    ).toEqual(
      original.options.map(({ id, key, label, explanation, sortOrder }) => ({
        id,
        key,
        label,
        explanation,
        sortOrder,
      })),
    );
    expect(saved.options[0]).toMatchObject({
      estimatedTokens: { min: 5_000, max: 8_000 },
      estimatedDeveloperMinutes: { min: 60, max: 100 },
      risks: ['A follow-up may remain'],
    });

    await expect(
      harness.app.updateProposalAnalysis('usr_author', proposal.id, analysis(2)),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { expectedRevision: 2, currentRevision: 3 },
    });

    const invalid = analysis(3);
    invalid.options[1]!.estimatedDeveloperMinutes = {
      min: 300,
      max: 180,
      basis: 'invalid range',
      provenance: 'test input',
    };
    await expect(
      harness.app.updateProposalAnalysis('usr_maintainer', proposal.id, invalid),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(await harness.app.getScopedProposalView(project.slug, proposal.id, 'usr_author')).toEqual(
      saved,
    );

    const opened = await harness.app.openVote('usr_owner', proposal.id);
    const snapshot = structuredClone(opened.voteSnapshot);
    await expect(
      harness.app.updateProposalAnalysis('usr_author', proposal.id, analysis(3)),
    ).rejects.toMatchObject({
      code: 'INVALID_STATE',
      message: 'Proposal analysis is frozen after voting opens',
    });
    const frozen = await harness.app.getScopedProposalView(project.slug, proposal.id, 'usr_author');
    expect(frozen.proposal.revision).toBe(3);
    expect(frozen.proposal.voteSnapshot).toEqual(snapshot);
    expect(frozen.options).toEqual(saved.options);
    expect((await harness.app.openVote('usr_owner', proposal.id)).voteSnapshot).toEqual(snapshot);

    const rows = await harness.owner.query<{
      revision: number;
      title: string;
      body: string;
      option_key: string;
      label: string;
      explanation: string;
      sort_order: number;
      estimated_developer_minutes_min: string;
    }>(
      `SELECT p.revision, p.title, p.body, o.option_key, o.label, o.explanation,
              o.sort_order, o.estimated_developer_minutes_min
       FROM proposals p
       JOIN proposal_options o ON o.proposal_id = p.id
       WHERE p.id = $1
       ORDER BY o.sort_order, o.id`,
      [proposal.id],
    );
    expect(rows.rows).toEqual([
      {
        revision: 3,
        title: 'Choose delivery scope',
        body: 'Compare the same two delivery options.',
        option_key: 'focused',
        label: 'Focused delivery',
        explanation: 'Ship the bounded change.',
        sort_order: 0,
        estimated_developer_minutes_min: '60',
      },
      {
        revision: 3,
        title: 'Choose delivery scope',
        body: 'Compare the same two delivery options.',
        option_key: 'broad',
        label: 'Broad delivery',
        explanation: 'Ship the full related surface.',
        sort_order: 1,
        estimated_developer_minutes_min: '180',
      },
    ]);
  });
});
