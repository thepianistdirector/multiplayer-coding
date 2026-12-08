import { type TaskRevisionFields } from '@multiplayer/domain';
import { MultiplayerApp } from './app.js';
import type { AppContract, TrustedSeeding } from './contract.js';
import { emptyDatabase } from './models.js';
import { defaultBio } from './default-bio.js';

const PASSWORD = 'password123';

function fields(over: Partial<TaskRevisionFields> = {}): TaskRevisionFields {
  return {
    title: 'Implement alien flora tick',
    goal: 'Deterministic flora simulation',
    body: 'Add a tick() that advances colony flora without network access.',
    acceptanceCriteria: ['unit tests pass', 'no network calls'],
    repositoryId: 'repo-neon',
    baseSha: 'main-sha',
    allowedPaths: ['src/**'],
    prohibitedPaths: ['.env', 'secrets/**'],
    requiredCommands: ['pnpm test'],
    networkPolicy: 'none',
    secretScope: [],
    maxExecutionPermissions: ['workspace-write'],
    expectedArtifactType: 'pull_request',
    ...over,
  };
}

export async function seedApp(): Promise<MultiplayerApp>;
export async function seedApp<T extends AppContract & TrustedSeeding>(app: T): Promise<T>;
export async function seedApp(app?: AppContract & TrustedSeeding): Promise<AppContract> {
  const target = app ?? new MultiplayerApp(emptyDatabase());
  const users = [
    { id: 'usr_alice', username: 'alice', email: 'alice@local.test', displayName: 'Alice Builder', isPlatformAdmin: false, isJamHost: false },
    { id: 'usr_bob', username: 'bob', email: 'bob@local.test', displayName: 'Bob Maintainer', isPlatformAdmin: false, isJamHost: false },
    { id: 'usr_founder', username: 'founder', email: 'founder@local.test', displayName: 'Founder Chen', isPlatformAdmin: false, isJamHost: false },
    { id: 'usr_sponsor', username: 'sable', email: 'sponsor@local.test', displayName: 'Sable Sponsor', isPlatformAdmin: false, isJamHost: true },
    { id: 'usr_moderator', username: 'mod_rivera', email: 'moderator@local.test', displayName: 'Mod Rivera', isPlatformAdmin: true, isJamHost: false },
    { id: 'usr_observer', username: 'observer', email: 'observer@local.test', displayName: 'Omar Observer', isPlatformAdmin: false, isJamHost: false },
    { id: 'usr_reviewer', username: 'reviewer', email: 'reviewer@local.test', displayName: 'Rae Reviewer', isPlatformAdmin: false, isJamHost: false },
    { id: 'usr_private-member', username: 'astermember', email: 'member@aster.test', displayName: 'Aster Member', isPlatformAdmin: false, isJamHost: false },
  ] as const;

  for (const user of users) {
    await target.createSeedUser({
      id: user.id,
      email: user.email,
      username: user.username,
      displayName: user.displayName,
      password: PASSWORD,
      bio: defaultBio(user.displayName),
      isPlatformAdmin: user.isPlatformAdmin,
      isJamHost: user.isJamHost,
    });
  }
  await target.applyPlan('usr_bob', 'user', 'usr_bob', 'builder_plus');

  const org = await target.createOrganization('usr_founder', { name: 'Aster Labs', slug: 'aster-labs' });
  await target.applyPlan('usr_founder', 'organization', org.id, 'project_scale');

  const catalog = [
    {
      owner: 'usr_bob',
      slug: 'neon-colony',
      name: 'Neon Colony',
      tagline: 'A multiplayer science-fiction browser game built in the open.',
      visibility: 'PUBLIC' as const,
      kind: 'OPEN_SOURCE' as const,
      category: 'games',
    },
    {
      owner: 'usr_bob',
      slug: 'localmind',
      name: 'LocalMind',
      tagline: 'Local-first AI memory toolkit.',
      visibility: 'PUBLIC' as const,
      kind: 'OPEN_SOURCE' as const,
      category: 'developer-tools',
    },
    {
      owner: 'usr_bob',
      slug: 'autonomous-cyber-range',
      name: 'Autonomous Cyber Range',
      tagline: 'Public cybersecurity simulation range.',
      visibility: 'PUBLIC' as const,
      kind: 'OPEN_SOURCE' as const,
      category: 'security',
    },
    {
      owner: 'usr_alice',
      slug: 'pixel-commons',
      name: 'Pixel Commons',
      tagline: 'A collaborative pixel world community jam.',
      visibility: 'PUBLIC' as const,
      kind: 'COMMUNITY_JAM' as const,
      category: 'games',
    },
    {
      owner: 'usr_bob',
      slug: 'orbital-maps',
      name: 'Orbital Maps',
      tagline: 'Satellite visualization for civic datasets.',
      visibility: 'PUBLIC' as const,
      kind: 'OPEN_SOURCE' as const,
      category: 'science',
    },
  ];

  const created = [];
  for (const item of catalog) {
    created.push(
      await target.createSeedProject(item.owner, {
        name: item.name,
        slug: item.slug,
        tagline: item.tagline,
        descriptionMarkdown: `# ${item.name}\n\n${item.tagline}`,
        visibility: item.visibility,
        kind: item.kind,
        category: item.category,
      }),
    );
  }

  const aster = await target.createSeedProject('usr_founder', {
    name: 'Project Aster',
    slug: 'project-aster',
    tagline: 'Private commercial launch system.',
    descriptionMarkdown: 'Invite-only. Not discoverable.',
    visibility: 'PRIVATE',
    kind: 'PRIVATE_COMMERCIAL',
    organizationId: org.id,
    category: 'startup',
  });
  await target.applyPlan('usr_founder', 'project', aster.id, 'project_scale');

  const neon = created[0]!;
  const reviewerInvite = await target.inviteToProject(
    'usr_bob',
    neon.id,
    'reviewer@local.test',
    'REVIEWER',
  );
  await target.acceptInvite('usr_reviewer', reviewerInvite.token);
  const observerInvite = await target.inviteToProject(
    'usr_bob',
    neon.id,
    'observer@local.test',
    'OBSERVER',
  );
  await target.acceptInvite('usr_observer', observerInvite.token);

  await target.createTask('usr_bob', neon.id, fields());

  const workspace = await target.loadProjectWorkspace(neon.slug, 'usr_bob');
  const general = workspace.channels.find((channel) => channel.name === 'current-build');
  if (general) {
    await target.postMessage(
      'usr_bob',
      general.id,
      'Welcome to the Neon Colony current-build room. Pledges need an exact task revision.',
      'seed-1',
    );
  }

  const proposal = await target.createProposal(
    'usr_bob',
    neon.id,
    'Autonomous Alien Ecosystems',
    'Should flora become a simulated ecosystem before combat systems?',
  );
  await target.openVote('usr_bob', proposal.id);

  await target.createRelease('usr_bob', neon.id, {
    title: 'Night Market 0.3',
    tag: 'v0.3.0',
    body: 'Playable district preview.',
  });

  const at = Date.now();
  const jam = await target.createJam('usr_sponsor', {
    slug: 'agentic-game-jam-2026',
    name: 'Agentic Game Jam 2026',
    description: 'Build a playable game with humans and local agents.',
    startsAt: at - 86400_000,
    endsAt: at + 14 * 86400_000,
  });
  await target.addJamTrack('usr_sponsor', jam.id, 'Systems');
  await target.addJamTrack('usr_sponsor', jam.id, 'Narrative');
  await target.addJamTrack('usr_sponsor', jam.id, 'Tools');

  return target;
}

export const DEMO_PASSWORD = PASSWORD;
