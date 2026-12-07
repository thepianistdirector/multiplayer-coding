#!/usr/bin/env node
/**
 * Opt-in LOCAL fixture: the ordinary demo seed plus the 20 open-source projects
 * and their quests extracted from thepianistdirector's public repositories
 * (docs/rethink/seed/seed-projects.json). Each project gets a connected-repository
 * row, planning requirements, a named-wave plan and an approved publication, so its
 * quests show publicly exactly as a real published plan would.
 *
 * File persistence only. It refuses production and any database URL so it can never
 * touch a shared or production database. The publication review is a local
 * synthetic pass (no model is called); the planning evidence is synthetic too.
 *
 *   export PERSISTENCE_MODE=file DATA_DIR="$PWD/.data"
 *   node scripts/seed-oss.mjs
 */
import { register } from 'node:module';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

register(new URL('./typescript-loader.mjs', import.meta.url), import.meta.url);

const env = process.env;
if (env.APP_ENV === 'production' || env.NODE_ENV === 'production') {
  console.error('seed-oss is a local fixture and refuses production (APP_ENV or NODE_ENV is production).');
  process.exit(1);
}
if (env.PERSISTENCE_MODE === 'postgres' || env.DATABASE_URL || env.APP_DATABASE_URL || env.SERVICE_DATABASE_URL) {
  console.error('seed-oss is a local file fixture only. Unset the database URLs and use PERSISTENCE_MODE=file.');
  process.exit(1);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const server = await import(pathToFileURL(path.join(root, 'packages/server/src/seed.ts')).href);
const persist = await import(pathToFileURL(path.join(root, 'packages/server/src/persist.ts')).href);
const { projects } = JSON.parse(await readFile(path.join(root, 'docs/rethink/seed/seed-projects.json'), 'utf8'));

const OWNER = 'usr_bob';
const PIN = 'c'.repeat(40);
const app = await server.seedApp();

const primary = { provider: 'openai', model: 'codex', effort: 'high' };
const fallback = { provider: 'anthropic', model: 'claude-code', effort: 'high' };

app.adapters.taskPlanningEvidence = {
  observe: async (projectId) => {
    const repo = app.db.repositories.find((row) => row.projectId === projectId);
    return {
      repository: {
        projectId,
        connectionId: repo.id,
        repositoryUrl: repo.htmlUrl,
        visibility: 'PUBLIC',
        baseBranch: 'main',
        baseSha: PIN,
        observedAt: Date.now(),
      },
      skills: [],
    };
  },
};
// Synthetic local pass: no network, no model. Never used outside this fixture.
const localReview = {
  mode: 'responses',
  async review(request) {
    return {
      requestId: request.requestId,
      snapshotHash: request.snapshotHash,
      scope: 'TEXTUAL_PREPUBLICATION_REVIEW',
      status: 'PASSED',
      startedAt: Date.now(),
      summary: 'Local seed fixture: synthetic review, no model was called.',
      limitations: ['Local fixture only'],
      findings: [],
      evidence: { kind: 'provider', responseId: 'local-seed', requestedModel: 'local-seed', model: 'local-seed', providerCreatedAtSeconds: 1, receivedAt: Date.now(), usage: null },
    };
  },
};

const licenseSpdxFor = (license) => (license === 'AGPL-3.0-only' ? 'AGPL-3.0' : license);
const LICENSES = { 'AGPL-3.0-only': ['agpl-3.0', 'GNU Affero General Public License v3.0', 'AGPL-3.0'] };
let questCount = 0;

for (const item of projects) {
  const project = await app.createSeedProject(OWNER, {
    name: item.name,
    slug: item.slug,
    tagline: item.pitch.length > 120 ? `${item.pitch.slice(0, 117)}…` : item.pitch,
    descriptionMarkdown: `# ${item.name}\n\n${item.pitch}\n\nStack: ${item.stack.join(', ')}.\n\nSource: [${item.repo.replace('https://', '')}](${item.repo})`,
    visibility: 'PUBLIC',
    kind: 'OPEN_SOURCE',
    licenseSpdx: licenseSpdxFor(item.license),
    category: item.category,
  });
  const [licenseKey, licenseName, licenseSpdx] = LICENSES[item.license] ?? ['other', item.license, item.license];
  const connectionId = `seed_${project.id}`;
  app.db.repositories.push({
    id: connectionId,
    projectId: project.id,
    provider: 'github',
    installationId: 1,
    providerRepositoryId: `seed-${item.slug}`,
    repositoryNodeId: `seed-${item.slug}`,
    ownerProviderId: 'seed',
    ownerNodeId: 'seed',
    ownerLogin: 'thepianistdirector',
    name: item.slug,
    fullName: `thepianistdirector/${item.slug}`,
    htmlUrl: item.repo,
    defaultBranch: 'main',
    visibility: 'PUBLIC',
    licenseKey,
    licenseName,
    licenseSpdx,
    licenseHtmlUrl: null,
    licensePath: 'LICENSE',
    connectedByUserId: OWNER,
    createdAt: Date.now(),
    refreshedAt: Date.now(),
  });

  const milestones = new Map(item.milestones.map((m) => [m.id, m]));
  const ids = new Map();
  for (const quest of item.quests) {
    const milestone = milestones.get(quest.milestone);
    const created = await app.createTask(OWNER, project.id, {
      title: quest.title,
      goal: milestone?.outcome ?? quest.title,
      body: `Quest ${quest.id} from ${item.name}'s roadmap (size ${quest.size}${quest.sizeInferred ? ', estimated' : ''}). Read the repository's ROADMAP.md and TASKS.md before starting.`,
      acceptanceCriteria: quest.criteria.length ? quest.criteria : ['The change matches the quest title and is reviewed by a maintainer.'],
      repositoryId: connectionId,
      baseSha: PIN,
      allowedPaths: quest.fence.length ? quest.fence : ['**'],
      prohibitedPaths: ['.env', 'secrets/**'],
      requiredCommands: quest.proof,
      networkPolicy: 'none',
      secretScope: [],
      maxExecutionPermissions: ['workspace-write'],
      expectedArtifactType: 'pull_request',
    });
    ids.set(quest.id, created.id);
    await app.setTaskModelRequirement(OWNER, created.id, {
      allowed: [
        { provider: primary.provider, model: primary.model, minEffort: primary.effort },
        { provider: fallback.provider, model: fallback.model, minEffort: fallback.effort },
      ],
      note: 'Local seed: either agent, run on the contributor’s own machine.',
    });
    await app.setTaskPlanningRequirements(
      OWNER,
      created.id,
      {
        schemaVersion: 1,
        repository: { connectionId, baseBranch: 'main', baseSha: PIN },
        models: { recommended: primary, fallback, allowed: [primary, fallback] },
        deliverable: { kind: 'pull_request', description: 'A pull request scoped to the quest fence, with criterion-by-criterion evidence.' },
        verification: {
          automated: { commands: [...quest.proof], notApplicableReason: quest.proof.length ? null : 'The repository has no automated check for this quest yet.' },
          manual: {
            steps: ['Check every acceptance criterion against the running result.'],
            evidence: ['Record each criterion outcome in the pull request.'],
            notApplicableReason: null,
          },
        },
        acceptanceWorkflow: [
          'Contributor records each criterion and the reproducible check result.',
          'Maintainer repeats the material checks and records acceptance or requested changes.',
        ],
        requiredSkills: [],
      },
      created.revision,
    );
    questCount += 1;
  }

  const proposal = await app.createProposal(OWNER, project.id, `${item.name} roadmap`, `Publish the roadmap from ${item.repo}/blob/main/ROADMAP.md as quests.`);
  const waves = item.milestones
    .map((m) => ({ name: m.title.slice(0, 80), taskIds: item.quests.filter((q) => q.milestone === m.id).map((q) => ids.get(q.id)) }))
    .filter((wave) => wave.taskIds.length > 0);
  const assigned = new Set(waves.flatMap((wave) => wave.taskIds));
  const unassignedTaskIds = [...ids.values()].filter((id) => !assigned.has(id));
  const dependencies = item.quests
    .map((q) => ({ taskId: ids.get(q.id), dependsOnTaskIds: q.dependsOn.map((d) => ids.get(d)).filter(Boolean) }))
    .filter((d) => d.dependsOnTaskIds.length > 0);
  const draft = await app.saveTaskPublicationDraft(OWNER, project.id, {
    proposalId: proposal.id,
    expectedRevision: null,
    plan: { optionKey: 'yes', waves, unassignedTaskIds, dependencies },
  });
  const publication = await app.submitTaskPublicationDraft(OWNER, project.id, { proposalId: proposal.id, expectedDraftRevision: draft.revision });
  app.adapters.taskPublicationReview = localReview;
  await app.reviewTaskPublication(OWNER, publication.id);
  delete app.adapters.taskPublicationReview;
  await app.openVote(OWNER, proposal.id);
  await app.decideProposal(OWNER, proposal.id, true, 'yes');
}
delete app.adapters.taskPlanningEvidence;

const file = path.resolve(process.cwd(), process.env.DATA_DIR ?? '.data', 'app.json');
await persist.persistDatabase(app.db, file);
console.log('Seeded', file, 'projects=', app.db.projects.length, 'quests=', questCount, 'users=', app.db.users.length);
