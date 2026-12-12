import { openHistoryHarness, type HistoryHarness } from '../helpers/history/app.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAnalyticsAdapter, type AnalyticsFetch } from '../../src/analytics.js';
import { insertUser, PG_ENABLED, projectInput, resetHarness } from './harness.js';

describe.skipIf(!PG_ENABLED)('poll analytics pg', () => {
  let harness: HistoryHarness;
  let payloads: Record<string, unknown>[];

  beforeAll(async () => {
    harness = await openHistoryHarness();
  });

  beforeEach(async () => {
    await resetHarness(harness);
    await insertUser(harness.owner, {
      id: 'usr_analytics_owner',
      email: 'analytics-owner@local.test',
      username: 'analytics-owner',
    });
    payloads = [];
    const fetchAnalytics: AnalyticsFetch = vi.fn(async (_url, request) => {
      const payload = JSON.parse(request.body) as Record<string, unknown>;
      const properties = payload.properties as Record<string, unknown>;
      const proposalId = String(properties.proposal_id);
      const proposal = await harness.owner.query<{
        status: string;
        vote_opened_at: string | null;
      }>('SELECT status, vote_opened_at FROM proposals WHERE id = $1', [proposalId]);
      expect(proposal.rowCount).toBe(1);
      if (payload.event === 'proposal created') {
        const options = await harness.owner.query(
          'SELECT 1 FROM proposal_options WHERE proposal_id = $1',
          [proposalId],
        );
        expect(options.rowCount).toBe(2);
      } else if (payload.event === 'poll opened') {
        expect(proposal.rows[0]?.vote_opened_at).not.toBeNull();
      } else if (payload.event === 'poll vote cast') {
        const votes = await harness.owner.query('SELECT 1 FROM votes WHERE proposal_id = $1', [
          proposalId,
        ]);
        expect(votes.rowCount).toBe(1);
      } else if (payload.event === 'proposal decided') {
        expect(proposal.rows[0]?.status).toBe('DECIDED_REJECTED');
      }
      payloads.push(payload);
      return { ok: true, status: 200 };
    });
    harness.app.adapters.analytics = createAnalyticsAdapter({
      mode: 'posthog',
      host: 'http://127.0.0.1:4319',
      projectToken: 'phc_synthetic_pg_token',
      fetch: fetchAnalytics,
      timeoutMs: 100,
      now: () => new Date('2026-09-04T18:30:00.000Z'),
    });
  });

  afterAll(async () => {
    await harness?.close();
  });

  it('delivers poll events only after commits and skips an idempotent reopen', async () => {
    const project = await harness.app.createSeedProject(
      'usr_analytics_owner',
      projectInput('analytics-poll'),
    );
    const proposal = await harness.app.createProposal(
      'usr_analytics_owner',
      project.id,
      'Synthetic analytics proposal',
      'Synthetic analytics body',
    );
    await harness.app.openVote('usr_analytics_owner', proposal.id);
    await harness.app.openVote('usr_analytics_owner', proposal.id);
    await harness.app.vote('usr_analytics_owner', proposal.id, 'no');
    await harness.app.decideProposal('usr_analytics_owner', proposal.id, false);

    expect(payloads.map((payload) => payload.event)).toEqual([
      'proposal created',
      'poll opened',
      'poll vote cast',
      'proposal decided',
    ]);
    expect(JSON.stringify(payloads)).not.toContain('Synthetic analytics proposal');
    expect(JSON.stringify(payloads)).not.toContain('Synthetic analytics body');
    expect(JSON.stringify(payloads)).not.toContain('"no"');
  });
});
