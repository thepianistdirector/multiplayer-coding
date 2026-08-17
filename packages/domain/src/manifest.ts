import { canonicalize, sha256Hex } from './canonical.js';

export interface ExecutionManifest {
  version: 1;
  taskId: string;
  taskRevisionId: string;
  taskRevisionHash: string;
  projectId: string;
  repositoryIdentity: string | null;
  baseSha: string | null;
  allowedPaths: readonly string[];
  prohibitedPaths: readonly string[];
  requiredTests: readonly string[];
  permittedCommandPolicy: readonly string[];
  networkPolicy: 'none' | 'restricted' | 'full';
  secretRefs: readonly string[];
  maxWallClockMs: number;
  maxAttempts: number;
  checkpointIntervalMs: number;
  expectedArtifacts: readonly string[];
  authorizingUserId: string;
  acceptedPledgeId: string;
  createdAt: number;
}

export async function digestManifest(manifest: ExecutionManifest): Promise<string> {
  return sha256Hex(canonicalize(manifest));
}

export function runnerMayAccessPath(
  path: string,
  allowed: readonly string[],
  prohibited: readonly string[],
): boolean {
  const normalized = path.replace(/\\/g, '/');
  if (prohibited.some((rule) => matchPath(normalized, rule))) return false;
  if (allowed.length === 0) return true;
  return allowed.some((rule) => matchPath(normalized, rule));
}

function matchPath(path: string, rule: string): boolean {
  if (rule.endsWith('/**')) {
    const prefix = rule.slice(0, -3);
    return path === prefix || path.startsWith(`${prefix}/`);
  }
  return path === rule;
}

export const FORBIDDEN_NETWORK_HOSTS = ['metadata.google.internal', '169.254.169.254'];

export function runnerMayOpenNetwork(
  policy: ExecutionManifest['networkPolicy'],
  host: string,
): boolean {
  if (policy === 'none') return false;
  if (FORBIDDEN_NETWORK_HOSTS.includes(host)) return false;
  if (policy === 'restricted') {
    return host.endsWith('.github.com') || host === 'github.com' || host === 'api.github.com';
  }
  return true;
}
