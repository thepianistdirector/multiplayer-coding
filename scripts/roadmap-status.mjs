import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const roadmap = JSON.parse(fs.readFileSync(path.join(repo, '.planning/tanduna-roadmap.json'), 'utf8'));
const tasks = new Map(roadmap.tasks.map((task) => [task.id, task]));
if (tasks.size !== roadmap.tasks.length) throw new Error('Duplicate task ID');
const visited = new Set();
const visiting = new Set();
function visit(id) {
  const task = tasks.get(id);
  if (!task) throw new Error(`Missing dependency: ${id}`);
  if (visiting.has(id)) throw new Error(`Dependency cycle: ${id}`);
  if (visited.has(id)) return;
  if (!task.paths.length || !task.acceptance.length || !task.tests.length) throw new Error(`Incomplete task: ${id}`);
  if (task.owner === 'Fable' && task.paths.some((p) => !p.startsWith('apps/web/') && !p.startsWith('apps/runner-desktop/') && !p.startsWith('docs/'))) {
    throw new Error(`Split backend ownership from Fable UI task: ${id}`);
  }
  visiting.add(id);
  task.dependsOn.forEach(visit);
  visiting.delete(id);
  visited.add(id);
}
tasks.forEach((task) => visit(task.id));

const accepted = (task) => task.acceptanceComplete === true;
const active = [...tasks.values()].filter((task) => ['IN_PROGRESS', 'REVIEW'].includes(task.status));
const pathScope = (value) => value.replace(/\\/g, '/').replace(/\*.*$/, '').replace(/\/$/, '');
const overlaps = (left, right) => {
  const a = pathScope(left);
  const b = pathScope(right);
  return a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
};
const conflicts = (task, reserved = active) => reserved.filter((other) => other.id !== task.id &&
  (other.resource === task.resource || task.paths.some((p) => other.paths.some((q) => overlaps(p, q)))));
const ready = [...tasks.values()].filter((task) =>
  !accepted(task) && task.status === 'PLANNED' && !['DEFERRED', 'DECISION'].includes(task.gate) &&
  task.dependsOn.every((id) => accepted(tasks.get(id))));
const compact = (task) => ({ id: task.id, owner: task.owner, resource: task.resource, title: task.title });
const reserved = [...active];
const dispatchable = [];
const waitingForOwnedSurface = [];
const waitingForCapacity = [];
const workerSlots = Math.max(0, 6 - active.filter((task) => task.execution.builder).length);
for (const task of ready) {
  const blockers = conflicts(task, reserved);
  if (blockers.length) {
    waitingForOwnedSurface.push({ ...compact(task), waitingFor: blockers.map((other) => other.id) });
  } else if (dispatchable.length >= workerSlots) {
    waitingForCapacity.push(compact(task));
  } else {
    dispatchable.push(compact(task));
    reserved.push(task);
  }
}
const summary = {
  total: tasks.size,
  accepted: [...tasks.values()].filter(accepted).length,
  active: active.map(compact),
  dispatchable,
  waitingForOwnedSurface,
  waitingForCapacity,
  decisionTasks: [...tasks.values()].filter((task) => !accepted(task) && task.gate === 'DECISION').map(compact),
  pausedTasks: [...tasks.values()].filter((task) => task.status === 'PAUSED').map(compact),
  deferredTasks: [...tasks.values()].filter((task) => task.gate === 'DEFERRED').map(compact),
};

if (process.argv.includes('--write-doc')) {
  const lines = [
    '# Tanduna executable roadmap',
    '',
    `This roadmap contains **${tasks.size} distinct tasks**. The canonical task state is [tanduna-roadmap.json](./tanduna-roadmap.json); this Markdown view is generated from it with \`node scripts/roadmap-status.mjs --write-doc\`. The previous roadmap is preserved as [ROADMAP-2026-08-17.md](./ROADMAP-2026-08-17.md). Current runtime and integration context remain in [STATE.md](./STATE.md).`,
    '',
    '## Product contract and current boundary',
    '',
    'Tanduna currently focuses on public crowdfunding: supporters pledge agent capacity or select work from campaign waves and download task instructions. Free creators publish one active campaign; $25/month includes three, then $10/month per additional active campaign. Archiving frees a slot. These confirmed creator terms are not yet live billing. Private-project work is paused. Public visibility and open-source licensing remain distinct. GitHub owns source code; Vercel, Supabase, Lemon Squeezy and PostHog remain selected providers. Discovery follows a crowdfunding direction and the workspace retains the accepted Linear foundation. Polls distinguish options, recommendations, estimates, votes, decisions and executed results. A small local connector or CLI is intended.',
    '',
    'The complete real-contribution promise depends on deferred capacity, runner and security work. Those tasks stay listed but cannot be dispatched under the current no-cyber instruction. No deployment, remote repository write, provider configuration, purchase, credential change or production-data mutation follows automatically from a green local test. Production requires exact destination and consequence approval.',
    '',
    '## Operating loop',
    '',
    '1. Read STATE and this graph; inspect the current source, active writers and evidence. Run `node scripts/roadmap-status.mjs` to find tasks whose dependencies are accepted.',
    '2. Root dispatches every eligible independent packet within the available concurrency. Use native Codex subagents with GPT-6 Astra at high reasoning for engineering; use local Claude Code with verified Fable 5.1 Medium and included capacity for UI, including resumed sessions. At most six delegated workers, counting an external Fable worker in the working capacity envelope; reserve review capacity or release a builder slot before review.',
    '3. A builder receives the objective, exact owned paths, prerequisites, acceptance/tests and prohibited effects. Each writer uses its own clone. Shared core models/contracts/migrations have one active owner; queue other tasks touching them. A task with both backend and UI work is split into a backend contract followed by its Fable UI task.',
    '4. The builder freezes its files and returns the actual diff and checks. A different Astra critic inspects the frozen candidate and reproduces the relevant checks. Findings return to the original owner; evidence is refreshed only for the correction and affected behavior.',
    '5. Root inspects the diff, checks primary drift, integrates contextual changes into the protected primary checkout, and independently reproduces material tests/runtime behavior. This is local integration, not an automatic Git merge, commit, push or deployment.',
    '6. Only root sets `acceptanceComplete: true` after the task-specific acceptance is satisfied and records the evidence level. Then recompute readiness and dispatch newly unblocked work. A worker report, isolated test or UI screenshot alone cannot close the integrated feature.',
    '7. On interruption or compaction, preserve active process/session IDs and frozen candidates in STATE, reread the objective, recheck source reality and continue. The root performs dispatch while this goal is active; this script is a read-only readiness checker, not a detached background scheduler.',
    '',
    '## Waves and integration gates',
    '',
    '| Wave | Outcome | Gate |',
    '| --- | --- | --- |',
    ...roadmap.waves.map((wave) => `| ${wave.id} | ${wave.name} | ${wave.gate} |`),
    '',
    'Wave numbers group outcomes, not a global waterfall. Explicit task dependencies and owned paths determine parallelism. Critical path to the full product: authoritative allowance → reservation → dispatch/connector → real agents → reviewed contribution → complete acceptance → approved rollout. That path is currently deferred. Public discovery, governance, community depth, local commerce and analytics can advance independently.',
    '',
    'No delivery dates or productivity multiplier are promised. Use actual builder/review/integration duration and rework to forecast after each wave. If capacity is constrained, preserve the core public/private decision journeys and reduce secondary polish, advanced ranking and optional delivery channels before weakening data correctness or error recovery.',
    '',
    '## Validation rules',
    '',
    'Each task below names concrete acceptance and the smallest meaningful checks. Future test filenames and `NEXT_` migration paths are planned outputs, not claims that those files exist. Assign the next migration number at dispatch; migrations0031 and0032 are integrated. PostgreSQL checks use a fresh task-specific local `DATABASE_URL`, never the shared preview database, and clean up afterward. Use `pnpm --filter <package> exec vitest run <exact paths>`; forwarding filenames through a package `test` script previously ran an excluded broad suite and must not be repeated.',
    '',
    'UI acceptance includes the primary ordinary action, relevant empty/invalid/stale/transport/retry states, saved readback, keyboard focus, desktop and390/320px rendering, overflow and console/network inspection. Backend acceptance includes the affected file/PostgreSQL parity, migration/recovery or concurrency behavior. No auth/security/runner test is included in an active task; those assertions remain deferred. New dependencies need their separate approval. Existing accepted behavior is not reimplemented or repeatedly retested merely to create activity.',
    '',
    '## Current queue',
    '',
    `Accepted task anchors: **${summary.accepted}**. Active: **${summary.active.length}**. Eligible and surface-free: **${summary.dispatchable.length}**. Eligible but waiting for an owned surface: **${summary.waitingForOwnedSurface.length}**.`,
    '',
    ...summary.active.map((task) => `- **${task.id}** · ${task.owner} · ${task.title} · ${task.resource}`),
    '',
    'Run the readiness checker for the live queue. `PLANNED` means pending; `IN_PROGRESS` or `REVIEW` names active work. An acceptance-complete flag records closure of that bounded task only; evidence distinguishes automated, runtime, user and actual-release verification.',
    '',
    '## Task index',
    '',
    '| ID | Wave | Owner | Status | Task | Depends on |',
    '| --- | --- | --- | --- | --- | --- |',
    ...roadmap.tasks.map((task) => `| [${task.id}](#${task.id.toLowerCase()}) | ${task.wave} | ${task.owner} | ${task.status === 'PAUSED' ? 'PAUSED' : task.acceptanceComplete ? 'Accepted' : task.status === 'PLANNED' && ['DECISION','DEFERRED'].includes(task.gate) ? task.gate : task.status} | ${task.title} | ${task.dependsOn.join(', ') || '—'} |`),
    '',
    '## Detailed tasks',
  ];
  for (const task of roadmap.tasks) {
    lines.push('', `<a id="${task.id.toLowerCase()}"></a>`, '', `### ${task.id} · ${task.title}`, '',
      `**${task.wave} · ${task.owner} · ${task.status} · ${task.gate}**`, '',
      `**Dependencies:** ${task.dependsOn.join(', ') || 'None'}. **Owned resource:** ${task.resource}. **Route:** ${task.model}.`, '',
      `**Current evidence:** ${task.currentEvidence}`, '',
      '**Owned paths / expected outputs:**', '', ...task.paths.map((p) => `- \`${p}\``), '',
      '**Acceptance:**', '', ...task.acceptance.map((value) => `- ${value}`), '',
      '**Tests and runtime proof:**', '', ...task.tests.map((value) => `- ${value}`), '',
      `**Independent validation:** ${task.verification}`);
    if (task.decision) lines.push('', `**Decision / boundary:** ${task.decision}`);
    if (task.evidence.length) lines.push('', '**Recorded evidence:**', '', ...task.evidence.map((value) => `- ${value}`));
    if (task.execution.workspace) lines.push('', `**Current worker:** ${task.execution.builder}. **Critic:** ${task.execution.critic || 'Assigned after freeze'}. **Workspace:** \`${task.execution.workspace}\`.`);
  }
  lines.push('', 'Duplicate inventory entries were consolidated before dispatch: ' + Object.entries(roadmap.aliases).map(([old, id]) => `${old} → ${id}`).join('; ') + '.', '');
  fs.writeFileSync(path.join(repo, '.planning/ROADMAP.md'), lines.join('\n'));
}
console.log(JSON.stringify(summary, null, 2));
