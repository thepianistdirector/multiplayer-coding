import { describe, expect, it } from 'vitest';
import { initialTaskEditValues, readTaskEditValues, validateTaskEditValues } from '../lib/task-edit-form';

// Packet C step 1 (issue #44, design note revisions 1–5): the web task editor sets the
// canonical fields publication review compares with the planning requirements.
const fields = {
  title: 'Task', goal: 'Goal', body: 'Body', acceptanceCriteria: ['Works'],
  allowedPaths: ['src/**'], prohibitedPaths: [], requiredCommands: ['pnpm test'],
  repositoryId: null, baseSha: null, expectedArtifactType: null,
} as unknown as Parameters<typeof initialTaskEditValues>[1];

function form(values: Record<string, string | string[]>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) for (const item of [value].flat()) data.append(key, item);
  return data;
}
const base = { expectedRevision: '1', title: 'Task', goal: 'Goal', body: 'Body', acceptanceCriteria: 'Works', allowedPaths: 'src/**' };

describe('task editor canonical fields', () => {
  it('starts from the saved canonical fields', () => {
    const values = initialTaskEditValues(1, { ...fields, baseSha: 'a'.repeat(40), expectedArtifactType: 'pull_request' } as typeof fields);
    expect(values).toMatchObject({ baseSha: 'a'.repeat(40), expectedArtifactType: 'pull_request' });
    expect('repositoryId' in values).toBe(false);
  });

  it('accepts a blank, 40-hex or 64-hex base commit and rejects anything else', () => {
    for (const baseSha of ['', 'a'.repeat(40), 'b'.repeat(64)]) {
      const result = validateTaskEditValues(readTaskEditValues(form({ ...base, baseSha })));
      expect(result.ok).toBe(true);
    }
    for (const baseSha of ['abc', 'g'.repeat(40), 'a'.repeat(41)]) {
      const result = validateTaskEditValues(readTaskEditValues(form({ ...base, baseSha })));
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.errors.map((error) => error.field)).toContain('baseSha');
    }
  });

  it('accepts the saved base commit unchanged, even when it is not a full SHA', () => {
    const saved = { baseSha: 'main-sha' };
    expect(validateTaskEditValues(readTaskEditValues(form({ ...base, baseSha: 'main-sha' })), saved).ok).toBe(true);
    const changed = validateTaskEditValues(readTaskEditValues(form({ ...base, baseSha: 'other-sha' })), saved);
    expect(changed.ok).toBe(false);
  });

  it('accepts an uppercase full SHA, as the server does', () => {
    expect(validateTaskEditValues(readTaskEditValues(form({ ...base, baseSha: 'A'.repeat(40) }))).ok).toBe(true);
  });

  it('maps blank canonical inputs to null, never to empty strings', () => {
    const result = validateTaskEditValues(readTaskEditValues(form({ ...base, baseSha: '', expectedArtifactType: '' })));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.fields).toMatchObject({ baseSha: null, expectedArtifactType: null });
  });
  it('keeps the saved canonical fields when the form does not submit them', () => {
    const result = validateTaskEditValues(readTaskEditValues(form(base)));
    expect(result.ok).toBe(true);
    if (result.ok) for (const key of ['repositoryId', 'baseSha', 'expectedArtifactType']) expect(key in result.fields).toBe(false);
  });

  it('never takes the repository from the form, even when a request sends one', () => {
    const result = validateTaskEditValues(readTaskEditValues(form({ ...base, repositoryId: 'repo-of-another-project' })));
    expect(result.ok).toBe(true);
    if (result.ok) expect('repositoryId' in result.fields).toBe(false);
  });

  it('limits the deliverable kind to what planning requirements accept', () => {
    const result = validateTaskEditValues(readTaskEditValues(form({ ...base, expectedArtifactType: 'x'.repeat(161) })));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.map((error) => error.field)).toContain('expectedArtifactType');
  });
});
