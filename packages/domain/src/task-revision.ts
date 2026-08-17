import { canonicalize, sha256Hex } from './canonical.js';

export interface TaskRevisionFields {
  title: string;
  goal: string;
  body: string;
  acceptanceCriteria: readonly string[];
  repositoryId: string | null;
  baseSha: string | null;
  allowedPaths: readonly string[];
  prohibitedPaths: readonly string[];
  requiredCommands: readonly string[];
  networkPolicy: 'none' | 'restricted' | 'full';
  secretScope: readonly string[];
  maxExecutionPermissions: readonly string[];
  expectedArtifactType: string | null;
}

export function normalizeTaskRevision(fields: TaskRevisionFields): TaskRevisionFields {
  const normalizeList = (items: readonly string[]) =>
    [...items].map((item) => item.trim()).filter(Boolean).sort((a, b) => a.localeCompare(b));
  return {
    title: fields.title.trim(),
    goal: fields.goal.trim(),
    body: fields.body.trim(),
    acceptanceCriteria: [...fields.acceptanceCriteria].map((item) => item.trim()).filter(Boolean),
    repositoryId: fields.repositoryId,
    baseSha: fields.baseSha,
    allowedPaths: normalizeList(fields.allowedPaths),
    prohibitedPaths: normalizeList(fields.prohibitedPaths),
    requiredCommands: [...fields.requiredCommands].map((item) => item.trim()).filter(Boolean),
    networkPolicy: fields.networkPolicy,
    secretScope: normalizeList(fields.secretScope),
    maxExecutionPermissions: normalizeList(fields.maxExecutionPermissions),
    expectedArtifactType: fields.expectedArtifactType,
  };
}

export async function hashTaskRevision(fields: TaskRevisionFields): Promise<string> {
  return sha256Hex(canonicalize(normalizeTaskRevision(fields)));
}

export function executionRelevantChanged(before: TaskRevisionFields, after: TaskRevisionFields): boolean {
  return canonicalize(normalizeTaskRevision(before)) !== canonicalize(normalizeTaskRevision(after));
}
