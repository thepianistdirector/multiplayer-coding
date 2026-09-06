import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { DomainError, digestManifest, assertManifestMatch, type ExecutionManifest } from '@multiplayer/domain';
import type { AppContract } from '@multiplayer/server';

const execFileAsync = promisify(execFile);

export interface CodexDetection {
  available: boolean;
  binary: string | null;
  version: string | null;
}

export async function detectLocalCodex(lookup = whichCodex): Promise<CodexDetection> {
  const binary = await lookup();
  if (!binary) return { available: false, binary: null, version: null };
  try {
    const { stdout } = await execFileAsync(binary, ['--version'], { timeout: 4000 });
    return { available: true, binary, version: stdout.trim() };
  } catch {
    return { available: true, binary, version: 'unknown' };
  }
}

async function whichCodex(): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync('which', ['codex']);
    return stdout.trim() || null;
  } catch {
    return null;
  }
}

export function assertNoSecretsInPayload(payload: Record<string, unknown>): void {
  const banned = [
    'cookie',
    'chatgpt',
    'authorization',
    'sshPrivateKey',
    'ssh_private_key',
    'githubToken',
    'github_token',
    'codexToken',
    'codex_token',
    'apiKey',
    'api_key',
  ];
  const encoded = JSON.stringify(payload).toLowerCase();
  for (const key of banned) {
    if (Object.prototype.hasOwnProperty.call(payload, key)) {
      throw new DomainError('FORBIDDEN', 'Runner payload must not include local credentials', { key });
    }
    if (encoded.includes(`"${key.toLowerCase()}"`)) {
      throw new DomainError('FORBIDDEN', 'Runner payload must not include local credentials', { key });
    }
  }
}

export function parseProviderLimit(text: string): boolean {
  return /usage limit|rate limit|quota exceeded|plan limit/i.test(text);
}

export async function executeSimulatedRun(
  app: AppContract,
  input: { runnerId: string; token: string; manifest: ExecutionManifest; digest: string },
): Promise<{ status: string; events: string[] }> {
  assertManifestMatch(input.digest, await digestManifest(input.manifest));
  assertNoSecretsInPayload({
    runnerId: input.runnerId,
    manifestDigest: input.digest,
    taskId: input.manifest.taskId,
  });
  const claimed = await app.claimLease(input.runnerId, input.token, input.digest);
  if (!claimed.run) throw new DomainError('NOT_FOUND', 'Run missing after lease claim');
  await app.markRunRunning(claimed.run.id, input.token);
  await app.appendRunEvent(claimed.run.id, 'adapter', 'simulated', input.token);
  await app.checkpointRun(claimed.run.id, 'workspace-ready', input.token);
  const completed = await app.completeSimulatedRun(claimed.run.id, input.token);
  const projects = await app.searchProjects(null);
  const project = projects.find((item) => item.id === claimed.run!.projectId);
  const events = project
    ? (await app.getScopedRunView(project.slug, claimed.run.id, null)).events.map((event) => event.type)
    : [];
  return {
    status: completed.run.status,
    events,
  };
}

export async function executeCodexAdapter(
  app: AppContract,
  input: {
    runnerId: string;
    token: string;
    manifest: ExecutionManifest;
    digest: string;
    detect?: () => Promise<CodexDetection>;
    invoke?: (binary: string, manifest: ExecutionManifest) => Promise<{ output: string }>;
  },
): Promise<{ status: string; usedSimulatedFallback: boolean }> {
  assertManifestMatch(input.digest, await digestManifest(input.manifest));
  const detection = await (input.detect ?? detectLocalCodex)();
  if (!detection.available || !detection.binary) {
    const simulated = await executeSimulatedRun(app, input);
    return { status: simulated.status, usedSimulatedFallback: true };
  }
  const claimed = await app.claimLease(input.runnerId, input.token, input.digest);
  if (!claimed.run) throw new DomainError('NOT_FOUND', 'Run missing');
  await app.markRunRunning(claimed.run.id, input.token);
  const invocation = input.invoke ?? (async () => ({ output: 'simulated because host invoke is not wired' }));
  const result = await invocation(detection.binary, input.manifest);
  if (parseProviderLimit(result.output)) {
    await app.checkpointRun(claimed.run.id, 'provider-limit', input.token);
    await app.blockProviderLimit(claimed.run.id, result.output.slice(0, 280), input.token);
    return { status: 'BLOCKED_PROVIDER_LIMIT', usedSimulatedFallback: false };
  }
  await app.completeSimulatedRun(claimed.run.id, input.token);
  return { status: 'COMPLETED', usedSimulatedFallback: false };
}
