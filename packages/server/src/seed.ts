import { type TaskRevisionFields } from '@multiplayer/domain';
import { MultiplayerApp } from './app.js';
import type { AppContract } from './contract.js';
import { emptyDatabase } from './models.js';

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
export async function seedApp<T extends AppContract>(app: T): Promise<T>;
export async function seedApp(app?: AppContract): Promise<AppContract> {
  const target = app ?? new MultiplayerApp(emptyDatabase());
  const users = [
    ['alice', 'alice@local.test', 'Alice Builder', false, false],
    ['bob', 'bob@local.test', 'Bob Maintainer', false, false],
    ['founder', 'founder@local.test', 'Founder Chen', false, false],
    ['sponsor', 'sponsor@local.test', 'Sable Sponsor', false, true],
    ['moderator', 'moderator@local.test', 'Mod Rivera', true, false],
    ['observer', 'observer@local.test', 'Omar Observer', false, false],
    ['reviewer', 'reviewer@local.test', 'Rae Reviewer', false, false],
    ['private-member', 'member@aster.test', 'Aster Member', false, false],
  ] as const;

  for (const [username, email, displayName, isPlatformAdmin, isJamHost] of users) {
    await target.createLocalUser({
      id: `usr_${username}`,
      email,
      username,
      displayName,
      password: PASSWORD,
      bio: `${displayName} on MULTIPLAYER`,
      isPlatformAdmin,
      isJamHost,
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
      await target.createProject(item.owner, {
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

  const aster = await target.createProject('usr_founder', {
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
