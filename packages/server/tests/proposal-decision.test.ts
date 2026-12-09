import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MultiplayerApp } from '../src/app.js';
import { hydrateDatabase, type Proposal } from '../src/models.js';
import { loadDatabase, persistDatabase } from '../src/persist.js';

import { comparison } from './helpers/proposal-decision-fixture.js';

async function fixture() {
  const app = new MultiplayerApp();
  await app.createSeedUser({ id: 'owner', email: 'owner@local.test', username: 'owner', displayName: 'Owner', password: 'password123' });
  const project = await app.createSeedProject('owner', { name: 'Decision fixture', slug: 'decision-fixture', tagline: 'Fixture', descriptionMarkdown: 'Fixture', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' });
  return { app, project };
}

describe('ordinary recorded poll decision', () => {
  it('persists an explicit choice independently of tallies and advice and freezes it after reload', async () => {
    const { app, project } = await fixture();
    const proposal = await app.createProposal('owner', project.id, 'Choose plan', 'Saved context', comparison);
    await app.openVote('owner', proposal.id);
    await app.vote('owner', proposal.id, 'small');
    const options = structuredClone(app.db.proposalOptions);
    const snapshot = structuredClone(proposal.voteSnapshot);
    await expect(app.decideProposal('owner', proposal.id, true)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(app.decideProposal('owner', proposal.id, true, 'missing')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(proposal.status).toBe('VOTING');
    expect((await app.decideProposal('owner', proposal.id, true, 'large')).approvedOptionKey).toBe('large');
    const directory = await mkdtemp(path.join(tmpdir(), 'decision-file-'));
    try {
      const file = path.join(directory, 'app.json');
      await persistDatabase(app.db, file);
      const reloaded = new MultiplayerApp(await loadDatabase(file));
      const view = await reloaded.getScopedProposalView(project.slug, proposal.id, null);
      expect(view.proposal.approvedOptionKey).toBe('large');
      expect(view.proposal.advisory?.recommendedOptionKey).toBe('small');
      expect(view.votes[0]?.option).toBe('small');
      expect(view.proposal.voteSnapshot).toEqual(snapshot);
      expect(reloaded.db.proposalOptions).toEqual(options);
      await expect(reloaded.decideProposal('owner', proposal.id, true, 'small')).rejects.toMatchObject({ code: 'INVALID_STATE' });
      expect((await reloaded.getScopedProposal(project.slug, proposal.id, null)).proposal.approvedOptionKey).toBe('large');
    } finally { await rm(directory, { recursive: true, force: true }); }
  });

  it('keeps rejected decisions and compatible binary approvals without a choice explicitly unknown', async () => {
    const { app, project } = await fixture();
    const rejected = await app.createProposal('owner', project.id, 'Reject comparison', 'Context', comparison);
    await app.openVote('owner', rejected.id);
    expect((await app.decideProposal('owner', rejected.id, false)).approvedOptionKey).toBeNull();
    const binary = await app.createProposal('owner', project.id, 'Binary', 'Context');
    await app.openVote('owner', binary.id);
    expect((await app.decideProposal('owner', binary.id, true)).approvedOptionKey).toBeNull();
  });

  it('withdraws a poll still in discussion when the maintainer declines it, and never approves one', async () => {
    const { app, project } = await fixture();
    const open = await app.createProposal('owner', project.id, 'Never voted', 'Context', comparison);
    await expect(app.decideProposal('owner', open.id, true, 'small')).rejects.toMatchObject({ code: 'INVALID_STATE' });
    const withdrawn = await app.decideProposal('owner', open.id, false);
    expect(withdrawn).toMatchObject({ status: 'CANCELLED', approvedOptionKey: null });
    expect(await app.decideProposal('owner', open.id, false)).toMatchObject({ status: 'CANCELLED' }); // retried decline
    await expect(app.openVote('owner', open.id)).rejects.toMatchObject({ code: 'INVALID_STATE' });
  });

  it('hydrates old approved comparison data as unknown without inferring from ballots or advisory', async () => {
    const { app, project } = await fixture();
    const proposal: Proposal = await app.createProposal('owner', project.id, 'Old choice', 'Context', comparison);
    await app.openVote('owner', proposal.id);
    await app.vote('owner', proposal.id, 'small');
    proposal.status = 'DECIDED_APPROVED';
    delete proposal.approvedOptionKey;
    const old = structuredClone(app.db);
    const hydrated = hydrateDatabase(old);
    expect(hydrated.proposals[0]!.approvedOptionKey).toBeNull();
    expect(hydrated.proposalOptions).toEqual(old.proposalOptions);
    expect(hydrated.proposalVotes).toEqual(old.proposalVotes);
  });
});
