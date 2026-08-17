import {
  grantFromPlan,
  hashTaskRevision,
  type TaskRevisionFields,
} from '@multiplayer/domain';
import { createId } from './ids.js';
import { hashPassword, MultiplayerApp } from './app.js';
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

export async function seedApp(app = new MultiplayerApp(emptyDatabase())): Promise<MultiplayerApp> {
  const at = Date.now();
  const users = [
    ['alice', 'alice@local.test', 'Alice Builder', false],
    ['bob', 'bob@local.test', 'Bob Maintainer', false],
    ['founder', 'founder@local.test', 'Founder Chen', false],
    ['sponsor', 'sponsor@local.test', 'Sable Sponsor', false],
    ['moderator', 'moderator@local.test', 'Mod Rivera', true],
    ['observer', 'observer@local.test', 'Omar Observer', false],
    ['reviewer', 'reviewer@local.test', 'Rae Reviewer', false],
    ['private-member', 'member@aster.test', 'Aster Member', false],
  ] as const;

  const passwordHash = hashPassword(PASSWORD);
  for (const [username, email, displayName, isPlatformAdmin] of users) {
    app.db.users.push({
      id: `usr_${username}`,
      email,
      username,
      displayName,
      passwordHash,
      bio: `${displayName} on MULTIPLAYER`,
      locale: 'en',
      isPlatformAdmin,
      isJamHost: username === 'sponsor',
      createdAt: at,
    });
    app.db.grants.push(
      ...grantFromPlan({
        id: createId('grn'),
        source: 'personal_plan',
        planKey: username === 'bob' ? 'builder_plus' : 'personal_free',
        subjectType: 'user',
        subjectId: `usr_${username}`,
        startsAt: 0,
        expiresAt: null,
      }),
    );
  }

  const org = app.createOrganization('usr_founder', { name: 'Aster Labs', slug: 'aster-labs' });
  app.applyPlan('usr_founder', 'organization', org.id, 'project_scale');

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
      app.createProject(item.owner, {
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

  const aster = app.createProject('usr_founder', {
    name: 'Project Aster',
    slug: 'project-aster',
    tagline: 'Private commercial launch system.',
    descriptionMarkdown: 'Invite-only. Not discoverable.',
    visibility: 'PRIVATE',
    kind: 'PRIVATE_COMMERCIAL',
    organizationId: org.id,
    category: 'startup',
  });
  app.applyPlan('usr_founder', 'project', aster.id, 'project_scale');

  const neon = created[0]!;
  app.db.projectMembers.push({
    projectId: neon.id,
    userId: 'usr_reviewer',
    role: 'REVIEWER',
    sponsored: false,
    createdAt: at,
  });
  app.db.projectMembers.push({
    projectId: neon.id,
    userId: 'usr_observer',
    role: 'OBSERVER',
    sponsored: false,
    createdAt: at,
  });

  const flora = fields();
  const revisionHash = await hashTaskRevision(flora);
  app.db.tasks.push({
    id: 'tsk_flora',
    projectId: neon.id,
    title: flora.title,
    status: 'READY',
    revision: 4,
    revisionId: 'trev_4',
    revisionHash,
    fields: flora,
    createdAt: at,
  });

  const general = app.db.channels.find((c) => c.projectId === neon.id && c.name === 'current-build');
  if (general) {
    app.db.messages.push({
      id: createId('msg'),
      projectId: neon.id,
      channelId: general.id,
      authorUserId: 'usr_bob',
      authorType: 'HUMAN',
      body: 'Welcome to the Neon Colony current-build room. Pledges need an exact task revision.',
      createdAt: at,
      deletedAt: null,
      nonce: 'seed-1',
    });
  }

  app.db.proposals.push({
    id: 'prp_eco',
    projectId: neon.id,
    authorUserId: 'usr_bob',
    title: 'Autonomous Alien Ecosystems',
    body: 'Should flora become a simulated ecosystem before combat systems?',
    status: 'VOTING',
    revision: 1,
    createdAt: at,
  });

  app.db.releases.push({
    id: createId('rel'),
    projectId: neon.id,
    title: 'Night Market 0.3',
    tag: 'v0.3.0',
    body: 'Playable district preview.',
    createdAt: at,
  });

  const jam = app.createJam('usr_sponsor', {
    slug: 'agentic-game-jam-2026',
    name: 'Agentic Game Jam 2026',
    description: 'Build a playable game with humans and local agents.',
    startsAt: at - 86400_000,
    endsAt: at + 14 * 86400_000,
  });
  app.addJamTrack('usr_sponsor', jam.id, 'Systems');
  app.addJamTrack('usr_sponsor', jam.id, 'Narrative');
  app.addJamTrack('usr_sponsor', jam.id, 'Tools');

  return app;
}

export const DEMO_PASSWORD = PASSWORD;
