import { describe, expect, it } from 'vitest';
import type { PollAnalysisDraftResult } from '../lib/poll-analysis-draft';
import {
  initialProposalAnalysisValues,
  transferGeneratedAnalysis,
  validateProposalAnalysisForm,
  type ProposalAnalysisOptionContext,
} from '../lib/proposal-analysis-form';

const options: ProposalAnalysisOptionContext[] = [
  { key: 'first', label: 'First option', explanation: 'Original first explanation', estimatedTokens: null, estimatedDeveloperMinutes: null, risks: ['Saved first risk'] },
  { key: 'second', label: 'Second option', explanation: 'Original second explanation', estimatedTokens: { min: 50, max: 100, basis: 'Saved basis', provenance: 'Saved source' }, estimatedDeveloperMinutes: null, risks: ['Saved second risk'] },
];
const context = { projectSlug: 'fixture-project', proposalId: 'fixture-proposal', revision: 4, options };
const outcome: Extract<PollAnalysisDraftResult, { status: 'ready' }> = {
  status: 'ready', proposalRevision: 4,
  provenance: { source: 'saved-proposal', projectId: 'fixture-project-id', projectSlug: context.projectSlug, proposalId: context.proposalId, proposalRevision: 4, optionKeys: ['first', 'second'] },
  draft: {
    options: options.map((option) => ({ ...option, estimatedTokens: { min: 0, max: 0, basis: 'Explicit zero in local fixture', provenance: 'Local fixture, no provider invoked' }, estimatedDeveloperMinutes: null, risks: ['Generated fixture risk'] })),
    advisory: { recommendedOptionKey: 'second', explanation: 'Fixture recommendation', source: 'Local response fixture', model: 'fixture-only', provenance: 'Named local fixture; not an actual provider response' },
    conclusion: 'Fixture conclusion', assumptions: ['Local fixture only'], responseId: 'local-review-fixture', model: 'fixture-only', generatedAt: 1_788_631_200_000, usage: null,
  },
};
function fixture() {
  const current = initialProposalAnalysisValues(4, options, null);
  const edited = initialProposalAnalysisValues(4, outcome.draft.options, outcome.draft.advisory);
  return { current, edited };
}
describe('deliberate analysis draft review', () => {
  it('transfers only selected edited analysis, preserves current unsaved fields and immutable saved context', () => {
    const { current, edited } = fixture();
    current.options[1]!.risks = 'Unsaved manual risk\nKeep my draft';
    current.options[1]!.tokenMin = 'unfinished manual input';
    edited.options[0]!.tokenMax = '25';
    edited.options[0]!.risks = 'Reviewed first risk';
    const protectedContext = structuredClone(options);
    const originalCurrent = structuredClone(current);
    const result = transferGeneratedAnalysis(current, edited, ['first'], false, outcome, context);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.message);
    expect(result.values.options[0]).toEqual(edited.options[0]);
    expect(result.values.options[1]).toEqual(current.options[1]);
    expect(result.values.advisory).toEqual(current.advisory);
    expect(result.values.options.map((option) => option.key)).toEqual(['first', 'second']);
    expect(current).toEqual(originalCurrent);
    expect(options).toEqual(protectedContext);
  });
  it('keeps explicit zero distinct from unknown through transfer and the existing save-input validator', () => {
    const { current, edited } = fixture();
    const result = transferGeneratedAnalysis(current, edited, ['first'], true, outcome, context);
    if (!result.ok) throw new Error(result.message);
    const validation = validateProposalAnalysisForm(result.values, options);
    expect(validation.ok).toBe(true);
    if (!validation.ok) throw new Error('Invalid fixture');
    expect(validation.input.options[0]?.estimatedTokens).toEqual(outcome.draft.options[0]?.estimatedTokens);
    expect(validation.input.options[0]?.estimatedDeveloperMinutes).toBeNull();
    expect(validation.input.advisory).toEqual(outcome.draft.advisory);
    expect(Object.keys(validation.input).sort()).toEqual(['advisory', 'expectedRevision', 'options']);
  });
  it('leaves the current editor unchanged when every generated value is rejected', () => {
    const { current, edited } = fixture();
    const result = transferGeneratedAnalysis(current, edited, [], false, outcome, context);
    expect(result).toEqual({ ok: true, values: current });
  });
  it('rejects a different saved revision or proposal without overwriting the editor', () => {
    const { current, edited } = fixture();
    for (const source of [
      { ...outcome, proposalRevision: 5 },
      { ...outcome, provenance: { ...outcome.provenance, proposalRevision: 3 } },
      { ...outcome, provenance: { ...outcome.provenance, proposalId: 'other-proposal' } },
      { ...outcome, provenance: { ...outcome.provenance, projectSlug: 'other-project' } },
    ]) expect(transferGeneratedAnalysis(current, edited, ['first'], true, source, context).ok).toBe(false);
    expect(current).toEqual(initialProposalAnalysisValues(4, options, null));
  });
  it('rejects changed option identity and order', () => {
    const { current, edited } = fixture();
    expect(transferGeneratedAnalysis(current, { ...edited, options: [...edited.options].reverse() }, ['first'], false, outcome, context).ok).toBe(false);
    expect(transferGeneratedAnalysis(current, edited, ['missing'], false, outcome, context).ok).toBe(false);
    expect(transferGeneratedAnalysis(current, edited, ['first'], false, { ...outcome, provenance: { ...outcome.provenance, optionKeys: ['second', 'first'] } }, context).ok).toBe(false);
  });
  it('requires explicit selection to clear a saved recommendation when the generated advisory is absent', () => {
    const { current, edited } = fixture();
    current.advisory = { ...edited.advisory };
    edited.advisory = initialProposalAnalysisValues(4, options, null).advisory;
    expect(transferGeneratedAnalysis(current, edited, [], false, outcome, context)).toEqual({ ok: true, values: current });
    const result = transferGeneratedAnalysis(current, edited, [], true, outcome, context);
    if (!result.ok) throw new Error(result.message);
    expect(result.values.advisory.mode).toBe('none');
    expect(current.advisory.mode).toBe('saved');
  });
});
