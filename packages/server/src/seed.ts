import { type TaskRevisionFields } from '@multiplayer/domain';
import type { AppContract, TrustedSeeding } from './contract.js';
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

/**
 * Loads the demo data. Each demo project gets a connected repository, since a quest is only published
 * with one; `connectRepositories: false` leaves them without, for tests that connect their own.
 */
export async function seedApp<T extends AppContract & TrustedSeeding>(target: T, options: { connectRepositories?: boolean } = {}): Promise<T> {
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
      tagline: 'A collaborative pixel world.',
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

  const connections: string[] = [];
  if (options.connectRepositories !== false) {
    for (const [index, item] of catalog.entries()) {
      const connection = await target.createSeedRepositoryConnection(item.owner, created[index]!.id, {
        ownerLogin: 'tanduna-demo', name: item.slug, providerRepositoryId: 9_000_001 + index,
      });
      connections.push(connection.id);
    }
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

  // The demo draft names its project's repository when there is one, so it can be published as it is.
  await target.createTask('usr_bob', neon.id, fields(connections[0] ? { repositoryId: connections[0] } : {}));

  return target;
}

export const DEMO_PASSWORD = PASSWORD;
