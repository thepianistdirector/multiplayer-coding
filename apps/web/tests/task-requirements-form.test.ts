import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DomainError, type TaskRevisionFields } from '@multiplayer/domain';
import {
  TASK_EFFORT_LEVELS,
  TASK_PLANNING_REQUIREMENTS_LIMITS,
  parseTaskPlanningRequirements,
  taskPlanningCompleteness,
  type TaskModelRequirement,
  type TaskPlanningRequirements,
} from '@multiplayer/server';
import { saveRequirementsAction } from '../app/projects/[projectSlug]/quests/[taskId]/(work)/requirements/actions';
import {
  REQUIREMENT_EFFORTS,
  REQUIREMENT_SKILLS_MAX,
  buildRequirements,
  initialRequirementsValues,
  modelsFitControls,
  readRequirementsValues,
  requirementsMessage,
  type RequirementsFormValues,
} from '../lib/task-requirements-form';

const mocks = vi.hoisted(() => ({ getScopedTask: vi.fn(), setTaskPlanningRequirements: vi.fn(), persist: vi.fn(), revalidate: vi.fn() }));
vi.mock('../lib/actor', () => ({ requireActor: async () => ({ id: 'owner' }) }));
vi.mock('../lib/app-instance', () => ({ getApp: async () => mocks, saveApp: async () => mocks.persist() }));
vi.mock('next/cache', () => ({ revalidatePath: (value: string) => mocks.revalidate(value) }));
vi.mock('next/navigation', () => ({ redirect: (value: string) => { throw Object.assign(new Error(value), { digest: 'NEXT_REDIRECT' }); } }));

const sha = 'a'.repeat(40);
const fields: TaskRevisionFields = {
  title: 'Explain each check', goal: 'Say why a check failed', body: 'Body',
  acceptanceCriteria: ['Each failed check says how to fix it'],
  repositoryId: 'repo_1', baseSha: sha, allowedPaths: ['packages/server/**'], prohibitedPaths: [],
  requiredCommands: ['pnpm test', 'pnpm lint'], networkPolicy: 'restricted', secretScope: [],
  maxExecutionPermissions: ['workspace-write'], expectedArtifactType: 'pull_request',
};
const modelRequirement: TaskModelRequirement = {
  allowed: [
    { provider: 'anthropic', model: 'claude-opus-5-5', minEffort: 'high' },
    { provider: 'openai', model: 'gpt-6.2-astra', minEffort: null },
  ],
  note: null,
};
const saved: TaskPlanningRequirements = {
  schemaVersion: 1,
  repository: { connectionId: 'repo_1', baseBranch: 'main', baseSha: sha },
  models: {
    recommended: { provider: 'anthropic', model: 'claude-opus-5-5', effort: 'xhigh' },
    fallback: { provider: 'openai', model: 'gpt-6.2-astra', effort: 'medium' },
    allowed: [
      { provider: 'anthropic', model: 'claude-opus-5-5', effort: 'xhigh' },
      { provider: 'openai', model: 'gpt-6.2-astra', effort: 'medium' },
    ],
  },
  deliverable: { kind: 'pull_request', description: 'A pull request\nwith tests' },
  verification: {
    automated: { commands: ['pnpm test', 'pnpm lint'], notApplicableReason: null },
    manual: { steps: ['Open a failing PR\nand read the check'], evidence: ['Screenshot of the check'], notApplicableReason: null },
  },
  acceptanceWorkflow: ['Contributor links the check run', 'Maintainer merges'],
  requiredSkills: [{ name: 'review', repositoryUrl: 'https://github.com/example/skills', commitSha: 'b'.repeat(40), path: 'review/SKILL.md', downloadUrl: 'https://raw.githubusercontent.com/example/skills/x/review/SKILL.md' }],
};

function formData(values: RequirementsFormValues, extra: [string, string][] = []): FormData {
  const data = new FormData();
  data.set('slug', 'tanduna'); data.set('taskId', 'tsk_1');
  for (const key of ['expectedRevision', 'modelsShown', 'modelsTouched', 'baseBranch', 'recommended', 'fallback', 'deliverableDescription', 'automatedNotApplicable', 'manualNotApplicable'] as const) data.set(key, values[key]);
  for (const effort of values.efforts) data.append('effort', effort);
  for (const key of ['manualSteps', 'manualEvidence', 'acceptanceWorkflow'] as const) for (const item of values[key]) data.append(key, item);
  for (const skill of values.skills) for (const [key, value] of Object.entries(skill)) data.append(`skill.${key}`, value);
  for (const [key, value] of extra) data.append(key, value);
  return data;
}
const initial = () => initialRequirementsValues(3, saved, modelRequirement);
const idle = { status: 'idle' } as const;

describe('planning requirements form values', () => {
  it('keeps its copies of the server constants equal to them', () => {
    expect(REQUIREMENT_EFFORTS).toEqual(TASK_EFFORT_LEVELS);
    expect(REQUIREMENT_SKILLS_MAX).toBe(TASK_PLANNING_REQUIREMENTS_LIMITS.skills);
  });

  it('round-trips saved requirements unchanged through the form', () => {
    const built = buildRequirements(readRequirementsValues(formData(initial())), { fields, modelRequirement, planningRequirements: saved });
    expect(built).toEqual({ ok: true, expectedRevision: 3, requirements: saved });
    expect(parseTaskPlanningRequirements(built.ok ? built.requirements : null)).toEqual(saved);
  });

  it('copies repository, base commit, deliverable kind and commands from the saved quest, never from the form', () => {
    const data = formData(initial(), [['connectionId', 'repo_evil'], ['baseSha', 'c'.repeat(40)], ['kind', 'artifact'], ['commands', 'rm -rf /']]);
    const built = buildRequirements(readRequirementsValues(data), { fields, modelRequirement, planningRequirements: saved });
    if (!built.ok) throw new Error(built.message);
    expect(built.requirements.repository).toEqual({ connectionId: 'repo_1', baseBranch: 'main', baseSha: sha });
    expect(built.requirements.deliverable?.kind).toBe('pull_request');
    expect(built.requirements.verification?.automated.commands).toEqual(['pnpm test', 'pnpm lint']);
  });

  it('produces a plan the completeness check accepts once the source read matches', () => {
    const built = buildRequirements(readRequirementsValues(formData(initial())), { fields, modelRequirement, planningRequirements: saved });
    if (!built.ok) throw new Error(built.message);
    const result = taskPlanningCompleteness(built.requirements, {
      projectId: 'prj_1', fields, modelRequirement,
      sourceEvidence: { repository: { projectId: 'prj_1', connectionId: 'repo_1', repositoryUrl: 'https://github.com/example/repo', visibility: 'PUBLIC', baseBranch: 'main', baseSha: sha, observedAt: 1 }, skills: [{ repositoryUrl: 'https://github.com/example/skills', commitSha: 'b'.repeat(40), path: 'review/SKILL.md', downloadUrl: 'https://raw.githubusercontent.com/example/skills/x/review/SKILL.md', observedAt: 1 }] },
    });
    expect(result).toEqual({ status: 'COMPLETE', issues: [] });
  });

  it('drops blank items and skill rows, and keeps typed line breaks as LF', () => {
    const values = { ...initial(), manualSteps: ['  ', 'Step one\r\nstill one'], acceptanceWorkflow: ['', 'Merge'], skills: [{ name: ' ', repositoryUrl: '', commitSha: '', path: '', downloadUrl: '' }], automatedNotApplicable: '  ' };
    const built = buildRequirements(readRequirementsValues(formData(values)), { fields, modelRequirement, planningRequirements: saved });
    if (!built.ok) throw new Error(built.message);
    expect(built.requirements.verification?.manual.steps).toEqual(['Step one\nstill one']);
    expect(built.requirements.acceptanceWorkflow).toEqual(['Merge']);
    expect(built.requirements.requiredSkills).toEqual([]);
    expect(built.requirements.verification?.automated.notApplicableReason).toBeNull();
  });

  it('starts an empty plan with one blank item per list and the minimum effort', () => {
    const values = initialRequirementsValues(1, null, modelRequirement);
    expect(values).toMatchObject({ baseBranch: '', efforts: ['high', 'high'], recommended: '', fallback: '', manualSteps: [''], acceptanceWorkflow: [''], skills: [] });
    const built = buildRequirements(readRequirementsValues(formData(values)), { fields: { ...fields, repositoryId: null, expectedArtifactType: null, requiredCommands: [] }, modelRequirement, planningRequirements: null });
    if (!built.ok) throw new Error(built.message);
    expect(built.requirements).toMatchObject({ repository: null, deliverable: null, verification: null, models: { recommended: null, fallback: null } });
    expect(parseTaskPlanningRequirements(built.requirements)).toEqual(built.requirements);
  });

  it('refuses models changed elsewhere, efforts below the minimum and a fallback equal to the recommendation', () => {
    const check = (values: RequirementsFormValues, requirement = modelRequirement) => buildRequirements(readRequirementsValues(formData({ ...values, modelsTouched: '1' })), { fields, modelRequirement: requirement, planningRequirements: saved });
    expect(check(initial(), { ...modelRequirement, allowed: modelRequirement.allowed.slice(0, 1) })).toMatchObject({ ok: false, field: 'models' });
    expect(check({ ...initial(), efforts: ['medium', 'low'] })).toMatchObject({ ok: false, field: 'models' });
    expect(check({ ...initial(), fallback: '0' })).toMatchObject({ ok: false, field: 'models' });
    expect(check({ ...initial(), recommended: '7' })).toMatchObject({ ok: false, field: 'models' });
  });

  it('keeps untouched saved text byte for byte, including CRLF and edge spaces', () => {
    const crlf: TaskPlanningRequirements = {
      ...saved,
      repository: { connectionId: 'repo_1', baseBranch: ' main', baseSha: sha },
      deliverable: { kind: 'pull_request', description: 'Line one\r\nLine two ' },
      verification: { ...saved.verification!, manual: { steps: ['Step\r\nmore'], evidence: ['Shot '], notApplicableReason: null } },
      acceptanceWorkflow: ['Merge\r\n'],
      requiredSkills: [{ ...saved.requiredSkills[0]!, name: ' review ' }],
    };
    const values = initialRequirementsValues(3, crlf, modelRequirement);
    // The browser shows LF and submits CRLF; either way the saved strings return unchanged.
    const submitted = { ...values, deliverableDescription: 'Line one\nLine two ', manualSteps: ['Step\r\nmore'] };
    const built = buildRequirements(readRequirementsValues(formData(submitted)), { fields, modelRequirement, planningRequirements: crlf });
    if (!built.ok) throw new Error(built.message);
    expect(built.requirements).toEqual(crlf);
  });

  it('keeps untouched saved lists with blank items, and drops blanks only from edited lists', () => {
    const blanks: TaskPlanningRequirements = {
      ...saved,
      acceptanceWorkflow: ['Run smoke check', ''],
      requiredSkills: [...saved.requiredSkills, { name: '', repositoryUrl: '', commitSha: '', path: '', downloadUrl: '' }],
    };
    const values = { ...initialRequirementsValues(3, blanks, modelRequirement), deliverableDescription: 'Edited' };
    const untouched = buildRequirements(readRequirementsValues(formData(values)), { fields, modelRequirement, planningRequirements: blanks });
    if (!untouched.ok) throw new Error(untouched.message);
    expect(untouched.requirements.acceptanceWorkflow).toEqual(['Run smoke check', '']);
    expect(untouched.requirements.requiredSkills).toEqual(blanks.requiredSkills);
    const edited = buildRequirements(readRequirementsValues(formData({ ...values, acceptanceWorkflow: ['Run smoke check', '', 'Merge'] })), { fields, modelRequirement, planningRequirements: blanks });
    if (!edited.ok) throw new Error(edited.message);
    expect(edited.requirements.acceptanceWorkflow).toEqual(['Run smoke check', 'Merge']);
  });

  it('keeps model choices the controls cannot show until the maintainer replaces them', () => {
    const several: TaskPlanningRequirements = {
      ...saved,
      models: {
        recommended: { provider: 'anthropic', model: 'claude-opus-5-5', effort: 'xhigh' },
        fallback: { provider: 'openai', model: 'gpt-6.2-astra', effort: 'medium' },
        allowed: [
          { provider: 'anthropic', model: 'claude-opus-5-5', effort: 'high' },
          { provider: 'anthropic', model: 'claude-opus-5-5', effort: 'xhigh' },
          { provider: 'openai', model: 'gpt-6.2-astra', effort: 'medium' },
        ],
      },
    };
    expect(modelsFitControls(several, modelRequirement)).toBe(false);
    expect(modelsFitControls(saved, modelRequirement)).toBe(true);
    const values = { ...initialRequirementsValues(3, several, modelRequirement), deliverableDescription: 'Edited' };
    const kept = buildRequirements(readRequirementsValues(formData(values)), { fields, modelRequirement, planningRequirements: several });
    if (!kept.ok) throw new Error(kept.message);
    expect(kept.requirements.models).toEqual(several.models);
    const replaced = buildRequirements(readRequirementsValues(formData({ ...values, modelsTouched: '1', recommended: '0' })), { fields, modelRequirement, planningRequirements: several });
    if (!replaced.ok) throw new Error(replaced.message);
    expect(replaced.requirements.models).toEqual({ recommended: { provider: 'anthropic', model: 'claude-opus-5-5', effort: 'high' }, fallback: null, allowed: [{ provider: 'anthropic', model: 'claude-opus-5-5', effort: 'high' }, { provider: 'openai', model: 'gpt-6.2-astra', effort: 'high' }] });
  });

  it('refuses a base branch the quest cannot hold and keeps a saved repository the quest no longer names', () => {
    const noRepository = { ...fields, repositoryId: null };
    const typed = buildRequirements(readRequirementsValues(formData({ ...initialRequirementsValues(3, null, modelRequirement), baseBranch: 'main' })), { fields: noRepository, modelRequirement, planningRequirements: null });
    expect(typed).toMatchObject({ ok: false, field: 'baseBranch' });
    const kept = buildRequirements(readRequirementsValues(formData({ ...initial(), baseBranch: '' })), { fields: noRepository, modelRequirement, planningRequirements: saved });
    if (!kept.ok) throw new Error(kept.message);
    expect(kept.requirements.repository).toEqual(saved.repository);
  });

  it('names the control in parser messages', () => {
    expect(requirementsMessage('requiredSkills[1].repositoryUrl: must be an absolute HTTPS URL without credentials, query or fragment'))
      .toBe('Skill 2 repository URL must be an absolute HTTPS URL without credentials, query or fragment.');
    expect(requirementsMessage('verification.manual.steps[0]: must contain at most 2000 characters')).toBe('Manual check 1 must contain at most 2000 characters.');
    expect(requirementsMessage('Something else')).toBe('Something else');
  });
});

describe('saving planning requirements', () => {
  beforeEach(() => {
    Object.values(mocks).forEach((mock) => mock.mockReset());
    mocks.getScopedTask.mockResolvedValue({ project: { slug: 'tanduna' }, task: { id: 'tsk_1', revision: 3, fields, modelRequirement, planningRequirements: saved } });
  });

  it('saves through the server path with the read revision, persists, then returns to the quest', async () => {
    await expect(saveRequirementsAction(idle, formData(initial()))).rejects.toThrow('/projects/tanduna/quests/tsk_1?notice=requirements-saved');
    expect(mocks.setTaskPlanningRequirements).toHaveBeenCalledWith('owner', 'tsk_1', saved, 3, modelRequirement);
    expect(mocks.persist).toHaveBeenCalledOnce();
    expect(mocks.persist.mock.invocationCallOrder[0]).toBeLessThan(mocks.revalidate.mock.invocationCallOrder[0]!);
  });

  it('saves nothing when the quest moved to another revision', async () => {
    mocks.getScopedTask.mockResolvedValue({ project: { slug: 'tanduna' }, task: { id: 'tsk_1', revision: 4, fields, modelRequirement, planningRequirements: saved } });
    const result = await saveRequirementsAction(idle, formData({ ...initial(), deliverableDescription: 'Typed text' }));
    expect(result).toMatchObject({ status: 'rejected', message: expect.stringMatching(/changed after you opened the form/) });
    expect(mocks.setTaskPlanningRequirements).not.toHaveBeenCalled();
  });

  it('turns server refusals into form messages', async () => {
    const cases: [DomainError, RegExp][] = [
      [new DomainError('CONFLICT', 'The task is at revision 4, not 3.'), /changed after you opened the form/],
      [new DomainError('INVALID_STATE', 'Planning requirements can change only on unclaimed drafts'), /unclaimed draft quest with no runs/],
      [new DomainError('INVALID_INPUT', 'Choose a repository connected to this project', { argument: 'requirements.repository.connectionId' }), /no longer connected/],
      [new DomainError('INVALID_INPUT', 'requiredSkills[0].path: must be a repository-relative file path', { argument: 'requirements.requiredSkills[0].path' }), /^Skill 1 file path must be a repository-relative file path\.$/],
    ];
    for (const [error, message] of cases) {
      mocks.setTaskPlanningRequirements.mockRejectedValueOnce(error);
      const result = await saveRequirementsAction(idle, formData(initial()));
      expect(result.status).toBe('rejected');
      if (result.status === 'idle') throw new Error('unreachable');
      expect(result.message).toMatch(message);
    }
    expect(mocks.persist).not.toHaveBeenCalled();
  });
});
