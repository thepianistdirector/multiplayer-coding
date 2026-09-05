import type {
  PollAdvisoryInput,
  PollDeveloperEstimate,
  PollTokenEstimate,
  ProposalAnalysisUpdateInput,
} from '@multiplayer/domain';

export interface ProposalAnalysisOptionContext {
  key: string;
  label: string;
  explanation: string;
  estimatedTokens: PollTokenEstimate | null;
  estimatedDeveloperMinutes: PollDeveloperEstimate | null;
  risks: string[];
}

export interface ProposalAnalysisOptionValues {
  key: string;
  tokenMin: string;
  tokenMax: string;
  tokenBasis: string;
  tokenSource: string;
  developerMin: string;
  developerMax: string;
  developerBasis: string;
  developerSource: string;
  /** One risk per line. */
  risks: string;
}

export interface ProposalAnalysisAdvisoryValues {
  mode: 'none' | 'saved';
  recommendedOptionKey: string;
  explanation: string;
  source: string;
  model: string;
  provenance: string;
}

export interface ProposalAnalysisFormValues {
  expectedRevision: string;
  options: ProposalAnalysisOptionValues[];
  advisory: ProposalAnalysisAdvisoryValues;
}

export interface ProposalAnalysisFieldError {
  field: string | null;
  message: string;
}

export type ProposalAnalysisFormState =
  | { status: 'idle' }
  | {
      status: 'invalid';
      errors: ProposalAnalysisFieldError[];
      values: ProposalAnalysisFormValues;
    }
  | {
      status: 'rejected';
      reason: 'stale' | 'server' | 'transport';
      message: string;
      values: ProposalAnalysisFormValues;
    };

export type ProposalAnalysisValidation =
  | { ok: true; input: ProposalAnalysisUpdateInput }
  | { ok: false; errors: ProposalAnalysisFieldError[] };

type EstimateFields = 'tokenMin' | 'tokenMax' | 'tokenBasis' | 'tokenSource';
type DeveloperFields = 'developerMin' | 'developerMax' | 'developerBasis' | 'developerSource';
export type ProposalAnalysisOptionField = EstimateFields | DeveloperFields | 'risks';
export type ProposalAnalysisAdvisoryField = Exclude<keyof ProposalAnalysisAdvisoryValues, 'mode'>;

export function analysisOptionField(index: number, field: ProposalAnalysisOptionField): string {
  return `analysis-option-${index}-${field}`;
}

export function analysisAdvisoryField(field: ProposalAnalysisAdvisoryField): string {
  return `analysis-advisory-${field}`;
}

export function analysisFieldId(field: string): string {
  return `f-${field}`;
}

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
}

/** Build the controlled draft from the current authoritative proposal view. */
export function initialProposalAnalysisValues(
  revision: number,
  options: readonly ProposalAnalysisOptionContext[],
  advisory: PollAdvisoryInput | null,
): ProposalAnalysisFormValues {
  return {
    expectedRevision: String(revision),
    options: options.map((option) => ({
      key: option.key,
      tokenMin: option.estimatedTokens === null ? '' : String(option.estimatedTokens.min),
      tokenMax: option.estimatedTokens === null ? '' : String(option.estimatedTokens.max),
      tokenBasis: option.estimatedTokens?.basis ?? '',
      tokenSource: option.estimatedTokens?.provenance ?? '',
      developerMin:
        option.estimatedDeveloperMinutes === null ? '' : String(option.estimatedDeveloperMinutes.min),
      developerMax:
        option.estimatedDeveloperMinutes === null ? '' : String(option.estimatedDeveloperMinutes.max),
      developerBasis: option.estimatedDeveloperMinutes?.basis ?? '',
      developerSource: option.estimatedDeveloperMinutes?.provenance ?? '',
      risks: option.risks.join('\n'),
    })),
    advisory: {
      mode: advisory === null ? 'none' : 'saved',
      recommendedOptionKey: advisory?.recommendedOptionKey ?? '',
      explanation: advisory?.explanation ?? '',
      source: advisory?.source ?? '',
      model: advisory?.model ?? '',
      provenance: advisory?.provenance ?? '',
    },
  };
}

/**
 * Read raw strings without trimming so every failed submission can restore the
 * exact draft. Option keys come from the loaded proposal, never from browser
 * input, and therefore cannot be edited or reordered by the form.
 */
export function readProposalAnalysisFormValues(
  formData: FormData,
  optionKeys: readonly string[],
): ProposalAnalysisFormValues {
  return {
    expectedRevision: text(formData, 'expectedRevision'),
    options: optionKeys.map((key, index) => ({
      key,
      tokenMin: text(formData, analysisOptionField(index, 'tokenMin')),
      tokenMax: text(formData, analysisOptionField(index, 'tokenMax')),
      tokenBasis: text(formData, analysisOptionField(index, 'tokenBasis')),
      tokenSource: text(formData, analysisOptionField(index, 'tokenSource')),
      developerMin: text(formData, analysisOptionField(index, 'developerMin')),
      developerMax: text(formData, analysisOptionField(index, 'developerMax')),
      developerBasis: text(formData, analysisOptionField(index, 'developerBasis')),
      developerSource: text(formData, analysisOptionField(index, 'developerSource')),
      risks: text(formData, analysisOptionField(index, 'risks')),
    })),
    advisory: {
      mode: text(formData, 'analysis-advisory-mode') === 'saved' ? 'saved' : 'none',
      recommendedOptionKey: text(formData, analysisAdvisoryField('recommendedOptionKey')),
      explanation: text(formData, analysisAdvisoryField('explanation')),
      source: text(formData, analysisAdvisoryField('source')),
      model: text(formData, analysisAdvisoryField('model')),
      provenance: text(formData, analysisAdvisoryField('provenance')),
    },
  };
}

function parseNonNegativeInteger(
  raw: string,
  field: string,
  label: string,
  errors: ProposalAnalysisFieldError[],
): number | undefined {
  const value = raw.trim();
  if (!value) {
    errors.push({ field, message: `Enter the ${label}.` });
    return undefined;
  }
  if (!/^\d+$/.test(value)) {
    errors.push({ field, message: `The ${label} must be a whole number of zero or more.` });
    return undefined;
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    errors.push({ field, message: `The ${label} is too large.` });
    return undefined;
  }
  return parsed;
}

function validateEstimate(
  values: ProposalAnalysisOptionValues,
  index: number,
  kind: 'token' | 'developer',
  errors: ProposalAnalysisFieldError[],
): PollTokenEstimate | null {
  const fields =
    kind === 'token'
      ? ({ min: 'tokenMin', max: 'tokenMax', basis: 'tokenBasis', source: 'tokenSource' } as const)
      : ({
          min: 'developerMin',
          max: 'developerMax',
          basis: 'developerBasis',
          source: 'developerSource',
        } as const);
  const minRaw = values[fields.min];
  const maxRaw = values[fields.max];
  const basis = values[fields.basis].trim();
  const provenance = values[fields.source].trim();
  if (![minRaw, maxRaw, basis, provenance].some((value) => value.trim().length > 0)) return null;

  const unit = kind === 'token' ? 'low token estimate' : 'low developer effort in person-minutes';
  const maxUnit = kind === 'token' ? 'high token estimate' : 'high developer effort in person-minutes';
  const minField = analysisOptionField(index, fields.min);
  const maxField = analysisOptionField(index, fields.max);
  const min = parseNonNegativeInteger(minRaw, minField, unit, errors);
  const max = parseNonNegativeInteger(maxRaw, maxField, maxUnit, errors);
  if (min !== undefined && max !== undefined && min > max) {
    errors.push({ field: maxField, message: 'The high end must be at least the low end.' });
  }
  if (!basis) {
    errors.push({
      field: analysisOptionField(index, fields.basis),
      message: kind === 'token' ? 'Say how the token range was estimated.' : 'Say how the effort was estimated.',
    });
  }
  if (!provenance) {
    errors.push({
      field: analysisOptionField(index, fields.source),
      message: kind === 'token' ? 'Say where the token estimate comes from.' : 'Say where the effort estimate comes from.',
    });
  }
  return min === undefined || max === undefined || !basis || !provenance || min > max
    ? null
    : { min, max, basis, provenance };
}

function validateAdvisory(
  values: ProposalAnalysisAdvisoryValues,
  optionKeys: ReadonlySet<string>,
  errors: ProposalAnalysisFieldError[],
): PollAdvisoryInput | null {
  if (values.mode === 'none') return null;
  const required: Array<[ProposalAnalysisAdvisoryField, string]> = [
    ['recommendedOptionKey', 'Choose the recommended option.'],
    ['explanation', 'Explain the recommendation.'],
    ['source', 'Name who or what produced the recommendation.'],
    ['model', 'Name the method or model used.'],
    ['provenance', 'Say where the full analysis can be read.'],
  ];
  for (const [field, message] of required) {
    if (!values[field].trim()) errors.push({ field: analysisAdvisoryField(field), message });
  }
  const recommendedOptionKey = values.recommendedOptionKey.trim();
  if (recommendedOptionKey && !optionKeys.has(recommendedOptionKey)) {
    errors.push({
      field: analysisAdvisoryField('recommendedOptionKey'),
      message: 'Choose an option from this proposal.',
    });
  }
  if (errors.some((error) => error.field?.startsWith('analysis-advisory-'))) return null;
  return {
    recommendedOptionKey,
    explanation: values.explanation.trim(),
    source: values.source.trim(),
    model: values.model.trim(),
    provenance: values.provenance.trim(),
  };
}

export function validateProposalAnalysisForm(
  values: ProposalAnalysisFormValues,
  optionContexts: readonly ProposalAnalysisOptionContext[],
): ProposalAnalysisValidation {
  const errors: ProposalAnalysisFieldError[] = [];
  const revisionText = values.expectedRevision.trim();
  const expectedRevision = /^\d+$/.test(revisionText) ? Number(revisionText) : Number.NaN;
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision <= 0) {
    errors.push({ field: null, message: 'The proposal revision is invalid. Reload the poll and try again.' });
  }
  if (
    values.options.length !== optionContexts.length ||
    values.options.some((option, index) => option.key !== optionContexts[index]?.key)
  ) {
    errors.push({ field: null, message: 'The proposal options changed. Reload the poll before editing analysis.' });
  }

  const options = optionContexts.map((context, index) => {
    const value = values.options[index];
    if (!value) {
      return {
        key: context.key,
        estimatedTokens: null,
        estimatedDeveloperMinutes: null,
        risks: [],
      };
    }
    return {
      key: context.key,
      estimatedTokens: validateEstimate(value, index, 'token', errors),
      estimatedDeveloperMinutes: validateEstimate(value, index, 'developer', errors),
      risks: value.risks
        .split(/\r?\n/)
        .map((risk) => risk.trim())
        .filter(Boolean),
    };
  });
  const advisory = validateAdvisory(
    values.advisory,
    new Set(optionContexts.map((option) => option.key)),
    errors,
  );

  return errors.length > 0
    ? { ok: false, errors }
    : { ok: true, input: { expectedRevision, options, advisory } };
}

/** Selective transfer changes only analysis fields in the current unsaved editor. */
export function transferGeneratedAnalysis(
  current: ProposalAnalysisFormValues,
  edited: ProposalAnalysisFormValues,
  selectedKeys: readonly string[],
  useRecommendation: boolean,
  source: {
    proposalRevision: number;
    provenance: { projectSlug: string; proposalId: string; proposalRevision: number; optionKeys: string[] };
  },
  context: { projectSlug: string; proposalId: string; revision: number; options: readonly ProposalAnalysisOptionContext[] },
): { ok: true; values: ProposalAnalysisFormValues } | { ok: false; message: string } {
  const keys = context.options.map((option) => option.key);
  const sameKeys = (candidate: readonly string[]) => candidate.length === keys.length && candidate.every((key, index) => key === keys[index]);
  if (
    source.provenance.projectSlug !== context.projectSlug || source.provenance.proposalId !== context.proposalId ||
    source.proposalRevision !== context.revision || source.provenance.proposalRevision !== context.revision ||
    current.expectedRevision !== String(context.revision) || edited.expectedRevision !== String(context.revision) ||
    !sameKeys(source.provenance.optionKeys) || !sameKeys(current.options.map((option) => option.key)) ||
    !sameKeys(edited.options.map((option) => option.key)) || selectedKeys.some((key) => !keys.includes(key))
  ) {
    return { ok: false, message: 'The draft and editor must use the same saved proposal revision and options. Reload the poll before transferring.' };
  }
  const selected = new Set(selectedKeys);
  const values = {
    ...current,
    options: current.options.map((option, index) => selected.has(option.key) ? { ...edited.options[index]! } : { ...option }),
    advisory: { ...(useRecommendation ? edited.advisory : current.advisory) },
  };
  return { ok: true, values };
}
