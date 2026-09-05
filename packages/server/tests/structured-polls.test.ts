import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { ProposalPollInput } from '@multiplayer/domain';
import { describe, expect, it } from 'vitest';
import { MultiplayerApp } from '../src/app.js';
import { loadDatabase, persistDatabase } from '../src/persist.js';
import { seedApp } from '../src/seed.js';

const DAY_MS = 24 * 60 * 60 * 1000;

function structuredPoll(): ProposalPollInput {
  return {
    options: [
      {
        key: 'small',
        label: 'Small iteration',
        explanation: 'Ship the bounded change first.',
        estimatedTokens: {
          min: 12_000,
          max: 20_000,
          basis: 'repository-size estimate',
          provenance: 'proposal author input',
        },
        risks: ['May defer secondary workflows'],
      },
      {
        key: 'large',
        label: 'Large iteration',
        explanation: 'Ship the broader change together.',
        estimatedTokens: null,
        risks: ['Estimate is unavailable'],
      },
    ],
    advisory: {
      recommendedOptionKey: 'small',
      explanation: 'The smaller change has a narrower review surface.',
      source: 'saved author-supplied advisory',
      model: 'unverified-model-label',
      provenance: 'proposal form input; no live generation',
    },
    policy: {
      roleWeights: { MEMBER: 2 },
      roleWeightCap: 2,
      tenureUnitDays: 30,
      tenureWeightPerUnit: 2,
      tenureWeightCap: 4,
      totalWeightCap: 7,
    },
  };
}

describe('structured polls', () => {
  it('round-trips metadata, freezes weights, replaces ballots, and keeps advisory separate', async () => {
    const app = await seedApp();
    const project = await app.getPublicProject('neon-colony', 'usr_bob');
    await app.joinCommunity('usr_alice', project.id);
    const alice = app.db.projectMembers.find(
      (member) => member.projectId === project.id && member.userId === 'usr_alice',
    )!;
    alice.createdAt = Date.now() - 90 * DAY_MS;

    const proposal = await app.createProposal(
      'usr_alice',
      project.id,
      'Choose an iteration',
      'Compare two implementation sizes.',
      structuredPoll(),
    );
    expect(proposal.status).toBe('DISCUSSION');
    expect(app.db.proposalVotes).toHaveLength(0);

    const opened = await app.openVote('usr_bob', proposal.id);
    const frozen = structuredClone(opened.voteSnapshot);
    expect(frozen.find((snapshot) => snapshot.userId === 'usr_alice')).toMatchObject({
      role: 'MEMBER',
      roleWeight: 2,
      tenureWeight: 4,
      contributionWeight: 0,
      contributionStatus: 'UNAVAILABLE',
      totalWeight: 7,
    });

    alice.role = 'BUILDER';
    alice.createdAt = Date.now();
    await app.joinCommunity('usr_sponsor', project.id);
    expect((await app.openVote('usr_bob', proposal.id)).voteSnapshot).toEqual(frozen);

    await expect(app.vote('usr_alice', proposal.id, 'missing')).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    await expect(app.vote('usr_sponsor', proposal.id, 'small')).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await app.vote('usr_alice', proposal.id, 'small');
    await app.vote('usr_alice', proposal.id, 'large');

    const view = await app.getScopedProposalView(project.slug, proposal.id, 'usr_alice');
    expect(view.options).toEqual([
      expect.objectContaining({
        key: 'small',
        estimatedTokens: {
          min: 12_000,
          max: 20_000,
          basis: 'repository-size estimate',
          provenance: 'proposal author input',
        },
      }),
      expect.objectContaining({ key: 'large', estimatedTokens: null }),
    ]);
    expect(view.proposal.advisory).toEqual(structuredPoll().advisory);
    expect(view.totalVotes).toBe(1);
    expect(view.totalWeight).toBe(7);
    expect(view.currentViewerWeight).toBe(7);
    expect(view.weightedTallies).toEqual([
      { optionKey: 'small', ballots: 0, weight: 0 },
      { optionKey: 'large', ballots: 1, weight: 7 },
    ]);
    expect(view.weightedOutcome).toEqual({ kind: 'WINNER', optionKeys: ['large'], weight: 7 });
    expect(proposal.status).toBe('VOTING');
  });

  it('keeps new positional callers as snapshot-weighted yes/no polls', async () => {
    const app = await seedApp();
    const project = await app.getPublicProject('neon-colony', 'usr_bob');
    const proposal = await app.createProposal('usr_bob', project.id, 'Legacy', 'Old caller');
    await app.openVote('usr_bob', proposal.id);
    await app.vote('usr_bob', proposal.id, 'yes');
    const before = await app.getScopedProposalView(project.slug, proposal.id, 'usr_bob');
    expect(before.proposal.pollMode).toBe('SNAPSHOT_WEIGHTED');
    expect(before.options.map((option) => ({ key: option.key, estimate: option.estimatedTokens }))).toEqual([
      { key: 'yes', estimate: null },
      { key: 'no', estimate: null },
    ]);
    expect(before).toMatchObject({ yes: 1, no: 0, totalVotes: 1, totalWeight: 1 });

    const directory = await mkdtemp(path.join(tmpdir(), 'structured-polls-'));
    const file = path.join(directory, 'app.json');
    try {
      await persistDatabase(app.db, file);
      const reloaded = new MultiplayerApp(await loadDatabase(file), app.adapters);
      const after = await reloaded.getScopedProposalView(project.slug, proposal.id, 'usr_bob');
      expect(after).toEqual(before);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('hydrates old open and decided polls in truthful equality mode', async () => {
    const app = await seedApp();
    const project = await app.getPublicProject('neon-colony', 'usr_bob');
    await app.joinCommunity('usr_alice', project.id);
    const open = await app.createProposal('usr_bob', project.id, 'Old open', 'Old file shape');
    const decided = await app.createProposal(
      'usr_bob',
      project.id,
      'Old decided',
      'Old file shape',
    );
    const unopened = await app.createProposal(
      'usr_bob',
      project.id,
      'Old discussion',
      'Old file shape',
    );
    const oldFile = structuredClone(app.db) as unknown as {
      proposals: Array<Record<string, unknown>>;
      proposalOptions?: unknown;
      proposalVotes: Array<{ proposalId: string; userId: string; option: string }>;
      projectMembers: Array<{ projectId: string; userId: string }>;
    };
    delete oldFile.proposalOptions;
    for (const proposal of oldFile.proposals) {
      delete proposal.pollMode;
      delete proposal.pollPolicy;
      delete proposal.advisory;
      delete proposal.voteOpenedAt;
      delete proposal.voteSnapshot;
      if (proposal.id === open.id) proposal.status = 'VOTING';
      if (proposal.id === decided.id) proposal.status = 'DECIDED_APPROVED';
    }
    oldFile.proposalVotes = [
      { proposalId: open.id, userId: 'usr_alice', option: 'maybe' },
      { proposalId: decided.id, userId: 'usr_alice', option: 'later' },
    ];
    oldFile.projectMembers = oldFile.projectMembers.filter(
      (member) => member.projectId !== project.id || member.userId !== 'usr_alice',
    );

    const directory = await mkdtemp(path.join(tmpdir(), 'legacy-polls-'));
    const file = path.join(directory, 'app.json');
    try {
      await writeFile(file, JSON.stringify(oldFile));
      const reloaded = new MultiplayerApp(await loadDatabase(file), app.adapters);
      const openBefore = await reloaded.getScopedProposalView(
        project.slug,
        open.id,
        'usr_bob',
      );
      expect(openBefore.proposal).toMatchObject({
        status: 'VOTING',
        pollMode: 'LEGACY_EQUAL',
        voteOpenedAt: null,
        voteSnapshot: [],
      });
      expect(openBefore.options).toEqual([
        expect.objectContaining({ key: 'yes', estimatedTokens: null }),
        expect.objectContaining({ key: 'no', estimatedTokens: null }),
        expect.objectContaining({
          key: 'maybe',
          label: 'maybe',
          explanation: '',
          estimatedTokens: null,
          risks: [],
        }),
      ]);
      expect(openBefore).toMatchObject({
        totalVotes: 1,
        totalWeight: 1,
        currentViewerWeight: 1,
      });
      expect(openBefore.weightedTallies.find((item) => item.optionKey === 'maybe')).toEqual({
        optionKey: 'maybe',
        ballots: 1,
        weight: 1,
      });

      await reloaded.vote('usr_bob', open.id, 'yes');
      const openAfter = await reloaded.getScopedProposalView(project.slug, open.id, 'usr_bob');
      expect(openAfter).toMatchObject({ totalVotes: 2, totalWeight: 2 });

      const decidedView = await reloaded.getScopedProposalView(
        project.slug,
        decided.id,
        'usr_bob',
      );
      expect(decidedView.proposal).toMatchObject({
        status: 'DECIDED_APPROVED',
        pollMode: 'LEGACY_EQUAL',
      });
      expect(decidedView.weightedTallies.find((item) => item.optionKey === 'later')).toEqual({
        optionKey: 'later',
        ballots: 1,
        weight: 1,
      });
      expect(decidedView).toMatchObject({ totalVotes: 1, totalWeight: 1 });

      const firstOpen = await reloaded.openVote('usr_bob', unopened.id);
      expect(firstOpen).toMatchObject({
        status: 'VOTING',
        pollMode: 'SNAPSHOT_WEIGHTED',
      });
      expect(firstOpen.voteOpenedAt).not.toBeNull();
      expect(firstOpen.voteSnapshot.find((item) => item.userId === 'usr_bob')).toMatchObject({
        totalWeight: 1,
      });
      expect(firstOpen.voteSnapshot.some((item) => item.userId === 'usr_alice')).toBe(false);
      await reloaded.joinCommunity('usr_alice', project.id);
      await expect(reloaded.vote('usr_alice', unopened.id, 'yes')).rejects.toMatchObject({
        code: 'FORBIDDEN',
      });
      await reloaded.vote('usr_bob', unopened.id, 'yes');
      const firstOpenView = await reloaded.getScopedProposalView(
        project.slug,
        unopened.id,
        'usr_bob',
      );
      expect(firstOpenView).toMatchObject({ totalVotes: 1, totalWeight: 1 });

      await persistDatabase(reloaded.db, file);
      const roundTripped = new MultiplayerApp(await loadDatabase(file), app.adapters);
      expect(
        (await roundTripped.getScopedProposalView(project.slug, open.id, 'usr_bob')).options,
      ).toEqual(openAfter.options);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
