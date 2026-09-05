/**
 * Conversion and validation for the proposal form (title, body, poll options,
 * saved recommendation, vote-weight policy).
 *
 * Pure and dependency-free at runtime so the client form and the server action
 * share one vocabulary of field names, values and messages. The rules mirror
 * `normalizeProposalPoll` in packages/domain so ordinary mistakes are reported
 * next to the field before the server sees them. The server stays authoritative:
 * anything it still rejects is shown as a recoverable error with the input kept.
 */
import type {
  PollAdvisoryInput,
  PollOptionInput,
  PollTokenEstimate,
  PollWeightPolicyInput,
  ProjectRole,
  ProposalPollInput,
} from '@multiplayer/domain';

/** Every project role, in the order the weighting form lists them. A missing role is a type error. */
const ROLE_PRESENCE: Record<ProjectRole, true> = {
  OWNER: true,
  ADMIN: true,
  MAINTAINER: true,
  REVIEWER: true,
  BUILDER: true,
  MEMBER: true,
  OBSERVER: true,
  SPONSOR: true,
};
export const POLICY_ROLES = Object.keys(ROLE_PRESENCE) as ProjectRole[];

export const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 8;
export const TITLE_MAX = 200;
export const DEFAULT_TENURE_UNIT_DAYS = 30;

export type PollKind = 'yes-no' | 'options';

export interface PollOptionFormValues {
  label: string;
  explanation: string;
  estimateMin: string;
  estimateMax: string;
  estimateBasis: string;
  estimateProvenance: string;
  developerMin: string;
  developerMax: string;
  developerBasis: string;
  developerProvenance: string;
  /** One risk per line. */
  risks: string;
}

export interface PollAdvisoryFormValues {
  /** Index of the recommended option row, as a string, or '' for none. */
  recommendedOption: string;
  explanation: string;
  source: string;
  model: string;
  provenance: string;
}

export interface PollPolicyFormValues {
  roleWeights: Record<ProjectRole, string>;
  roleWeightCap: string;
  tenureUnitDays: string;
  tenureWeightPerUnit: string;
  tenureWeightCap: string;
  totalWeightCap: string;
}

export interface ProposalFormValues {
  title: string;
  body: string;
  pollKind: PollKind;
  options: PollOptionFormValues[];
  advisory: PollAdvisoryFormValues;
  policy: PollPolicyFormValues;
}

export interface FieldError {
  /** The form field name (see the field helpers below); `fieldId` turns it into an element id. */
  field: string;
  message: string;
}

/** State returned by the create action to `useActionState`. Serializable on purpose. */
export type ProposalFormState =
  | { status: 'idle' }
  | { status: 'invalid'; errors: FieldError[]; values: ProposalFormValues }
  | { status: 'rejected' | 'transport'; message: string; values: ProposalFormValues };

export interface ValidatedProposal {
  title: string;
  body: string;
  poll: ProposalPollInput;
}

export type ProposalValidation =
  { ok: true; input: ValidatedProposal } | { ok: false; errors: FieldError[] };

/* Field names ------------------------------------------------------------ */

export function optionField(index: number, name: keyof PollOptionFormValues): string {
  return `option-${index}-${name}`;
}

export function advisoryField(name: keyof PollAdvisoryFormValues): string {
  return `advisory-${name}`;
}

export function policyField(name: Exclude<keyof PollPolicyFormValues, 'roleWeights'>): string {
  return `policy-${name}`;
}

export function roleWeightField(role: ProjectRole): string {
  return `policy-role-${role}`;
}

export function fieldId(field: string): string {
  return `f-${field}`;
}

/* Empty values ----------------------------------------------------------- */

export function emptyOption(): PollOptionFormValues {
  return {
    label: '',
    explanation: '',
    estimateMin: '',
    estimateMax: '',
    estimateBasis: '',
    estimateProvenance: '',
    developerMin: '',
    developerMax: '',
    developerBasis: '',
    developerProvenance: '',
    risks: '',
  };
}

export function emptyPolicy(): PollPolicyFormValues {
  const roleWeights = {} as Record<ProjectRole, string>;
  for (const role of POLICY_ROLES) roleWeights[role] = '';
  return {
    roleWeights,
    roleWeightCap: '',
    tenureUnitDays: '',
    tenureWeightPerUnit: '',
    tenureWeightCap: '',
    totalWeightCap: '',
  };
}

export function emptyProposalFormValues(): ProposalFormValues {
  return {
    title: '',
    body: '',
    pollKind: 'yes-no',
    options: [emptyOption(), emptyOption()],
    advisory: { recommendedOption: '', explanation: '', source: '', model: '', provenance: '' },
    policy: emptyPolicy(),
  };
}

/* Reading a submission ---------------------------------------------------- */

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
}

/** Raw strings exactly as typed, so a failed submission can be shown back unchanged. */
export function readProposalFormValues(formData: FormData): ProposalFormValues {
  const options: PollOptionFormValues[] = [];
  for (let index = 0; index < MAX_OPTIONS * 4; index += 1) {
    if (!formData.has(optionField(index, 'label'))) break;
    options.push({
      label: text(formData, optionField(index, 'label')),
      explanation: text(formData, optionField(index, 'explanation')),
      estimateMin: text(formData, optionField(index, 'estimateMin')),
      estimateMax: text(formData, optionField(index, 'estimateMax')),
      estimateBasis: text(formData, optionField(index, 'estimateBasis')),
      estimateProvenance: text(formData, optionField(index, 'estimateProvenance')),
      developerMin: text(formData, optionField(index, 'developerMin')),
      developerMax: text(formData, optionField(index, 'developerMax')),
      developerBasis: text(formData, optionField(index, 'developerBasis')),
      developerProvenance: text(formData, optionField(index, 'developerProvenance')),
      risks: text(formData, optionField(index, 'risks')),
    });
  }
  while (options.length < MIN_OPTIONS) options.push(emptyOption());
  const policy = emptyPolicy();
  for (const role of POLICY_ROLES) policy.roleWeights[role] = text(formData, roleWeightField(role));
  policy.roleWeightCap = text(formData, policyField('roleWeightCap'));
  policy.tenureUnitDays = text(formData, policyField('tenureUnitDays'));
  policy.tenureWeightPerUnit = text(formData, policyField('tenureWeightPerUnit'));
  policy.tenureWeightCap = text(formData, policyField('tenureWeightCap'));
  policy.totalWeightCap = text(formData, policyField('totalWeightCap'));
  return {
    title: text(formData, 'title'),
    body: text(formData, 'body'),
    pollKind: text(formData, 'pollKind') === 'options' ? 'options' : 'yes-no',
    options,
    advisory: {
      recommendedOption: text(formData, advisoryField('recommendedOption')),
      explanation: text(formData, advisoryField('explanation')),
      source: text(formData, advisoryField('source')),
      model: text(formData, advisoryField('model')),
      provenance: text(formData, advisoryField('provenance')),
    },
    policy,
  };
}

/* Conversion helpers ------------------------------------------------------ */

/**
 * Stable option key derived from the label: lowercase ASCII, dashes between
 * words, never starting with a dash, unique among `taken`. Keys identify ballots
 * on the server and cannot change after creation.
 */
export function optionKeyFromLabel(label: string, taken: ReadonlySet<string>): string {
  let base = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '');
  if (!/^[a-z0-9]/.test(base)) base = base ? `option-${base}` : 'option';
  let key = base;
  let suffix = 2;
  while (taken.has(key)) {
    key = `${base}-${suffix}`;
    suffix += 1;
  }
  return key;
}

export function humanRole(role: ProjectRole): string {
  return role.charAt(0) + role.slice(1).toLowerCase();
}

export function isBlankOption(option: PollOptionFormValues): boolean {
  return Object.values(option).every((value) => value.trim().length === 0);
}

export function splitRisks(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-*•]\s*/, '').trim())
    .filter((line) => line.length > 0);
}

function parseInteger(
  raw: string,
  field: string,
  label: string,
  errors: FieldError[],
  min = 0,
): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const cleaned = trimmed.replace(/[,\s_]/g, '');
  if (!/^\d+$/.test(cleaned)) {
    errors.push({ field, message: `${label} must be a whole number.` });
    return undefined;
  }
  const value = Number(cleaned);
  if (!Number.isSafeInteger(value)) {
    errors.push({ field, message: `${label} is too large.` });
    return undefined;
  }
  if (value < min) {
    errors.push({ field, message: `${label} must be at least ${min}.` });
    return undefined;
  }
  return value;
}

function validateEstimate(
  option: PollOptionFormValues,
  index: number,
  errors: FieldError[],
): PollTokenEstimate | null {
  const basis = option.estimateBasis.trim();
  const provenance = option.estimateProvenance.trim();
  const minRaw = option.estimateMin.trim();
  const maxRaw = option.estimateMax.trim();
  if (!basis && !provenance && !minRaw && !maxRaw) return null;
  const before = errors.length;
  const min = parseInteger(minRaw, optionField(index, 'estimateMin'), 'The low estimate', errors);
  const max = parseInteger(maxRaw, optionField(index, 'estimateMax'), 'The high estimate', errors);
  if (!minRaw)
    errors.push({
      field: optionField(index, 'estimateMin'),
      message: 'Enter the low end of the token range.',
    });
  if (!maxRaw)
    errors.push({
      field: optionField(index, 'estimateMax'),
      message: 'Enter the high end of the token range.',
    });
  if (min !== undefined && max !== undefined && min > max) {
    errors.push({
      field: optionField(index, 'estimateMax'),
      message: 'The high end must be at least the low end.',
    });
  }
  if (!basis) {
    errors.push({
      field: optionField(index, 'estimateBasis'),
      message: 'Say how the estimate was made.',
    });
  }
  if (!provenance) {
    errors.push({
      field: optionField(index, 'estimateProvenance'),
      message: 'Say where the estimate comes from.',
    });
  }
  if (errors.length > before || min === undefined || max === undefined) return null;
  return { min, max, basis, provenance };
}

function validateDeveloperEstimate(
  option: PollOptionFormValues,
  index: number,
  errors: FieldError[],
): PollTokenEstimate | null {
  const minRaw = option.developerMin.trim();
  const maxRaw = option.developerMax.trim();
  const basis = option.developerBasis.trim();
  const provenance = option.developerProvenance.trim();
  if (!minRaw && !maxRaw && !basis && !provenance) return null;
  const before = errors.length;
  const min = parseInteger(
    minRaw,
    optionField(index, 'developerMin'),
    'The low effort estimate',
    errors,
  );
  const max = parseInteger(
    maxRaw,
    optionField(index, 'developerMax'),
    'The high effort estimate',
    errors,
  );
  if (!minRaw)
    errors.push({
      field: optionField(index, 'developerMin'),
      message: 'Enter the low end in person-minutes.',
    });
  if (!maxRaw)
    errors.push({
      field: optionField(index, 'developerMax'),
      message: 'Enter the high end in person-minutes.',
    });
  if (min !== undefined && max !== undefined && min > max)
    errors.push({
      field: optionField(index, 'developerMax'),
      message: 'The high end must be at least the low end.',
    });
  if (!basis)
    errors.push({
      field: optionField(index, 'developerBasis'),
      message: 'Say how the effort was estimated.',
    });
  if (!provenance)
    errors.push({
      field: optionField(index, 'developerProvenance'),
      message: 'Say where the effort estimate comes from.',
    });
  if (errors.length > before || min === undefined || max === undefined) return null;
  return { min, max, basis, provenance };
}

export function formatDeveloperRange(min: number, max: number): string {
  const hours = min % 60 === 0 && max % 60 === 0 && max > 0;
  const low = hours ? min / 60 : min;
  const high = hours ? max / 60 : max;
  const unit = hours ? 'person-hour' : 'person-minute';
  const values =
    low === high
      ? low.toLocaleString('en-US')
      : `${low.toLocaleString('en-US')} to ${high.toLocaleString('en-US')}`;
  return `${values} ${unit}${low === high && high === 1 ? '' : 's'}`;
}

function validateAdvisory(
  values: PollAdvisoryFormValues,
  keysByRow: ReadonlyArray<string | undefined>,
  errors: FieldError[],
): PollAdvisoryInput | null {
  const recommended = values.recommendedOption.trim();
  const explanation = values.explanation.trim();
  const source = values.source.trim();
  const model = values.model.trim();
  const provenance = values.provenance.trim();
  if (!recommended && !explanation && !source && !model && !provenance) return null;
  const before = errors.length;
  let recommendedOptionKey: string | undefined;
  if (!recommended) {
    errors.push({
      field: advisoryField('recommendedOption'),
      message: 'Choose which option the recommendation favours.',
    });
  } else {
    const index = /^\d+$/.test(recommended) ? Number(recommended) : -1;
    recommendedOptionKey = index >= 0 ? keysByRow[index] : undefined;
    if (!recommendedOptionKey) {
      errors.push({
        field: advisoryField('recommendedOption'),
        message: 'The recommended option is empty or was removed. Choose again.',
      });
    }
  }
  if (!explanation)
    errors.push({
      field: advisoryField('explanation'),
      message: 'Summarise the reasoning behind the recommendation.',
    });
  if (!source)
    errors.push({
      field: advisoryField('source'),
      message: 'Say who or what produced the recommendation.',
    });
  if (!model)
    errors.push({ field: advisoryField('model'), message: 'Name the model or method used.' });
  if (!provenance)
    errors.push({
      field: advisoryField('provenance'),
      message: 'Say where the full analysis can be found.',
    });
  if (errors.length > before || !recommendedOptionKey) return null;
  return { recommendedOptionKey, explanation, source, model, provenance };
}

function validatePolicy(values: PollPolicyFormValues, errors: FieldError[]): PollWeightPolicyInput {
  const policy: PollWeightPolicyInput = {};
  const roleWeights: Partial<Record<ProjectRole, number>> = {};
  for (const role of POLICY_ROLES) {
    const weight = parseInteger(
      values.roleWeights[role],
      roleWeightField(role),
      `The ${humanRole(role)} addition`,
      errors,
    );
    if (weight !== undefined && weight > 0) roleWeights[role] = weight;
  }
  if (Object.keys(roleWeights).length > 0) policy.roleWeights = roleWeights;
  const roleWeightCap = parseInteger(
    values.roleWeightCap,
    policyField('roleWeightCap'),
    'The role cap',
    errors,
  );
  if (roleWeightCap !== undefined) policy.roleWeightCap = roleWeightCap;
  const tenureUnitDays = parseInteger(
    values.tenureUnitDays,
    policyField('tenureUnitDays'),
    'The tenure period',
    errors,
    1,
  );
  if (tenureUnitDays !== undefined) policy.tenureUnitDays = tenureUnitDays;
  const tenureWeightPerUnit = parseInteger(
    values.tenureWeightPerUnit,
    policyField('tenureWeightPerUnit'),
    'The tenure addition',
    errors,
  );
  if (tenureWeightPerUnit !== undefined) policy.tenureWeightPerUnit = tenureWeightPerUnit;
  const tenureWeightCap = parseInteger(
    values.tenureWeightCap,
    policyField('tenureWeightCap'),
    'The tenure cap',
    errors,
  );
  if (tenureWeightCap !== undefined) policy.tenureWeightCap = tenureWeightCap;
  if ((tenureWeightPerUnit ?? 0) > 0 && tenureWeightCap === undefined) {
    errors.push({
      field: policyField('tenureWeightCap'),
      message: 'Set a cap for tenure additions.',
    });
  }
  if ((tenureWeightPerUnit ?? 0) > 0 && tenureWeightCap === 0) {
    errors.push({
      field: policyField('tenureWeightCap'),
      message: 'A cap of 0 disables tenure additions. Raise it, or clear the per-period addition.',
    });
  }
  if ((tenureWeightCap ?? 0) > 0 && (tenureWeightPerUnit ?? 0) === 0) {
    errors.push({
      field: policyField('tenureWeightPerUnit'),
      message: 'Set how much each period adds, or clear the tenure cap.',
    });
  }
  const totalWeightCap = parseInteger(
    values.totalWeightCap,
    policyField('totalWeightCap'),
    'The total cap',
    errors,
    1,
  );
  if (totalWeightCap !== undefined) policy.totalWeightCap = totalWeightCap;
  return policy;
}

/** Policy input plus its field errors, for the form's live summary. */
export function policyFromForm(values: PollPolicyFormValues): {
  policy: PollWeightPolicyInput;
  errors: FieldError[];
} {
  const errors: FieldError[] = [];
  const policy = validatePolicy(values, errors);
  return { policy, errors };
}

/* Validation -------------------------------------------------------------- */

export function validateProposalForm(values: ProposalFormValues): ProposalValidation {
  const errors: FieldError[] = [];
  const title = values.title.trim();
  if (!title) errors.push({ field: 'title', message: 'Give the proposal a title.' });
  else if (title.length > TITLE_MAX) {
    errors.push({ field: 'title', message: `Keep the title to ${TITLE_MAX} characters.` });
  }
  const body = values.body.trim();
  const policy = validatePolicy(values.policy, errors);

  let options: PollOptionInput[] | undefined;
  let advisory: PollAdvisoryInput | null = null;
  if (values.pollKind === 'options') {
    const taken = new Set<string>();
    const keysByRow: Array<string | undefined> = [];
    const built: PollOptionInput[] = [];
    values.options.slice(0, MAX_OPTIONS).forEach((row, index) => {
      if (isBlankOption(row)) {
        keysByRow.push(undefined);
        return;
      }
      const label = row.label.trim();
      const explanation = row.explanation.trim();
      if (!label)
        errors.push({
          field: optionField(index, 'label'),
          message: `Give option ${index + 1} a short label.`,
        });
      if (!explanation) {
        errors.push({
          field: optionField(index, 'explanation'),
          message: `Explain option ${index + 1} in a sentence or two.`,
        });
      }
      const key = optionKeyFromLabel(label || `option-${index + 1}`, taken);
      taken.add(key);
      keysByRow.push(key);
      built.push({
        key,
        label,
        explanation,
        estimatedTokens: validateEstimate(row, index, errors),
        estimatedDeveloperMinutes: validateDeveloperEstimate(row, index, errors),
        risks: splitRisks(row.risks),
      });
    });
    if (built.length < MIN_OPTIONS) {
      const firstBlank = keysByRow.findIndex((key) => key === undefined);
      errors.push({
        field: optionField(firstBlank === -1 ? keysByRow.length : firstBlank, 'label'),
        message: 'A poll compares at least two options.',
      });
    }
    advisory = validateAdvisory(values.advisory, keysByRow, errors);
    options = built;
  }

  if (errors.length > 0) return { ok: false, errors };
  const poll: ProposalPollInput = {};
  if (options) poll.options = options;
  if (advisory) poll.advisory = advisory;
  if (Object.keys(policy).length > 0) poll.policy = policy;
  return { ok: true, input: { title, body, poll } };
}

/* Policy wording ---------------------------------------------------------- */

export interface PolicyPreview {
  roleWeights: Partial<Record<ProjectRole, number>>;
  roleWeightCap: number;
  tenureUnitDays: number;
  tenureWeightPerUnit: number;
  tenureWeightCap: number;
  totalWeightCap: number;
}

/** Applies the same defaults as the server's `normalizePollPolicy`, for the form's live summary. */
export function previewPolicy(input: PollWeightPolicyInput): PolicyPreview {
  const roleWeights = input.roleWeights ?? {};
  const largestRoleWeight = Math.max(
    0,
    ...Object.values(roleWeights).filter((value): value is number => typeof value === 'number'),
  );
  const roleWeightCap = input.roleWeightCap ?? largestRoleWeight;
  const tenureWeightPerUnit = input.tenureWeightPerUnit ?? 0;
  const tenureUnitDays =
    input.tenureUnitDays ?? (tenureWeightPerUnit > 0 ? DEFAULT_TENURE_UNIT_DAYS : 1);
  const tenureWeightCap = input.tenureWeightCap ?? 0;
  const totalWeightCap = input.totalWeightCap ?? 1 + roleWeightCap + tenureWeightCap;
  return {
    roleWeights,
    roleWeightCap,
    tenureUnitDays,
    tenureWeightPerUnit,
    tenureWeightCap,
    totalWeightCap,
  };
}

export function isEqualWeightPolicy(policy: PolicyPreview): boolean {
  const anyRole = POLICY_ROLES.some(
    (role) => (policy.roleWeights[role] ?? 0) > 0 && policy.roleWeightCap > 0,
  );
  const anyTenure = policy.tenureWeightPerUnit > 0 && policy.tenureWeightCap > 0;
  return !anyRole && !anyTenure;
}

/** Plain-English lines describing a weight policy. Works for saved policies and previews. */
export function policySentences(policy: PolicyPreview): string[] {
  const lines = ['Every eligible member starts at a base weight of 1.'];
  const roles = POLICY_ROLES.filter((role) => (policy.roleWeights[role] ?? 0) > 0);
  if (roles.length === 0 || policy.roleWeightCap === 0) {
    lines.push('No additions for project roles.');
  } else {
    const parts = roles.map(
      (role) =>
        `+${Math.min(policy.roleWeightCap, policy.roleWeights[role] ?? 0)} for ${humanRole(role)}`,
    );
    lines.push(`Role additions: ${parts.join(', ')}. A role adds at most ${policy.roleWeightCap}.`);
  }
  if (policy.tenureWeightPerUnit > 0 && policy.tenureWeightCap > 0) {
    const period = policy.tenureUnitDays === 1 ? 'day' : `${policy.tenureUnitDays} days`;
    lines.push(
      `Time on the project: +${policy.tenureWeightPerUnit} for every ${period} of membership, up to +${policy.tenureWeightCap}.`,
    );
  } else {
    lines.push('No additions for time on the project.');
  }
  lines.push('Contributed capacity: not counted. There is no measured contribution source yet.');
  lines.push(`No single ballot counts more than ${policy.totalWeightCap}.`);
  return lines;
}

/* Number wording ---------------------------------------------------------- */

const INTEGER = new Intl.NumberFormat('en');

export function formatInteger(value: number): string {
  return INTEGER.format(value);
}

/** "120,000 to 400,000 tokens"; a flat range reads as "120,000 tokens". */
export function formatTokenRange(min: number, max: number): string {
  if (min === max) return `${formatInteger(min)} tokens`;
  return `${formatInteger(min)} to ${formatInteger(max)} tokens`;
}

export function percentOf(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Math.round((part / whole) * 100);
}
