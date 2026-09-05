import { normalizeProposalPoll } from '@multiplayer/domain';
import { describe, expect, test } from 'vitest';
import {
  MAX_OPTIONS,
  advisoryField,
  emptyOption,
  emptyProposalFormValues,
  formatTokenRange,
  optionField,
  optionKeyFromLabel,
  percentOf,
  policyField,
  policySentences,
  previewPolicy,
  readProposalFormValues,
  roleWeightField,
  splitRisks,
  validateProposalForm,
  type ProposalFormValues,
} from '../lib/poll-form';

function form(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

function structured(overrides: Partial<ProposalFormValues> = {}): ProposalFormValues {
  const values = emptyProposalFormValues();
  values.title = 'Pick the next milestone';
  values.body = 'Which should we build first?';
  values.pollKind = 'options';
  values.options[0] = {
    ...emptyOption(),
    label: 'Ecosystem simulation',
    explanation: 'Simulated flora and fauna before combat.',
    estimateMin: '120,000',
    estimateMax: '400000',
    estimateBasis: 'Two similar past tasks',
    estimateProvenance: 'Alice, 2026-09-02, #planning',
    risks: '- Scope creep\nPerformance on low-end devices\n\n',
  };
  values.options[1] = {
    ...emptyOption(),
    label: 'Combat systems',
    explanation: 'Melee and ranged combat loop.',
    estimateMin: '',
    estimateMax: '',
    estimateBasis: '',
    estimateProvenance: '',
    risks: '',
  };
  return { ...values, ...overrides };
}

function messagesFor(values: ProposalFormValues, field: string): string[] {
  const result = validateProposalForm(values);
  if (result.ok) return [];
  return result.errors.filter((error) => error.field === field).map((error) => error.message);
}

describe('reading a submission', () => {
  test('keeps raw text, pads to two option rows, and defaults to a yes/no poll', () => {
    const values = readProposalFormValues(
      form({ title: '  Title ', body: 'Body', [optionField(0, 'label')]: 'Only one' }),
    );
    expect(values.title).toBe('  Title ');
    expect(values.body).toBe('Body');
    expect(values.pollKind).toBe('yes-no');
    expect(values.options).toHaveLength(2);
    expect(values.options[0]?.label).toBe('Only one');
    expect(values.options[1]?.label).toBe('');
    expect(values.policy.roleWeights.MAINTAINER).toBe('');
  });

  test('reads every option row, advisory and policy field by name', () => {
    const values = readProposalFormValues(
      form({
        pollKind: 'options',
        [optionField(0, 'label')]: 'A',
        [optionField(0, 'risks')]: 'r1\nr2',
        [optionField(1, 'label')]: 'B',
        [optionField(2, 'label')]: 'C',
        [advisoryField('recommendedOption')]: '2',
        [advisoryField('model')]: 'maintainer judgement',
        [roleWeightField('BUILDER')]: '1',
        [policyField('totalWeightCap')]: '4',
      }),
    );
    expect(values.pollKind).toBe('options');
    expect(values.options.map((option) => option.label)).toEqual(['A', 'B', 'C']);
    expect(values.options[0]?.risks).toBe('r1\nr2');
    expect(values.advisory.recommendedOption).toBe('2');
    expect(values.advisory.model).toBe('maintainer judgement');
    expect(values.policy.roleWeights.BUILDER).toBe('1');
    expect(values.policy.totalWeightCap).toBe('4');
  });
});

describe('option keys', () => {
  test('derive a stable slug from the label and stay unique', () => {
    const taken = new Set<string>();
    const first = optionKeyFromLabel('Ecosystem simulation!', taken);
    taken.add(first);
    const second = optionKeyFromLabel('Ecosystem   Simulation', taken);
    expect(first).toBe('ecosystem-simulation');
    expect(second).toBe('ecosystem-simulation-2');
  });

  test('never start with a dash and fall back for non-Latin labels', () => {
    expect(optionKeyFromLabel('---3d mode', new Set())).toBe('3d-mode');
    expect(optionKeyFromLabel('選択', new Set())).toBe('option');
    expect(optionKeyFromLabel('選択', new Set(['option']))).toBe('option-2');
    expect(optionKeyFromLabel('x'.repeat(200), new Set()).length).toBeLessThanOrEqual(64);
  });
});

describe('yes/no proposals', () => {
  test('send no options so the server applies its Yes/No defaults', () => {
    const values = emptyProposalFormValues();
    values.title = 'Ship it?';
    const result = validateProposalForm(values);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.input.poll).toEqual({});
    const normalized = normalizeProposalPoll(result.input.poll);
    expect(normalized.options.map((option) => option.key)).toEqual(['yes', 'no']);
    expect(normalized.policy.baseWeight).toBe(1);
  });

  test('require a title and cap its length', () => {
    const values = emptyProposalFormValues();
    expect(messagesFor(values, 'title')).toEqual(['Give the proposal a title.']);
    values.title = 'x'.repeat(201);
    expect(messagesFor(values, 'title')[0]).toContain('200');
  });
});

describe('structured options', () => {
  test('convert labels, explanations, estimates and risks into the server input and pass normalization', () => {
    const result = validateProposalForm(structured());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { poll } = result.input;
    expect(poll.options?.map((option) => option.key)).toEqual([
      'ecosystem-simulation',
      'combat-systems',
    ]);
    expect(poll.options?.[0]?.estimatedTokens).toEqual({
      min: 120000,
      max: 400000,
      basis: 'Two similar past tasks',
      provenance: 'Alice, 2026-09-02, #planning',
    });
    expect(poll.options?.[0]?.risks).toEqual(['Scope creep', 'Performance on low-end devices']);
    expect(poll.options?.[1]?.estimatedTokens).toBeNull();
    expect(poll.advisory).toBeUndefined();
    const normalized = normalizeProposalPoll(poll);
    expect(normalized.options).toHaveLength(2);
    expect(normalized.advisory).toBeNull();
  });

  test('drop fully blank rows but insist on two real options', () => {
    const values = structured();
    values.options.push({ ...values.options[1]!, label: '', explanation: '' });
    expect(validateProposalForm(values).ok).toBe(true);
    values.options[1] = { ...values.options[1]!, label: '', explanation: '' };
    expect(messagesFor(values, optionField(1, 'label'))).toEqual([
      'A poll compares at least two options.',
    ]);
  });

  test('need a label and an explanation for every filled row', () => {
    const values = structured();
    values.options[1] = { ...values.options[1]!, label: '', explanation: '', risks: 'something' };
    expect(messagesFor(values, optionField(1, 'label'))).toEqual(['Give option 2 a short label.']);
    expect(messagesFor(values, optionField(1, 'explanation'))).toEqual([
      'Explain option 2 in a sentence or two.',
    ]);
  });

  test('treat a token estimate as all-or-nothing and reject an inverted range', () => {
    const values = structured();
    values.options[1] = { ...values.options[1]!, estimateMin: '10' };
    expect(messagesFor(values, optionField(1, 'estimateMax'))).toEqual([
      'Enter the high end of the token range.',
    ]);
    expect(messagesFor(values, optionField(1, 'estimateBasis'))).toEqual([
      'Say how the estimate was made.',
    ]);
    expect(messagesFor(values, optionField(1, 'estimateProvenance'))).toEqual([
      'Say where the estimate comes from.',
    ]);
    values.options[0] = { ...values.options[0]!, estimateMin: '500000' };
    expect(messagesFor(values, optionField(0, 'estimateMax'))).toEqual([
      'The high end must be at least the low end.',
    ]);
    values.options[0] = { ...values.options[0]!, estimateMin: '12.5' };
    expect(messagesFor(values, optionField(0, 'estimateMin'))).toEqual([
      'The low estimate must be a whole number.',
    ]);
  });

  test('never turn a missing estimate into zero', () => {
    const result = validateProposalForm(structured());
    if (!result.ok) throw new Error('expected valid');
    expect(result.input.poll.options?.[1]?.estimatedTokens).toBeNull();
  });

  test('ignore rows beyond the maximum', () => {
    const values = structured();
    while (values.options.length < MAX_OPTIONS + 2) {
      values.options.push({ ...values.options[1]!, label: `Extra ${values.options.length}` });
    }
    const result = validateProposalForm(values);
    if (!result.ok) throw new Error('expected valid');
    expect(result.input.poll.options).toHaveLength(MAX_OPTIONS);
  });
});

describe('saved recommendation', () => {
  test('is optional and, when present, must be complete and point at a real row', () => {
    const values = structured();
    values.advisory = {
      recommendedOption: '1',
      explanation: 'Combat unblocks the playtest.',
      source: 'Maintainer review',
      model: 'maintainer judgement',
      provenance: '#planning, 2026-09-03',
    };
    const result = validateProposalForm(values);
    if (!result.ok) throw new Error('expected valid');
    expect(result.input.poll.advisory?.recommendedOptionKey).toBe('combat-systems');
    expect(normalizeProposalPoll(result.input.poll).advisory?.recommendedOptionKey).toBe(
      'combat-systems',
    );

    values.advisory = { ...values.advisory, recommendedOption: '' };
    expect(messagesFor(values, advisoryField('recommendedOption'))).toEqual([
      'Choose which option the recommendation favours.',
    ]);
    values.advisory = { ...values.advisory, recommendedOption: '7' };
    expect(messagesFor(values, advisoryField('recommendedOption'))[0]).toContain(
      'empty or was removed',
    );
    values.advisory = { ...values.advisory, recommendedOption: '0', model: '' };
    expect(messagesFor(values, advisoryField('model'))).toEqual(['Name the model or method used.']);
  });

  test('is ignored for a yes/no poll because the server needs structured options', () => {
    const values = emptyProposalFormValues();
    values.title = 'Ship it?';
    values.advisory.explanation = 'left over from a mode switch';
    const result = validateProposalForm(values);
    if (!result.ok) throw new Error('expected valid');
    expect(result.input.poll.advisory).toBeUndefined();
  });
});

describe('vote weighting', () => {
  test('blank fields mean the equal-weight default', () => {
    const values = emptyProposalFormValues();
    values.title = 'Ship it?';
    const result = validateProposalForm(values);
    if (!result.ok) throw new Error('expected valid');
    expect(result.input.poll.policy).toBeUndefined();
    const preview = previewPolicy({});
    expect(preview.totalWeightCap).toBe(1);
    expect(policySentences(preview)).toEqual([
      'Every eligible member starts at a base weight of 1.',
      'No additions for project roles.',
      'No additions for time on the project.',
      'Contributed capacity: not counted. There is no measured contribution source yet.',
      'No single ballot counts more than 1.',
    ]);
  });

  test('converts role and tenure additions, applies server defaults, and matches the server', () => {
    const values = emptyProposalFormValues();
    values.title = 'Weighted';
    values.policy.roleWeights.MAINTAINER = '2';
    values.policy.roleWeights.BUILDER = '1';
    values.policy.roleWeights.OBSERVER = '0';
    values.policy.tenureWeightPerUnit = '1';
    values.policy.tenureWeightCap = '3';
    const result = validateProposalForm(values);
    if (!result.ok) throw new Error('expected valid');
    expect(result.input.poll.policy).toEqual({
      roleWeights: { MAINTAINER: 2, BUILDER: 1 },
      tenureWeightPerUnit: 1,
      tenureWeightCap: 3,
    });
    const preview = previewPolicy(result.input.poll.policy ?? {});
    const server = normalizeProposalPoll(result.input.poll).policy;
    expect(preview.roleWeightCap).toBe(server.roleWeightCap);
    expect(preview.tenureUnitDays).toBe(server.tenureUnitDays);
    expect(preview.totalWeightCap).toBe(server.totalWeightCap);
    expect(server.totalWeightCap).toBe(6);
    expect(policySentences(server)).toContain(
      'Role additions: +2 for Maintainer, +1 for Builder. A role adds at most 2.',
    );
    expect(policySentences(server)).toContain(
      'Time on the project: +1 for every 30 days of membership, up to +3.',
    );
    expect(policySentences(server)).toContain('No single ballot counts more than 6.');
  });

  test('explains the tenure cap rules the server enforces', () => {
    const values = emptyProposalFormValues();
    values.title = 'Weighted';
    values.policy.tenureWeightPerUnit = '1';
    expect(messagesFor(values, policyField('tenureWeightCap'))).toEqual([
      'Set a cap for tenure additions.',
    ]);
    values.policy.tenureWeightCap = '0';
    expect(messagesFor(values, policyField('tenureWeightCap'))[0]).toContain(
      'disables tenure additions',
    );
    values.policy.tenureWeightPerUnit = '';
    values.policy.tenureWeightCap = '2';
    expect(messagesFor(values, policyField('tenureWeightPerUnit'))).toEqual([
      'Set how much each period adds, or clear the tenure cap.',
    ]);
    values.policy.tenureWeightPerUnit = '1';
    values.policy.tenureUnitDays = '0';
    expect(messagesFor(values, policyField('tenureUnitDays'))).toEqual([
      'The tenure period must be at least 1.',
    ]);
    values.policy.tenureUnitDays = '';
    values.policy.totalWeightCap = '0';
    expect(messagesFor(values, policyField('totalWeightCap'))).toEqual([
      'The total cap must be at least 1.',
    ]);
  });

  test('rejects non-integers on any weight field', () => {
    const values = emptyProposalFormValues();
    values.title = 'Weighted';
    values.policy.roleWeights.OWNER = 'two';
    expect(messagesFor(values, roleWeightField('OWNER'))).toEqual([
      'The Owner addition must be a whole number.',
    ]);
  });
});

describe('wording helpers', () => {
  test('format token ranges and shares', () => {
    expect(formatTokenRange(120000, 400000)).toBe('120,000 to 400,000 tokens');
    expect(formatTokenRange(5000, 5000)).toBe('5,000 tokens');
    expect(percentOf(3, 8)).toBe(38);
    expect(percentOf(1, 0)).toBe(0);
  });

  test('split risks one per line, dropping bullets and blanks', () => {
    expect(splitRisks('- a\n* b\n\n  c  \n')).toEqual(['a', 'b', 'c']);
  });
});
