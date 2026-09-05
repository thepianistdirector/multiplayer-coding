import { normalizeProposalPoll } from '@multiplayer/domain';
import { describe, expect, it } from 'vitest';
import {
  emptyOption,
  emptyProposalFormValues,
  formatDeveloperRange,
  optionField,
  readProposalFormValues,
  validateProposalForm,
} from '../lib/poll-form';

function proposal() {
  const values = emptyProposalFormValues();
  values.title = 'Choose a first increment';
  values.body = 'Compare the effort involved.';
  values.pollKind = 'options';
  values.options = [
    {
      ...emptyOption(),
      label: 'Shared session',
      explanation: 'Work together at the same time.',
      developerMin: '60',
      developerMax: '180',
      developerBasis: 'Implementation review and testing.',
      developerProvenance: 'Project author, local test.',
    },
    { ...emptyOption(), label: 'Async visits', explanation: 'Visit a saved workspace.' },
  ];
  return values;
}

describe('poll developer-effort form', () => {
  it('round-trips submitted effort fields without altering draft whitespace', () => {
    const data = new FormData();
    data.set(optionField(0, 'label'), 'First');
    data.set(optionField(0, 'developerMin'), ' 60 ');
    data.set(optionField(0, 'developerBasis'), ' Review\n and testing ');
    expect(readProposalFormValues(data).options[0]).toMatchObject({
      developerMin: ' 60 ',
      developerBasis: ' Review\n and testing ',
      developerMax: '',
      developerProvenance: '',
    });
  });

  it('converts human effort separately from unknown agent tokens and keeps unknown effort null', () => {
    const result = validateProposalForm(proposal());
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('Expected valid proposal');
    const normalized = normalizeProposalPoll(result.input.poll);
    expect(normalized.options[0]).toMatchObject({
      estimatedTokens: null,
      estimatedDeveloperMinutes: {
        min: 60,
        max: 180,
        basis: 'Implementation review and testing.',
        provenance: 'Project author, local test.',
      },
    });
    expect(normalized.options[1]!.estimatedDeveloperMinutes).toBeNull();
  });

  it.each([
    ['developerMax', '', 'developerMax'],
    ['developerMax', '30', 'developerMax'],
    ['developerMin', '1.5', 'developerMin'],
    ['developerMin', '-1', 'developerMin'],
    ['developerBasis', '', 'developerBasis'],
    ['developerProvenance', '', 'developerProvenance'],
  ] as const)('focuses the relevant field for invalid %s = %s', (field, value, errorField) => {
    const values = proposal();
    values.options[0]![field] = value;
    const result = validateProposalForm(values);
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('Expected error');
    expect(result.errors.some((error) => error.field === optionField(0, errorField))).toBe(true);
    expect(values.options[0]![field]).toBe(value);
  });

  it('keeps an explicit zero and uses clear display units', () => {
    const values = proposal();
    values.options[0]!.developerMin = '0';
    values.options[0]!.developerMax = '0';
    const result = validateProposalForm(values);
    expect(result.ok && result.input.poll.options?.[0]?.estimatedDeveloperMinutes).toMatchObject({
      min: 0,
      max: 0,
    });
    expect(formatDeveloperRange(0, 0)).toBe('0 person-minutes');
    expect(formatDeveloperRange(60, 180)).toBe('1 to 3 person-hours');
    expect(formatDeveloperRange(60, 60)).toBe('1 person-hour');
    expect(formatDeveloperRange(30, 90)).toBe('30 to 90 person-minutes');
  });
});
