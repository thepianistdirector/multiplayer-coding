import { describe, expect, it } from 'vitest';
import {
  parseTaskPlanningRequirements,
  taskPlanningCompleteness,
  TASK_PLANNING_REQUIREMENTS_LIMITS,
  type TaskPlanningRequirements,
  type TaskPlanningCompletenessContext,
} from '../src/task-planning-requirements.js';

const pin = 'a'.repeat(40);
const alternate = 'b'.repeat(40);
function draft(): TaskPlanningRequirements {
  return {
    schemaVersion: 1,
    repository: { connectionId: 'repo_connection', baseBranch: 'main', baseSha: pin },
    models: {
      recommended: { provider: 'provider-a', model: 'model-a', effort: 'high' },
      fallback: { provider: 'provider-b', model: 'model-b', effort: 'medium' },
      allowed: [
        { provider: 'provider-a', model: 'model-a', effort: 'high' },
        { provider: 'provider-b', model: 'model-b', effort: 'medium' },
      ],
    },
    deliverable: {
      kind: 'reviewed_document',
      description: 'A revised help page with recorded manual checks.',
    },
    verification: {
      automated: {
        commands: [],
        notApplicableReason: 'Copy-only review has no automated check in this repository.',
      },
      manual: {
        steps: [
          'Open the help page at 320 px. Confirm the sign-in instructions fit without horizontal scrolling.',
        ],
        evidence: ['Attach the page screenshot and record the browser and width.'],
        notApplicableReason: null,
      },
    },
    acceptanceWorkflow: [
      'Contributor maps each criterion to evidence.',
      'Maintainer reproduces the checks and records acceptance or changes.',
    ],
    requiredSkills: [
      {
        name: 'Documentation review',
        repositoryUrl: 'https://github.com/example/public-skills',
        commitSha: pin,
        path: 'docs-review/SKILL.md',
        downloadUrl: `https://raw.githubusercontent.com/example/public-skills/${pin}/docs-review/SKILL.md`,
      },
    ],
  };
}
function context(input = draft()): TaskPlanningCompletenessContext {
  return {
    projectId: 'project',
    fields: {
      title: 'Revise the help page',
      goal: 'Explain sign-in',
      body: 'Maintain the saved instructions.',
      acceptanceCriteria: ['Sign-in instructions are readable at 320 px'],
      repositoryId: 'repo_connection',
      baseSha: pin,
      allowedPaths: ['docs/**'],
      prohibitedPaths: [],
      requiredCommands: [],
      networkPolicy: 'none',
      secretScope: [],
      maxExecutionPermissions: [],
      expectedArtifactType: 'reviewed_document',
    },
    modelRequirement: {
      allowed: [
        { provider: 'provider-a', model: 'model-a', minEffort: 'medium' },
        { provider: 'provider-b', model: 'model-b', minEffort: 'medium' },
      ],
      note: 'Owner-authored recommendation, not observed execution.',
    },
    sourceEvidence: {
      repository: {
        projectId: 'project',
        connectionId: 'repo_connection',
        repositoryUrl: 'https://github.com/example/public-project',
        visibility: 'PUBLIC',
        baseBranch: 'main',
        baseSha: pin,
        observedAt: 1,
      },
      skills: input.requiredSkills.map(({ name: _name, ...skill }) => ({
        ...skill,
        observedAt: 2,
      })),
    },
  };
}
const incomplete = (input: TaskPlanningRequirements | null, ctx = context()) =>
  taskPlanningCompleteness(input, ctx).issues.map((issue) => `${issue.path}:${issue.code}`);

function explicitNone() {
  const input = draft();
  const primary = { provider: 'openai', model: 'gpt-6-astra', effort: 'high' as const };
  input.models = { recommended: primary, fallback: null, allowed: [primary] };
  input.requiredSkills = [];
  const ctx = context(input);
  ctx.modelRequirement = {
    allowed: [{ provider: primary.provider, model: primary.model, minEffort: primary.effort }],
    note: 'Astra only; no fallback or mandatory skills.',
  };
  return { input, ctx };
}

describe('ordinary task planning requirements', () => {
  it('accepts null and structurally incomplete drafts without defaults or inventing complete readiness', () => {
    expect(parseTaskPlanningRequirements(null)).toBeNull();
    const empty = {
      schemaVersion: 1 as const,
      repository: null,
      models: null,
      deliverable: null,
      verification: null,
      acceptanceWorkflow: [],
      requiredSkills: [],
    };
    expect(parseTaskPlanningRequirements(empty)).toEqual(empty);
    expect(taskPlanningCompleteness(empty, context())).toMatchObject({
      status: 'INCOMPLETE',
      issues: expect.arrayContaining([
        expect.objectContaining({ path: 'repository' }),
        expect.objectContaining({ path: 'models.allowed' }),
        expect.objectContaining({ path: 'models.recommended' }),
      ]),
    });
    expect(incomplete(null)).toContain('planningRequirements:MISSING');
    expect(empty).toEqual({
      schemaVersion: 1,
      repository: null,
      models: null,
      deliverable: null,
      verification: null,
      acceptanceWorkflow: [],
      requiredSkills: [],
    });
  });
  it('accepts an explicit single-model policy with no fallback or mandatory skills unchanged', () => {
    const { input, ctx } = explicitNone();
    const before = structuredClone({ input, ctx });
    expect(parseTaskPlanningRequirements(JSON.parse(JSON.stringify(input)))).toEqual(input);
    expect(taskPlanningCompleteness(input, ctx)).toEqual({ status: 'COMPLETE', issues: [] });
    expect({ input, ctx }).toEqual(before);
  });
  it('keeps absent models, recommendations, allowed choices and model requirements incomplete', () => {
    const { input, ctx } = explicitNone();
    input.models = null;
    expect(incomplete(input, ctx)).toEqual(['models.allowed:MISSING', 'models.recommended:MISSING']);
    input.models = { recommended: null, fallback: null, allowed: [] };
    expect(incomplete(input, ctx)).toEqual(expect.arrayContaining([
      'models.allowed:MISSING', 'models.recommended:MISSING',
    ]));
    const valid = explicitNone();
    valid.ctx.modelRequirement = null;
    expect(incomplete(valid.input, valid.ctx)).toEqual(['modelRequirement:MISSING']);
  });
  it('keeps repository and every listed skill observation mandatory with an explicit absent fallback', () => {
    const { input, ctx } = explicitNone();
    ctx.sourceEvidence!.repository = null;
    expect(incomplete(input, ctx)).toEqual(['repository:NOT_OBSERVED']);
    input.requiredSkills = draft().requiredSkills;
    expect(incomplete(input, ctx)).toEqual([
      'repository:NOT_OBSERVED', 'requiredSkills[0]:NOT_OBSERVED',
    ]);
  });
  it('still rejects the recommended model as its own specified fallback', () => {
    const { input, ctx } = explicitNone();
    input.models!.fallback = input.models!.recommended;
    expect(incomplete(input, ctx)).toEqual(['models.fallback:SAME_MODEL']);
  });
  it.each([
    (input: TaskPlanningRequirements) => Reflect.deleteProperty(input.models!, 'fallback'),
    (input: TaskPlanningRequirements) => Object.assign(input.models!, { fallback: 'none' }),
    (input: TaskPlanningRequirements) => Object.assign(input.models!, { fallbackReason: 'None' }),
    (input: TaskPlanningRequirements) => Reflect.deleteProperty(input, 'requiredSkills'),
    (input: TaskPlanningRequirements) => Object.assign(input, { requiredSkills: null }),
  ])('does not interpret malformed or omitted fields as an explicit none choice %#', (mutate) => {
    const { input } = explicitNone();
    mutate(input);
    expect(() => parseTaskPlanningRequirements(input)).toThrowError(
      expect.objectContaining({ code: 'INVALID_INPUT' }),
    );
  });
  it('preserves text, array order, null and caller objects exactly while returning an independent parsed value', () => {
    const input = draft();
    input.deliverable!.description = '  Original 🧭 wording.\r\nDo not trim.  ';
    input.verification!.manual.steps.push(' Second step ');
    const before = structuredClone(input);
    const parsed = parseTaskPlanningRequirements(input)!;
    expect(parsed).toEqual(before);
    expect(input).toEqual(before);
    parsed.verification!.manual.steps.reverse();
    expect(input).toEqual(before);
  });
  it.each([
    (value: TaskPlanningRequirements) => {
      Object.assign(value, { observedAt: 123 });
    },
    (value: TaskPlanningRequirements) => {
      Object.assign(value.repository!, { provenance: 'PUBLIC_SOURCE_OBSERVED' });
    },
    (value: TaskPlanningRequirements) => {
      Object.assign(value.repository!, { repositoryUrl: 'https://example.test' });
    },
    (value: TaskPlanningRequirements) => {
      Object.assign(value.requiredSkills[0]!, { availability: 'PUBLIC_DOWNLOAD_OBSERVED' });
    },
    (value: TaskPlanningRequirements) => {
      Object.assign(value.requiredSkills[0]!, { checkedAt: 1 });
    },
    (value: TaskPlanningRequirements) => {
      Reflect.deleteProperty(value.verification!.manual, 'evidence');
    },
    (value: TaskPlanningRequirements) => {
      Object.assign(value, { schemaVersion: 2 });
    },
  ])('rejects unknown/server observation fields or incomplete structural shapes %#', (mutate) => {
    const input = draft();
    mutate(input);
    expect(() => parseTaskPlanningRequirements(input)).toThrowError(
      expect.objectContaining({ code: 'INVALID_INPUT' }),
    );
  });
  it('requires exact recommendation/fallback membership and distinct alternatives', () => {
    const input = draft();
    input.models!.recommended!.effort = 'medium';
    expect(() => parseTaskPlanningRequirements(input)).toThrow('models.recommended');
    input.models!.recommended!.effort = 'high';
    input.models!.allowed.push({ ...input.models!.allowed[0]! });
    expect(() => parseTaskPlanningRequirements(input)).toThrow('choices must be distinct');
    input.models!.allowed.pop();
    input.models!.fallback!.model = 'not-in-list';
    expect(() => parseTaskPlanningRequirements(input)).toThrow('models.fallback');
  });
  it('supports ordinary non-Astra/Fable models and existing effort vocabulary without account availability claims', () => {
    const input = draft();
    input.models!.recommended!.effort = 'max';
    input.models!.allowed[0]!.effort = 'max';
    expect(parseTaskPlanningRequirements(input)).toEqual(input);
    expect(taskPlanningCompleteness(input, context(input))).toEqual({
      status: 'COMPLETE',
      issues: [],
    });
  });
  it('accepts a real manual QA workflow without fabricating automated commands', () => {
    const input = draft();
    const ctx = context(input);
    expect(taskPlanningCompleteness(input, ctx)).toEqual({ status: 'COMPLETE', issues: [] });
    expect(input.verification!.automated.commands).toEqual([]);
    expect(ctx.fields.requiredCommands).toEqual([]);
    input.verification!.automated.notApplicableReason = null;
    expect(incomplete(input, ctx)).toContain('verification.automated:MISSING');
    input.verification!.automated.notApplicableReason = 'Not applicable';
    input.verification!.manual.evidence = [];
    expect(incomplete(input, ctx)).toContain('verification.manual.evidence:MISSING');
  });
  it('compares hexadecimal source pins case-insensitively without rewriting saved values', () => {
    const input = draft();
    const ctx = context(input);
    input.repository!.baseSha = pin.toUpperCase();
    ctx.fields.baseSha = pin.toUpperCase();
    input.requiredSkills[0]!.commitSha = pin.toUpperCase();
    expect(taskPlanningCompleteness(input, ctx)).toEqual({ status: 'COMPLETE', issues: [] });
    expect(parseTaskPlanningRequirements(input)!.repository!.baseSha).toBe(pin.toUpperCase());
  });
  it('rejects contradictory or absent check descriptions and preserves saved command order', () => {
    const input = draft();
    const ctx = context(input);
    input.verification!.automated.commands = ['check docs', 'check links'];
    ctx.fields.requiredCommands = ['check links', 'check docs'];
    expect(incomplete(input, ctx)).toContain('verification.automated.commands:MISMATCH');
    expect(incomplete(input, ctx)).toContain('verification:CONTRADICTORY');
    input.verification!.automated.commands = [];
    ctx.fields.requiredCommands = [];
    input.verification!.manual.steps = [];
    input.verification!.manual.notApplicableReason = 'Not applicable';
    expect(incomplete(input, ctx)).toContain('verification:NO_CHECKS');
  });
  it('never turns supplied URLs or pins into observed public source facts', () => {
    const input = draft();
    const ctx = context(input);
    delete ctx.sourceEvidence;
    expect(incomplete(input, ctx)).toEqual([
      'repository:NOT_OBSERVED',
      'requiredSkills[0]:NOT_OBSERVED',
    ]);
    expect(input).not.toHaveProperty('provenance');
    expect(input.requiredSkills[0]).not.toHaveProperty('availability');
  });
  it.each([
    'projectId',
    'connectionId',
    'baseBranch',
    'baseSha',
    'visibility',
    'observedAt',
  ] as const)('requires repository evidence matching the exact selected baseline: %s', (key) => {
    const input = draft();
    const ctx = context(input);
    const evidence = ctx.sourceEvidence!.repository!;
    if (key === 'observedAt') evidence.observedAt = Number.NaN;
    else Object.assign(evidence, { [key]: key === 'baseSha' ? alternate : 'different' });
    expect(incomplete(input, ctx)).toContain('repository:NOT_OBSERVED');
  });
  it.each(['repositoryUrl', 'commitSha', 'path', 'downloadUrl', 'observedAt'] as const)(
    'requires exact public skill download evidence: %s',
    (key) => {
      const input = draft();
      const ctx = context(input);
      Object.assign(ctx.sourceEvidence!.skills[0]!, {
        [key]: key === 'observedAt' ? -1 : 'different',
      });
      expect(incomplete(input, ctx)).toContain('requiredSkills[0]:NOT_OBSERVED');
    },
  );
  it('reports saved repository, deliverable and legacy minimum model mismatches without rewriting them', () => {
    const input = draft();
    const ctx = context(input);
    ctx.fields.repositoryId = 'other';
    ctx.fields.expectedArtifactType = 'draft_pull_request';
    ctx.modelRequirement!.allowed[1]!.minEffort = 'high';
    const before = structuredClone({ input, ctx });
    expect(incomplete(input, ctx)).toEqual(
      expect.arrayContaining([
        'repository:MISMATCH',
        'deliverable.kind:MISMATCH',
        'models.allowed[1]:MISMATCH',
      ]),
    );
    expect({ input, ctx }).toEqual(before);
    ctx.modelRequirement!.allowed.push({ provider: 'third', model: 'third', minEffort: null });
    expect(incomplete(input, ctx)).toContain('modelRequirement.allowed:MISMATCH');
  });
  it('does not call an effort change on the same model a reciprocal fallback', () => {
    const input = draft();
    input.models!.allowed.push({ ...input.models!.recommended!, effort: 'medium' });
    input.models!.fallback = { ...input.models!.recommended!, effort: 'medium' };
    expect(incomplete(input)).toContain('models.fallback:SAME_MODEL');
  });
  it.each(['short-sha', 'main', 'a'.repeat(41)])(
    'refuses ambiguous commit identifiers %s',
    (value) => {
      const input = draft();
      input.repository!.baseSha = value;
      expect(() => parseTaskPlanningRequirements(input)).toThrow('full 40- or 64-hex commit ID');
    },
  );
  it.each([
    'https://example.test/skill?token=temporary',
    'http://example.test/skill',
    'https://name:password@example.test/skill',
    'javascript:alert(1)',
  ])('rejects unusable public skill URL syntax %s', (value) => {
    const input = draft();
    input.requiredSkills[0]!.downloadUrl = value;
    expect(() => parseTaskPlanningRequirements(input)).toThrowError(
      expect.objectContaining({ code: 'INVALID_INPUT' }),
    );
  });
  it('bounds Unicode and aggregate bytes, rejecting malformed text and excessive arrays', () => {
    const input = draft();
    input.deliverable!.description = '🧭'.repeat(
      TASK_PLANNING_REQUIREMENTS_LIMITS.deliverableDescriptionCodepoints,
    );
    expect(parseTaskPlanningRequirements(input)).toEqual(input);
    input.deliverable!.description += 'a';
    expect(() => parseTaskPlanningRequirements(input)).toThrow('at most 4000');
    input.deliverable!.description = '\ud800';
    expect(() => parseTaskPlanningRequirements(input)).toThrow('unsupported text');
    input.deliverable!.description = '';
    input.verification!.manual.steps = Array.from({ length: 32 }, () => '🧭'.repeat(2000));
    expect(() => parseTaskPlanningRequirements(input)).toThrow('100000 UTF-8 bytes');
    input.verification!.manual.steps = Array.from({ length: 33 }, () => 'Step');
    expect(() => parseTaskPlanningRequirements(input)).toThrow('at most 32');
  });
  it('refuses duplicate pinned skill identities while preserving declared list order', () => {
    const input = draft();
    input.requiredSkills.push({
      ...input.requiredSkills[0]!,
      name: 'Same file under another name',
      commitSha: pin.toUpperCase(),
    });
    expect(() => parseTaskPlanningRequirements(input)).toThrow('same pinned skill');
  });
  it('rejects sparse arrays instead of treating missing manual steps as a completed workflow', () => {
    const input = draft();
    input.verification!.manual.steps = new Array<string>(1);
    expect(() => parseTaskPlanningRequirements(input)).toThrow('must be text');
    expect(() => taskPlanningCompleteness(input, context())).toThrow('must be text');
    input.verification!.manual.steps = ['Inspect the page'];
    input.models!.allowed = new Array(1);
    expect(() => parseTaskPlanningRequirements(input)).toThrow('must be an object');
    input.models = draft().models;
    input.requiredSkills = new Array(1);
    expect(() => parseTaskPlanningRequirements(input)).toThrow('must be an object');
  });
});
