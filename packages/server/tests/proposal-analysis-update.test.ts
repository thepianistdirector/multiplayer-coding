import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { ProposalAnalysisUpdateInput, ProposalPollInput } from '@multiplayer/domain';
import { describe, expect, it } from 'vitest';
import { MultiplayerApp } from '../src/app.js';
import { loadDatabase, persistDatabase } from '../src/persist.js';
import { seedApp } from '../src/seed.js';

function poll(): ProposalPollInput {
  return {
    options: [
      {
        key: 'focused',
        label: 'Focused delivery',
        explanation: 'Ship the bounded change.',
        estimatedTokens: null,
        estimatedDeveloperMinutes: null,
        risks: ['A follow-up may remain'],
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
      roleWeights: { MEMBER: 2 },
      roleWeightCap: 2,
      tenureUnitDays: 30,
      tenureWeightPerUnit: 1,
      tenureWeightCap: 2,
      totalWeightCap: 5,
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
          min: 8_000,
          max: 13_000,
          basis: 'repository inspection',
          provenance: 'saved author estimate',
        },
        estimatedDeveloperMinutes: {
          min: 90,
          max: 150,
          basis: 'implementation task breakdown',
          provenance: 'saved author estimate',
        },
        risks: ['A follow-up may remain', 'Dependent copy may change'],
      },
      {
        key: 'broad',
        estimatedTokens: {
          min: 21_000,
          max: 34_000,
          basis: 'repository inspection',
          provenance: 'saved author estimate',
        },
        estimatedDeveloperMinutes: {
          min: 240,
          max: 390,
          basis: 'implementation task breakdown',
          provenance: 'saved author estimate',
        },
        risks: ['The review surface is larger'],
      },
    ],
    advisory: {
      recommendedOptionKey: recommendation,
      explanation: `${recommendation} is the current recommendation.`,
      source: 'saved proposal analysis',
      model: 'author assessment',
      provenance: 'ordinary proposal edit',
    },
  };
}

async function setup() {
  const app = await seedApp();
  const project = await app.getPublicProject('neon-colony', 'usr_bob');
  await app.joinCommunity('usr_alice', project.id);
  await app.joinCommunity('usr_sponsor', project.id);
  const maintainer = app.db.projectMembers.find(
    (member) => member.projectId === project.id && member.userId === 'usr_sponsor',
  );
  if (!maintainer) throw new Error('missing maintainer fixture');
  maintainer.role = 'MAINTAINER';
  const proposal = await app.createProposal(
    'usr_alice',
    project.id,
    'Choose delivery scope',
    'Compare the same two delivery options.',
    poll(),
  );
  return { app, project, proposal };
}

describe('proposal analysis updates', () => {
  it('lets the author and a project maintainer update analysis without changing poll semantics', async () => {
    const { app, project, proposal } = await setup();
    const original = await app.getScopedProposalView(project.slug, proposal.id, 'usr_alice');

    const authored = await app.updateProposalAnalysis('usr_alice', proposal.id, analysis(1));
    expect(authored.revision).toBe(2);

    await expect(
      app.updateProposalAnalysis('usr_sponsor', proposal.id, analysis(1, 'broad')),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { expectedRevision: 1, currentRevision: 2 },
    });

    const maintained = await app.updateProposalAnalysis(
      'usr_sponsor',
      proposal.id,
      analysis(2, 'broad'),
    );
    expect(maintained.revision).toBe(3);
    const updated = await app.getScopedProposalView(project.slug, proposal.id, 'usr_alice');

    expect(updated.proposal).toMatchObject({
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
      updated.options.map(({ id, key, label, explanation, sortOrder }) => ({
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
    expect(updated.options[0]).toMatchObject({
      estimatedTokens: { min: 8_000, max: 13_000 },
      estimatedDeveloperMinutes: { min: 90, max: 150 },
      risks: ['A follow-up may remain', 'Dependent copy may change'],
    });
  });

  it('rejects invalid analysis atomically and preserves the saved file round-trip', async () => {
    const { app, project, proposal } = await setup();
    const before = await app.getScopedProposalView(project.slug, proposal.id, 'usr_alice');
    const invalid = analysis(1);
    invalid.options[0]!.estimatedTokens = {
      min: 20,
      max: 10,
      basis: 'invalid range',
      provenance: 'test input',
    };

    await expect(app.updateProposalAnalysis('usr_alice', proposal.id, invalid)).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    expect(await app.getScopedProposalView(project.slug, proposal.id, 'usr_alice')).toEqual(before);

    await app.updateProposalAnalysis('usr_alice', proposal.id, analysis(1));
    const saved = await app.getScopedProposalView(project.slug, proposal.id, 'usr_alice');
    const directory = await mkdtemp(path.join(tmpdir(), 'proposal-analysis-'));
    const file = path.join(directory, 'app.json');
    try {
      await persistDatabase(app.db, file);
      const reloaded = new MultiplayerApp(await loadDatabase(file), app.adapters);
      expect(await reloaded.getScopedProposalView(project.slug, proposal.id, 'usr_alice')).toEqual(
        saved,
      );
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('freezes updated analysis and its voting snapshot when voting opens', async () => {
    const { app, project, proposal } = await setup();
    const updated = await app.updateProposalAnalysis('usr_alice', proposal.id, analysis(1));
    const opened = await app.openVote('usr_bob', proposal.id);
    const snapshot = structuredClone(opened.voteSnapshot);
    const beforeRejectedEdit = await app.getScopedProposalView(project.slug, proposal.id, 'usr_alice');

    await expect(
      app.updateProposalAnalysis('usr_alice', proposal.id, analysis(updated.revision, 'broad')),
    ).rejects.toMatchObject({
      code: 'INVALID_STATE',
      message: 'Proposal analysis is frozen after voting opens',
    });

    const afterRejectedEdit = await app.getScopedProposalView(project.slug, proposal.id, 'usr_alice');
    expect(afterRejectedEdit).toEqual(beforeRejectedEdit);
    expect((await app.openVote('usr_bob', proposal.id)).voteSnapshot).toEqual(snapshot);
  });
});
