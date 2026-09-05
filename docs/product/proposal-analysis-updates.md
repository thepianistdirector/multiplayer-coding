# Proposal analysis updates

Proposal authors and project members with the existing `proposal.decide` capability can revise a proposal's saved analysis while the proposal remains in `DISCUSSION`. This lets an author refine estimates and lets a maintainer review or replace the recommendation before voting opens.

The public server contract is:

```ts
updateProposalAnalysis(
  userId: string,
  proposalId: string,
  input: ProposalAnalysisUpdateInput,
): Promise<Proposal>
```

`ProposalAnalysisUpdateInput` contains an `expectedRevision`, one analysis entry for every existing option in its saved order, and a nullable advisory. Each option entry contains only its key, token estimate, developer-minute estimate, and risks. The method does not accept proposal identity, title, body, option identity, option labels, option explanations, option order, or poll policy.

The option keys and order must exactly match the saved options. Estimates require non-negative integer ranges with a minimum no greater than the maximum, plus non-empty basis and provenance. Risks and advisory fields use the same normalization as proposal creation. Any invalid entry rejects the complete update; partial option updates are not stored.

Each successful update increments `Proposal.revision`. Callers must send the revision they last read. A different current revision returns `CONFLICT` with `expectedRevision` and `currentRevision`, so a caller can reload the proposal and deliberately reconcile its edit. The PostgreSQL implementation locks the proposal row before it compares the revision and writes all option analysis and the advisory in one transaction.

Once voting opens, analysis is frozen. An update against a proposal outside `DISCUSSION`, or with a saved vote-open timestamp, returns `INVALID_STATE`. Opening a vote and saving analysis serialize on the same proposal row in PostgreSQL: if the analysis update wins, the vote opens over the new analysis; if opening wins, the edit is rejected. Vote options, poll policy, ballots, and the voter snapshot are never changed by this method.

Authorization uses existing project roles and capabilities. The current proposal author must retain `proposal.create`; another actor must hold `proposal.decide`, which covers the project's maintainer roles. The method introduces no new role or capability.
