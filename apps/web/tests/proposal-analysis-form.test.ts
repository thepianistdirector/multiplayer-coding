import { describe, expect, it } from 'vitest';
import {
  analysisAdvisoryField,
  analysisOptionField,
  initialProposalAnalysisValues,
  readProposalAnalysisFormValues,
  validateProposalAnalysisForm,
  type ProposalAnalysisOptionContext,
} from '../lib/proposal-analysis-form';

const options: ProposalAnalysisOptionContext[] = [
  {
    key: 'shared-session',
    label: 'Shared session',
    explanation: 'Build together.',
    estimatedTokens: {
      min: 12000,
      max: 18000,
      basis: 'Implementation review',
      provenance: 'Maintainer estimate',
    },
    estimatedDeveloperMinutes: null,
    risks: ['Network synchronization', 'Playtest coverage'],
  },
  {
    key: 'async-visits',
    label: 'Async visits',
    explanation: 'Visit a saved colony.',
    estimatedTokens: null,
    estimatedDeveloperMinutes: null,
    risks: [],
  },
];

describe('proposal analysis form', () => {
  it('builds an editable draft without changing saved text, values, keys, or order', () => {
    const values = initialProposalAnalysisValues(4, options, {
      recommendedOptionKey: 'async-visits',
      explanation: 'Smaller first step.\nReview after a week.',
      source: 'Maintainer review',
      model: 'Planning workshop',
      provenance: 'proposals channel, Sep 4',
    });

    expect(values.expectedRevision).toBe('4');
    expect(values.options.map((option) => option.key)).toEqual(['shared-session', 'async-visits']);
    expect(values.options[0]).toMatchObject({
      tokenMin: '12000',
      tokenMax: '18000',
      tokenBasis: 'Implementation review',
      tokenSource: 'Maintainer estimate',
      risks: 'Network synchronization\nPlaytest coverage',
    });
    expect(values.advisory).toMatchObject({
      mode: 'saved',
      recommendedOptionKey: 'async-visits',
      explanation: 'Smaller first step.\nReview after a week.',
    });
  });

  it('reads raw draft strings and select choices while taking immutable keys from the proposal', () => {
    const data = new FormData();
    data.set('expectedRevision', '4');
    data.set(analysisOptionField(0, 'tokenMin'), ' 12000 ');
    data.set(analysisOptionField(0, 'tokenBasis'), ' Review\n and test ');
    data.set(analysisOptionField(0, 'risks'), ' one\n\n two ');
    data.set('analysis-advisory-mode', 'saved');
    data.set(analysisAdvisoryField('recommendedOptionKey'), 'async-visits');
    data.set(analysisAdvisoryField('explanation'), ' Keep\n this wording ');
    data.set('analysis-option-0-key', 'tampered-key');

    const values = readProposalAnalysisFormValues(data, options.map((option) => option.key));

    expect(values.options[0]).toMatchObject({
      key: 'shared-session',
      tokenMin: ' 12000 ',
      tokenMax: '',
      tokenBasis: ' Review\n and test ',
      risks: ' one\n\n two ',
    });
    expect(values.advisory).toMatchObject({
      mode: 'saved',
      recommendedOptionKey: 'async-visits',
      explanation: ' Keep\n this wording ',
    });
  });

  it('keeps unknown distinct from an explicit zero and normalizes risk lines only for the update', () => {
    const values = initialProposalAnalysisValues(4, options, null);
    values.options[0]!.developerMin = '0';
    values.options[0]!.developerMax = '0';
    values.options[0]!.developerBasis = 'Existing code and one review pass';
    values.options[0]!.developerSource = 'Maintainer estimate on Sep 4';
    values.options[0]!.risks = ' Network synchronization \n\n Playtest coverage ';

    const result = validateProposalAnalysisForm(values, options);

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('Expected valid analysis');
    expect(result.input.options[0]).toMatchObject({
      estimatedDeveloperMinutes: {
        min: 0,
        max: 0,
        basis: 'Existing code and one review pass',
        provenance: 'Maintainer estimate on Sep 4',
      },
      risks: ['Network synchronization', 'Playtest coverage'],
    });
    expect(result.input.options[1]).toMatchObject({
      estimatedTokens: null,
      estimatedDeveloperMinutes: null,
      risks: [],
    });
  });

  it.each([
    ['tokenMax', '', 'tokenMax'],
    ['tokenMax', '3', 'tokenMax'],
    ['tokenMin', '1.5', 'tokenMin'],
    ['developerMin', '-1', 'developerMin'],
    ['developerBasis', '', 'developerBasis'],
    ['developerSource', '', 'developerSource'],
  ] as const)('returns a focused error for invalid %s = %s', (field, value, errorField) => {
    const values = initialProposalAnalysisValues(4, options, null);
    values.options[0]!.tokenMin = '';
    values.options[0]!.tokenMax = '';
    values.options[0]!.tokenBasis = '';
    values.options[0]!.tokenSource = '';
    values.options[0]!.developerMin = '60';
    values.options[0]!.developerMax = '120';
    values.options[0]!.developerBasis = 'Implementation and review';
    values.options[0]!.developerSource = 'Maintainer estimate';
    if (field.startsWith('token')) {
      values.options[0]!.tokenMin = '4';
      values.options[0]!.tokenMax = '8';
      values.options[0]!.tokenBasis = 'Trace review';
      values.options[0]!.tokenSource = 'Planning notes';
    }
    values.options[0]![field] = value;

    const result = validateProposalAnalysisForm(values, options);

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('Expected invalid analysis');
    expect(result.errors.some((error) => error.field === analysisOptionField(0, errorField))).toBe(true);
    expect(values.options[0]![field]).toBe(value);
  });

  it('requires complete saved recommendation provenance and accepts explicit removal', () => {
    const values = initialProposalAnalysisValues(4, options, null);
    values.advisory.mode = 'saved';
    values.advisory.recommendedOptionKey = 'async-visits';
    values.advisory.explanation = 'Start with the smaller surface.';
    values.advisory.source = 'Maintainer review';
    values.advisory.model = 'Maintainer judgment';

    const missing = validateProposalAnalysisForm(values, options);
    expect(missing.ok).toBe(false);
    if (missing.ok) throw new Error('Expected invalid recommendation');
    expect(missing.errors).toContainEqual({
      field: analysisAdvisoryField('provenance'),
      message: 'Say where the full analysis can be read.',
    });

    values.advisory.mode = 'none';
    const removed = validateProposalAnalysisForm(values, options);
    expect(removed.ok).toBe(true);
    if (!removed.ok) throw new Error('Expected advisory removal');
    expect(removed.input.advisory).toBeNull();
  });

  it('rejects stale revision metadata and any changed option key or order', () => {
    const values = initialProposalAnalysisValues(4, options, null);
    values.expectedRevision = '0';
    values.options.reverse();

    const result = validateProposalAnalysisForm(values, options);

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('Expected invalid immutable context');
    expect(result.errors.map((error) => error.message)).toEqual(
      expect.arrayContaining([
        'The proposal revision is invalid. Reload the poll and try again.',
        'The proposal options changed. Reload the poll before editing analysis.',
      ]),
    );
  });
});
