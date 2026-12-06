import {
  TASK_EFFORT_LEVELS,
  TASK_PLANNING_REQUIREMENTS_LIMITS as limits,
  type TaskModelRequirement,
} from '@multiplayer/server';

type Schema = Record<string, unknown>;
const object = (properties: Record<string, Schema>): Schema => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const nullable = (value: Schema): Schema => ({ anyOf: [value, { type: 'null' }] });
const text = (maxLength: number): Schema => ({ type: 'string', maxLength });
const list = (items: Schema, maxItems: number): Schema => ({ type: 'array', items, maxItems });
const effort: Schema = { type: 'string', enum: [...TASK_EFFORT_LEVELS] };
const choice = object({
  provider: { ...text(limits.providerCodepoints), minLength: 1 },
  model: { ...text(limits.modelCodepoints), minLength: 1 },
  effort,
});
const sha = { ...text(64), description: 'Empty draft text or a full 40- or 64-hex commit ID.' };
const url = {
  ...text(limits.urlCodepoints),
  description: 'Empty draft text or an absolute HTTPS URL without credentials, query or fragment.',
};

/** Discovery shape mirrors the server parser; that exact parser remains authoritative. */
export const taskPlanningRequirementsSchema: Schema = nullable(
  object({
    schemaVersion: { type: 'integer', const: 1 },
    repository: nullable(
      object({
        connectionId: text(limits.connectionIdCodepoints),
        baseBranch: nullable(text(limits.branchCodepoints)),
        baseSha: nullable(sha),
      }),
    ),
    models: nullable(
      object({
        recommended: nullable(choice),
        fallback: nullable(choice),
        allowed: { ...list(choice, limits.modelAlternatives), uniqueItems: true },
      }),
    ),
    deliverable: nullable(
      object({
        kind: text(limits.deliverableKindCodepoints),
        description: text(limits.deliverableDescriptionCodepoints),
      }),
    ),
    verification: nullable(
      object({
        automated: object({
          commands: list(text(limits.commandCodepoints), limits.commands),
          notApplicableReason: nullable(text(limits.notApplicableReasonCodepoints)),
        }),
        manual: object({
          steps: list(text(limits.manualStepCodepoints), limits.manualSteps),
          evidence: list(text(limits.manualEvidenceCodepoints), limits.manualEvidenceItems),
          notApplicableReason: nullable(text(limits.notApplicableReasonCodepoints)),
        }),
      }),
    ),
    acceptanceWorkflow: list(text(limits.manualStepCodepoints), limits.manualSteps),
    requiredSkills: list(
      object({
        name: text(limits.skillNameCodepoints),
        repositoryUrl: url,
        commitSha: sha,
        path: text(limits.skillPathCodepoints),
        downloadUrl: url,
      }),
      limits.skills,
    ),
  }),
);

export const taskModelRequirementSchema: Schema = nullable(
  object({
    allowed: {
      ...list(
        object({
          provider: { ...text(limits.providerCodepoints), minLength: 1 },
          model: { ...text(limits.modelCodepoints), minLength: 1 },
          minEffort: nullable(effort),
        }),
        limits.modelAlternatives,
      ),
      minItems: 1,
    },
    note: nullable(text(280)),
  }),
);

/** No hidden fields; normalization and comparison belong to the existing AppContract setter. */
export function parseMcpTaskModelRequirement(value: unknown): TaskModelRequirement | null {
  if (value === null) return null;
  const exact = (input: unknown, keys: string[]): Record<string, unknown> => {
    if (
      !input ||
      typeof input !== 'object' ||
      Array.isArray(input) ||
      Object.keys(input).length !== keys.length ||
      keys.some((key) => !Object.prototype.hasOwnProperty.call(input, key))
    ) {
      throw new Error('Model requirement has invalid fields');
    }
    return input as Record<string, unknown>;
  };
  const bounded = (input: unknown, max: number): string => {
    if (typeof input !== 'string' || !input.trim() || input.trim().length > max) {
      throw new Error('Model provider or name is invalid');
    }
    return input;
  };
  const row = exact(value, ['allowed', 'note']);
  if (
    !Array.isArray(row.allowed) ||
    row.allowed.length < 1 ||
    row.allowed.length > limits.modelAlternatives
  ) {
    throw new Error('Model requirement must contain 1–8 options');
  }
  if (row.note !== null && (typeof row.note !== 'string' || row.note.trim().length > 280)) {
    throw new Error('Model requirement note must contain at most 280 characters, or null');
  }
  return {
    allowed: row.allowed.map((input) => {
      const option = exact(input, ['provider', 'model', 'minEffort']);
      if (
        option.minEffort !== null &&
        !TASK_EFFORT_LEVELS.includes(option.minEffort as (typeof TASK_EFFORT_LEVELS)[number])
      ) {
        throw new Error('Model minimum effort is invalid');
      }
      return {
        provider: bounded(option.provider, limits.providerCodepoints),
        model: bounded(option.model, limits.modelCodepoints),
        minEffort: option.minEffort as TaskModelRequirement['allowed'][number]['minEffort'],
      };
    }),
    note: row.note as string | null,
  };
}
