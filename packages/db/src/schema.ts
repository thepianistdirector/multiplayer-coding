import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  customType,
  foreignKey,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  unique,
} from 'drizzle-orm/pg-core';

const epochMs = (name: string) => bigint(name, { mode: 'number' });
const bytea = customType<{ data: Uint8Array }>({ dataType: () => 'bytea' });

export const users = pgTable(
  'users',
  {
    id: text('id').primaryKey(),
    email: text('email').notNull(),
    username: text('username').notNull(),
    displayName: text('display_name').notNull(),
    passwordHash: text('password_hash').notNull(),
    bio: text('bio').notNull().default(''),
    locale: text('locale').notNull().default('en'),
    isPlatformAdmin: boolean('is_platform_admin').notNull().default(false),
    isJamHost: boolean('is_jam_host').notNull().default(false),
    createdAt: epochMs('created_at').notNull(),
    usernameClaimedAt: epochMs('username_claimed_at'),
    // Trusted-role writes only (0015 trigger); null means the address is
    // asserted but unproven, which confers no claim on the account.
    emailVerifiedAt: epochMs('email_verified_at'),
    // When this account last changed hands, and the transaction that did it. Both are
    // trusted columns (0023 trigger). The transaction id is what issue_session compares
    // against, so that the completion which earned the account is not refused by its own
    // transfer while anything decided beforehand is. Declared here because 0021 and 0023
    // added them in SQL and a column the ORM cannot see is drift waiting to be noticed.
    transferredAt: epochMs('transferred_at'),
    transferredXid: bigint('transferred_xid', { mode: 'number' }),
  },
  (table) => [
    uniqueIndex('users_email_idx').on(table.email),
    uniqueIndex('users_username_idx').on(table.username),
    uniqueIndex('users_username_lower_idx').on(sql`lower(${table.username})`),
    // Case-insensitive mailbox identity is load-bearing for OAuth and magic-link
    // matching (0014). Declared here so a schema-first migration cannot drop it.
    uniqueIndex('users_email_lower_idx').on(sql`lower(${table.email})`),
  ],
);

export const profileDetails = pgTable('profile_details', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  skills: jsonb('skills').notNull().default([]),
  links: jsonb('links').notNull().default([]),
});

export const sessions = pgTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    token: text('token').notNull(),
    createdAt: epochMs('created_at').notNull(),
    expiresAt: epochMs('expires_at').notNull(),
    revokedAt: epochMs('revoked_at'),
    lastUsedAt: epochMs('last_used_at'),
    reauthenticatedAt: epochMs('reauthenticated_at'),
    ip: text('ip'),
    userAgent: text('user_agent'),
  },
  (table) => [uniqueIndex('sessions_token_idx').on(table.token)],
);

export const organizations = pgTable(
  'organizations',
  {
    id: text('id').primaryKey(),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    websiteUrl: text('website_url'),
    billingAccountId: text('billing_account_id').notNull(),
    createdAt: epochMs('created_at').notNull(),
  },
  (table) => [uniqueIndex('organizations_slug_idx').on(table.slug)],
);

export const orgMembers = pgTable(
  'org_members',
  {
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role').notNull(),
  },
  (table) => [primaryKey({ columns: [table.organizationId, table.userId] })],
);

export const projects = pgTable(
  'projects',
  {
    betaFree: boolean('beta_free').notNull().default(false),
    id: text('id').primaryKey(),
    organizationId: text('organization_id').references(() => organizations.id, {
      onDelete: 'set null',
    }),
    ownerUserId: text('owner_user_id')
      .notNull()
      .references(() => users.id),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    tagline: text('tagline').notNull(),
    descriptionMarkdown: text('description_markdown').notNull(),
    visibility: text('visibility').notNull(),
    kind: text('kind').notNull(),
    status: text('status').notNull(),
    licenseSpdx: text('license_spdx'),
    coverObjectKey: text('cover_object_key'),
    coverAltText: text('cover_alt_text'),
    campaignLinks: jsonb('campaign_links'),
    campaignStorySections: jsonb('campaign_story_sections'),
    category: text('category').notNull().default('tools'),
    createdAt: epochMs('created_at').notNull(),
    archivedAt: epochMs('archived_at'),
  },
  (table) => [uniqueIndex('projects_slug_idx').on(table.slug)],
);

export const projectRoadmaps = pgTable('project_roadmaps', {
  projectId: text('project_id')
    .primaryKey()
    .references(() => projects.id, { onDelete: 'cascade' }),
  roadmap: jsonb('roadmap').notNull(),
  updatedBy: text('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: epochMs('updated_at').notNull(),
});

export const projectProgressBaselines = pgTable('project_progress_baselines', {
  projectId: text('project_id')
    .primaryKey()
    .references(() => projects.id, { onDelete: 'cascade' }),
  confirmedBy: text('confirmed_by').references(() => users.id, { onDelete: 'set null' }),
  taskCount: integer('task_count').notNull(),
  waveCount: integer('wave_count').notNull(),
  confirmedAt: epochMs('confirmed_at').notNull(),
  scope: jsonb('scope').notNull(),
});

export const projectMedia = pgTable(
  'project_media',
  {
    id: text('id').primaryKey(),
    ownerUserId: text('owner_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    uploadKey: text('upload_key').notNull(),
    projectId: text('project_id').references(() => projects.id, { onDelete: 'cascade' }),
    contentType: text('content_type').notNull(),
    bytes: bytea('bytes').notNull(),
    byteSize: integer('byte_size').notNull(),
    altText: text('alt_text').notNull().default(''),
    caption: text('caption').notNull().default(''),
    isReference: boolean('is_reference').notNull().default(false),
    position: integer('position'),
    createdAt: epochMs('created_at').notNull(),
    expiresAt: epochMs('expires_at'),
    attachedAt: epochMs('attached_at'),
  },
  (table) => [
    uniqueIndex('project_media_owner_upload_key_idx').on(table.ownerUserId, table.uploadKey),
    // SQL migration additionally defers this constraint during gallery reordering.
    unique('project_media_project_position_unique').on(table.projectId, table.position),
    index('project_media_staged_expiry_idx')
      .on(table.ownerUserId, table.expiresAt)
      .where(sql`${table.projectId} IS NULL`),
  ],
);

export const projectMembers = pgTable(
  'project_members',
  {
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    messageJoinPosition: epochMs('message_join_position').notNull(),
    role: text('role').notNull(),
    sponsored: boolean('sponsored').notNull().default(false),
    createdAt: epochMs('created_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.userId] })],
);

export const invites = pgTable(
  'invites',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    role: text('role').notNull(),
    token: text('token').notNull(),
    createdAt: epochMs('created_at').notNull(),
    createdByUserId: text('created_by_user_id').references(() => users.id),
    expiresAt: epochMs('expires_at'),
    acceptedAt: epochMs('accepted_at'),
    acceptedByUserId: text('accepted_by_user_id').references(() => users.id),
    revokedAt: epochMs('revoked_at'),
  },
  (table) => [uniqueIndex('invites_token_idx').on(table.token)],
);

export const follows = pgTable(
  'follows',
  {
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.userId] })],
);

export const channels = pgTable(
  'channels',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    topic: text('topic').notNull().default(''),
    kind: text('kind').notNull(),
  },
  (table) => [unique('channels_id_project_unique').on(table.id, table.projectId)],
);

export const messages = pgTable(
  'messages',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    channelId: text('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'cascade' }),
    authorUserId: text('author_user_id').references(() => users.id, { onDelete: 'set null' }),
    authorType: text('author_type').notNull(),
    body: text('body').notNull(),
    createdAt: epochMs('created_at').notNull(),
    deletedAt: epochMs('deleted_at'),
    nonce: text('nonce').notNull(),
    threadRootId: text('thread_root_id'),
    arrivalPosition: epochMs('arrival_position').notNull(),
  },
  (table) => [
    unique('messages_reaction_scope_unique').on(table.id, table.projectId, table.channelId),
    foreignKey({
      name: 'messages_thread_scope_fk',
      columns: [table.threadRootId, table.projectId, table.channelId],
      foreignColumns: [table.id, table.projectId, table.channelId],
    }).onDelete('cascade'),
    index('messages_thread_page')
      .on(
        table.projectId,
        table.channelId,
        table.threadRootId,
        table.createdAt,
        sql`${table.id} COLLATE "C"`,
      )
      .where(sql`${table.deletedAt} IS NULL`),
    index('messages_root_arrival')
      .on(table.projectId, table.channelId, table.arrivalPosition)
      .where(sql`${table.deletedAt} IS NULL AND ${table.threadRootId} IS NULL`),
    index('messages_root_page')
      .on(table.projectId, table.channelId, table.createdAt, sql`${table.id} COLLATE "C"`)
      .where(sql`${table.deletedAt} IS NULL AND ${table.threadRootId} IS NULL`),
    uniqueIndex('messages_project_arrival_unique').on(table.projectId, table.arrivalPosition),
    index('messages_history_page')
      .on(table.projectId, table.channelId, table.createdAt, sql`${table.id} COLLATE "C"`)
      .where(sql`${table.deletedAt} IS NULL`),
    index('messages_channel_arrival')
      .on(table.projectId, table.channelId, table.arrivalPosition)
      .where(sql`${table.deletedAt} IS NULL`),
    check(
      'messages_arrival_position_check',
      sql`${table.arrivalPosition} BETWEEN 1 AND 9007199254740991`,
    ),
  ],
);

export const threadSubscriptions = pgTable(
  'thread_subscriptions',
  {
    rootMessageId: text('root_message_id').notNull(),
    projectId: text('project_id').notNull(),
    channelId: text('channel_id').notNull(),
    userId: text('user_id').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.rootMessageId, table.userId] }),
    foreignKey({
      columns: [table.rootMessageId, table.projectId, table.channelId],
      foreignColumns: [messages.id, messages.projectId, messages.channelId],
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.projectId, table.userId],
      foreignColumns: [projectMembers.projectId, projectMembers.userId],
    }).onDelete('cascade'),
  ],
);

export const messageReactionVersions = pgTable(
  'message_reaction_versions',
  {
    messageId: text('message_id').primaryKey(),
    projectId: text('project_id').notNull(),
    channelId: text('channel_id').notNull(),
    version: epochMs('version').notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.messageId, table.projectId, table.channelId],
      foreignColumns: [messages.id, messages.projectId, messages.channelId],
    }).onDelete('cascade'),
    check(
      'message_reaction_versions_version_check',
      sql`${table.version} BETWEEN 0 AND 9007199254740991`,
    ),
  ],
);
export const messageReactions = pgTable(
  'message_reactions',
  {
    messageId: text('message_id').notNull(),
    projectId: text('project_id').notNull(),
    channelId: text('channel_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    reactionKey: text('reaction_key').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.messageId, table.userId, table.reactionKey] }),
    foreignKey({
      columns: [table.messageId, table.projectId, table.channelId],
      foreignColumns: [messages.id, messages.projectId, messages.channelId],
    }).onDelete('cascade'),
    check(
      'message_reactions_reaction_key_check',
      sql`${table.reactionKey} IN ('like','heart','celebrate','rocket','eyes','idea')`,
    ),
  ],
);

export const projectMessageCounters = pgTable(
  'project_message_counters',
  {
    projectId: text('project_id')
      .primaryKey()
      .references(() => projects.id, { onDelete: 'cascade' }),
    lastPosition: epochMs('last_position').notNull(),
  },
  (table) => [
    check(
      'project_message_counters_last_position_check',
      sql`${table.lastPosition} BETWEEN 0 AND 9007199254740991`,
    ),
  ],
);

export const channelReadStates = pgTable(
  'channel_read_states',
  {
    projectId: text('project_id').notNull(),
    userId: text('user_id').notNull(),
    channelId: text('channel_id').notNull(),
    readThrough: epochMs('read_through').notNull(),
    updatedAt: epochMs('updated_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.channelId] }),
    foreignKey({
      columns: [table.projectId, table.userId],
      foreignColumns: [projectMembers.projectId, projectMembers.userId],
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.channelId, table.projectId],
      foreignColumns: [channels.id, channels.projectId],
    }).onDelete('cascade'),
    index('channel_read_states_project_user').on(table.projectId, table.userId),
    check(
      'channel_read_states_read_through_check',
      sql`${table.readThrough} BETWEEN 0 AND 9007199254740991`,
    ),
  ],
);

export const proposals = pgTable('proposals', {
  approvedOptionKey: text('approved_option_key'),
  id: text('id').primaryKey(),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  authorUserId: text('author_user_id')
    .notNull()
    .references(() => users.id),
  title: text('title').notNull(),
  body: text('body').notNull(),
  status: text('status').notNull(),
  revision: integer('revision').notNull().default(1),
  pollMode: text('poll_mode').notNull().default('LEGACY_EQUAL'),
  pollPolicy: jsonb('poll_policy')
    .notNull()
    .default(
      sql`'{"baseWeight":1,"roleWeights":{},"roleWeightCap":0,"tenureUnitDays":1,"tenureWeightPerUnit":0,"tenureWeightCap":0,"contributionWeightPerUnit":0,"contributionWeightCap":0,"totalWeightCap":1}'::jsonb`,
    ),
  advisory: jsonb('advisory'),
  voteOpenedAt: epochMs('vote_opened_at'),
  voteSnapshot: jsonb('vote_snapshot')
    .notNull()
    .default(sql`'[]'::jsonb`),
  createdAt: epochMs('created_at').notNull(),
});

export const proposalOptions = pgTable(
  'proposal_options',
  {
    id: text('id').primaryKey(),
    proposalId: text('proposal_id')
      .notNull()
      .references(() => proposals.id, { onDelete: 'cascade' }),
    key: text('option_key').notNull(),
    label: text('label').notNull(),
    explanation: text('explanation').notNull().default(''),
    estimatedTokenMin: bigint('estimated_token_min', { mode: 'number' }),
    estimatedTokenMax: bigint('estimated_token_max', { mode: 'number' }),
    estimateBasis: text('estimate_basis'),
    estimateProvenance: text('estimate_provenance'),
    estimatedDeveloperMinutesMin: bigint('estimated_developer_minutes_min', { mode: 'number' }),
    estimatedDeveloperMinutesMax: bigint('estimated_developer_minutes_max', { mode: 'number' }),
    developerEstimateBasis: text('developer_estimate_basis'),
    developerEstimateProvenance: text('developer_estimate_provenance'),
    risks: jsonb('risks')
      .notNull()
      .default(sql`'[]'::jsonb`),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (table) => [uniqueIndex('proposal_options_proposal_key_idx').on(table.proposalId, table.key)],
);

export const votes = pgTable(
  'votes',
  {
    proposalId: text('proposal_id')
      .notNull()
      .references(() => proposals.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    option: text('option').notNull(),
  },
  (table) => [primaryKey({ columns: [table.proposalId, table.userId] })],
);

export const proposalRevisions = pgTable('proposal_revisions', {
  id: text('id').primaryKey(),
  proposalId: text('proposal_id')
    .notNull()
    .references(() => proposals.id, { onDelete: 'cascade' }),
  revision: integer('revision').notNull(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  createdAt: epochMs('created_at').notNull(),
});

export const tasks = pgTable('tasks', {
  planningRequirements: jsonb('planning_requirements'),
  planningSourceEvidence: jsonb('planning_source_evidence'),
  supersession: jsonb('supersession'),
  id: text('id').primaryKey(),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  status: text('status').notNull(),
  revision: integer('revision').notNull(),
  revisionId: text('revision_id').notNull(),
  revisionHash: text('revision_hash').notNull(),
  fields: jsonb('fields').notNull(),
  claim: jsonb('claim'),
  modelRequirement: jsonb('model_requirement'),
  createdAt: epochMs('created_at').notNull(),
});

export const taskRevisions = pgTable('task_revisions', {
  id: text('id').primaryKey(),
  taskId: text('task_id')
    .notNull()
    .references(() => tasks.id, { onDelete: 'cascade' }),
  revision: integer('revision').notNull(),
  revisionHash: text('revision_hash').notNull(),
  fields: jsonb('fields').notNull(),
  createdAt: epochMs('created_at').notNull(),
});

export const taskPublicationDrafts = pgTable('task_publication_drafts', {
  proposalId: text('proposal_id')
    .primaryKey()
    .references(() => proposals.id, { onDelete: 'cascade' }),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  revision: integer('revision').notNull(),
  plan: jsonb('plan').notNull(),
  updatedBy: text('updated_by')
    .notNull()
    .references(() => users.id),
  updatedAt: epochMs('updated_at').notNull(),
});

export const taskPublications = pgTable('task_publications', {
  id: text('id').primaryKey(),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  proposalId: text('proposal_id')
    .notNull()
    .unique()
    .references(() => proposals.id, { onDelete: 'cascade' }),
  optionKey: text('option_key').notNull(),
  status: text('status').notNull(),
  request: jsonb('request').notNull(),
  review: jsonb('review').notNull(),
  reviewAttempt: jsonb('review_attempt'),
  createdBy: text('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: epochMs('created_at').notNull(),
  publishedAt: epochMs('published_at'),
});

export const taskPublicationEntries = pgTable('task_publication_entries', {
  taskId: text('task_id')
    .primaryKey()
    .references(() => tasks.id, { onDelete: 'cascade' }),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  state: text('state').notNull().default('DRAFT'),
  publicationId: text('publication_id').references(() => taskPublications.id, {
    onDelete: 'cascade',
  }),
  proposalId: text('proposal_id').references(() => proposals.id, { onDelete: 'cascade' }),
  pollVisible: boolean('poll_visible').notNull().default(false),
});

export const buildSlots = pgTable('build_slots', {
  id: text('id').primaryKey(),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  status: text('status').notNull(),
  taskId: text('task_id').references(() => tasks.id, { onDelete: 'set null' }),
  createdAt: epochMs('created_at').notNull(),
});

export const runners = pgTable('runners', {
  id: text('id').primaryKey(),
  ownership: text('ownership').notNull(),
  ownerUserId: text('owner_user_id').references(() => users.id, { onDelete: 'set null' }),
  projectId: text('project_id').references(() => projects.id, { onDelete: 'set null' }),
  name: text('name').notNull(),
  status: text('status').notNull(),
  publicKey: text('public_key').notNull(),
  pairingCodeHash: text('pairing_code_hash'),
  createdAt: epochMs('created_at').notNull(),
});

export const pledges = pgTable('pledges', {
  id: text('id').primaryKey(),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  taskId: text('task_id')
    .notNull()
    .references(() => tasks.id, { onDelete: 'cascade' }),
  taskRevisionHash: text('task_revision_hash').notNull(),
  runnerId: text('runner_id')
    .notNull()
    .references(() => runners.id),
  contributorId: text('contributor_id')
    .notNull()
    .references(() => users.id),
  adapter: text('adapter').notNull(),
  capabilityLabel: text('capability_label').notNull(),
  maxDurationMs: epochMs('max_duration_ms').notNull(),
  maxAttempts: integer('max_attempts').notNull(),
  autoStart: boolean('auto_start').notNull().default(false),
  workspaceWrite: boolean('workspace_write').notNull().default(false),
  networkPolicy: text('network_policy').notNull(),
  status: text('status').notNull(),
  signature: text('signature').notNull(),
  expiresAt: epochMs('expires_at').notNull(),
  createdAt: epochMs('created_at').notNull(),
});

export const manifests = pgTable('manifests', {
  id: text('id').primaryKey(),
  digest: text('digest').notNull(),
  manifest: jsonb('manifest').notNull(),
});

export const runs = pgTable('runs', {
  id: text('id').primaryKey(),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  taskId: text('task_id')
    .notNull()
    .references(() => tasks.id),
  pledgeId: text('pledge_id')
    .notNull()
    .references(() => pledges.id),
  runnerId: text('runner_id')
    .notNull()
    .references(() => runners.id),
  status: text('status').notNull(),
  branch: text('branch'),
  pullRequestId: text('pull_request_id'),
  checkpoint: text('checkpoint'),
  createdAt: epochMs('created_at').notNull(),
});

export const leases = pgTable('leases', {
  id: text('id').primaryKey(),
  pledgeId: text('pledge_id')
    .notNull()
    .references(() => pledges.id, { onDelete: 'cascade' }),
  runId: text('run_id')
    .notNull()
    .references(() => runs.id, { onDelete: 'cascade' }),
  runnerId: text('runner_id')
    .notNull()
    .references(() => runners.id),
  manifestId: text('manifest_id')
    .notNull()
    .references(() => manifests.id),
  manifestDigest: text('manifest_digest').notNull(),
  tokenHash: text('token_hash').notNull(),
  expiresAt: epochMs('expires_at').notNull(),
  claimedAt: epochMs('claimed_at'),
  revokedAt: epochMs('revoked_at'),
});

export const runEvents = pgTable(
  'run_events',
  {
    id: text('id').primaryKey(),
    runId: text('run_id')
      .notNull()
      .references(() => runs.id, { onDelete: 'cascade' }),
    seq: integer('seq').notNull(),
    type: text('type').notNull(),
    body: text('body').notNull(),
    createdAt: epochMs('created_at').notNull(),
  },
  (table) => [uniqueIndex('run_events_run_seq_idx').on(table.runId, table.seq)],
);

export const pulls = pgTable('pulls', {
  id: text('id').primaryKey(),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  number: integer('number').notNull(),
  title: text('title').notNull(),
  draft: boolean('draft').notNull().default(true),
  state: text('state').notNull(),
  htmlUrl: text('html_url').notNull(),
});

export const repositories = pgTable('repositories', {
  id: text('id').primaryKey(),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  externalId: text('external_id'),
  provider: text('provider'),
  installationId: bigint('installation_id', { mode: 'number' }),
  providerRepositoryId: text('provider_repository_id'),
  repositoryNodeId: text('repository_node_id'),
  ownerProviderId: text('owner_provider_id'),
  ownerNodeId: text('owner_node_id'),
  ownerLogin: text('owner_login'),
  fullName: text('full_name'),
  htmlUrl: text('html_url'),
  defaultBranch: text('default_branch'),
  visibility: text('visibility'),
  licenseKey: text('license_key'),
  licenseName: text('license_name'),
  licenseSpdx: text('license_spdx'),
  licenseHtmlUrl: text('license_html_url'),
  licensePath: text('license_path'),
  connectedByUserId: text('connected_by_user_id').references(() => users.id),
  createdAt: epochMs('created_at').notNull(),
  refreshedAt: epochMs('refreshed_at'),
});

export const sourceControlIdentities = pgTable(
  'source_control_identities',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    providerUserId: text('provider_user_id').notNull(),
    providerNodeId: text('provider_node_id').notNull(),
    login: text('login').notNull(),
    createdAt: epochMs('created_at').notNull(),
    refreshedAt: epochMs('refreshed_at').notNull(),
  },
  (table) => [
    uniqueIndex('source_control_identities_provider_user_idx').on(
      table.provider,
      table.providerUserId,
    ),
    uniqueIndex('source_control_identities_user_provider_idx').on(table.userId, table.provider),
  ],
);

export const githubConnectionStates = pgTable('github_connection_states', {
  id: text('id').primaryKey(),
  stateHash: text('state_hash').notNull().unique(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  projectId: text('project_id').references(() => projects.id, { onDelete: 'cascade' }),
  purpose: text('purpose').notNull(),
  createdAt: epochMs('created_at').notNull(),
  expiresAt: epochMs('expires_at').notNull(),
  consumedAt: epochMs('consumed_at'),
});

export const githubRepositoryCandidates = pgTable(
  'github_repository_candidates',
  {
    id: text('id').primaryKey(),
    connectionId: text('connection_id')
      .notNull()
      .references(() => githubConnectionStates.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    projectId: text('project_id').references(() => projects.id, { onDelete: 'cascade' }),
    installationId: bigint('installation_id', { mode: 'number' }).notNull(),
    installationAccountId: bigint('installation_account_id', { mode: 'number' }).notNull(),
    installationAccountNodeId: text('installation_account_node_id').notNull(),
    installationAccountLogin: text('installation_account_login').notNull(),
    repositoryId: bigint('repository_id', { mode: 'number' }).notNull(),
    repositoryNodeId: text('repository_node_id').notNull(),
    name: text('name').notNull(),
    fullName: text('full_name').notNull(),
    ownerId: bigint('owner_id', { mode: 'number' }).notNull(),
    ownerNodeId: text('owner_node_id').notNull(),
    ownerLogin: text('owner_login').notNull(),
    htmlUrl: text('html_url').notNull(),
    defaultBranch: text('default_branch').notNull(),
    visibility: text('visibility').notNull().default('PUBLIC'),
    permissions: jsonb('permissions'),
    expiresAt: epochMs('expires_at').notNull(),
    createdProjectId: text('created_project_id').references(() => projects.id, {
      onDelete: 'cascade',
    }),
    creationInput: jsonb('creation_input'),
  },
  (table) => [
    uniqueIndex('github_repository_candidates_connection_repo_idx').on(
      table.connectionId,
      table.installationId,
      table.repositoryId,
    ),
  ],
);

export const releases = pgTable('releases', {
  id: text('id').primaryKey(),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  tag: text('tag').notNull(),
  body: text('body').notNull(),
  createdAt: epochMs('created_at').notNull(),
});

export const entitlementGrants = pgTable('entitlement_grants', {
  id: text('id').primaryKey(),
  source: text('source').notNull(),
  planKey: text('plan_key').notNull(),
  key: text('key').notNull(),
  value: jsonb('value').notNull(),
  subjectType: text('subject_type').notNull(),
  subjectId: text('subject_id').notNull(),
  startsAt: epochMs('starts_at').notNull(),
  expiresAt: epochMs('expires_at'),
  priority: integer('priority').notNull(),
});

export const creditAccounts = pgTable(
  'credit_accounts',
  {
    id: text('id').primaryKey(),
    ownerType: text('owner_type').notNull(),
    ownerId: text('owner_id').notNull(),
    balanceMicro: bigint('balance_micro', { mode: 'number' }).notNull().default(0),
  },
  (table) => [uniqueIndex('credit_accounts_owner_idx').on(table.ownerType, table.ownerId)],
);

export const creditLedger = pgTable('credit_ledger', {
  id: text('id').primaryKey(),
  accountId: text('account_id')
    .notNull()
    .references(() => creditAccounts.id, { onDelete: 'cascade' }),
  amountMicro: bigint('amount_micro', { mode: 'number' }).notNull(),
  reason: text('reason').notNull(),
  createdAt: epochMs('created_at').notNull(),
  actorUserId: text('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
});

export const messageMentions = pgTable(
  'message_mentions',
  {
    messageId: text('message_id').notNull(),
    projectId: text('project_id').notNull(),
    channelId: text('channel_id').notNull(),
    startUtf16: integer('start_utf16').notNull(),
    endUtf16: integer('end_utf16').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    username: text('username').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.messageId, table.startUtf16] }),
    foreignKey({
      columns: [table.messageId, table.projectId, table.channelId],
      foreignColumns: [messages.id, messages.projectId, messages.channelId],
    }).onDelete('cascade'),
    check('message_mentions_start_utf16_check', sql`${table.startUtf16} >= 0`),
    check('message_mentions_end_utf16_check', sql`${table.endUtf16} > ${table.startUtf16}`),
  ],
);

export const notifications = pgTable(
  'notifications',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    body: text('body').notNull(),
    read: boolean('read').notNull().default(false),
    category: text('category'),
    mentionMessageId: text('mention_message_id').references(() => messages.id, {
      onDelete: 'cascade',
    }),
    replyMessageId: text('reply_message_id').references(() => messages.id, { onDelete: 'cascade' }),
    targetUrl: text('target_url'),
    readAt: epochMs('read_at'),
    archivedAt: epochMs('archived_at'),
    createdAt: epochMs('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('notifications_message_recipient')
      .on(sql`COALESCE(${table.mentionMessageId}, ${table.replyMessageId})`, table.userId)
      .where(sql`${table.mentionMessageId} IS NOT NULL OR ${table.replyMessageId} IS NOT NULL`),
    check(
      'notifications_mention_category',
      sql`${table.mentionMessageId} IS NULL OR (${table.replyMessageId} IS NULL AND ${table.category} IS NOT DISTINCT FROM 'MENTION')`,
    ),
    uniqueIndex('notifications_reply_recipient')
      .on(table.replyMessageId, table.userId)
      .where(sql`${table.replyMessageId} IS NOT NULL`),
    check(
      'notifications_reply_category',
      sql`${table.replyMessageId} IS NULL OR ${table.category} IS NOT DISTINCT FROM 'REPLY'`,
    ),
    index('notifications_inbox_order_idx').on(
      table.userId,
      table.createdAt.desc(),
      table.id.desc(),
    ),
    index('notifications_active_inbox_order_idx')
      .on(table.userId, table.createdAt.desc(), table.id.desc())
      .where(sql`${table.archivedAt} IS NULL`),
  ],
);

export const jams = pgTable(
  'jams',
  {
    id: text('id').primaryKey(),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull(),
    startsAt: epochMs('starts_at').notNull(),
    endsAt: epochMs('ends_at').notNull(),
    sponsorUserId: text('sponsor_user_id')
      .notNull()
      .references(() => users.id),
  },
  (table) => [uniqueIndex('jams_slug_idx').on(table.slug)],
);

export const jamTracks = pgTable('jam_tracks', {
  id: text('id').primaryKey(),
  jamId: text('jam_id')
    .notNull()
    .references(() => jams.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
});

export const jamTeams = pgTable('jam_teams', {
  id: text('id').primaryKey(),
  jamId: text('jam_id')
    .notNull()
    .references(() => jams.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id),
});

export const jamSubmissions = pgTable('jam_submissions', {
  id: text('id').primaryKey(),
  jamId: text('jam_id')
    .notNull()
    .references(() => jams.id, { onDelete: 'cascade' }),
  teamId: text('team_id')
    .notNull()
    .references(() => jamTeams.id, { onDelete: 'cascade' }),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id),
  title: text('title').notNull(),
  demoUrl: text('demo_url').notNull(),
  releaseId: text('release_id'),
});

export const jamScores = pgTable(
  'jam_scores',
  {
    submissionId: text('submission_id')
      .notNull()
      .references(() => jamSubmissions.id, { onDelete: 'cascade' }),
    judgeUserId: text('judge_user_id')
      .notNull()
      .references(() => users.id),
    score: integer('score').notNull(),
    rubric: text('rubric').notNull(),
  },
  (table) => [primaryKey({ columns: [table.submissionId, table.judgeUserId] })],
);

export const webhookDeliveries = pgTable(
  'webhook_deliveries',
  {
    id: text('id').notNull(),
    source: text('source').notNull(),
    receivedAt: epochMs('received_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.source, table.id] })],
);

export const auditLog = pgTable('audit_log', {
  id: text('id').primaryKey(),
  actorUserId: text('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull(),
  createdAt: epochMs('created_at').notNull(),
});

export const emails = pgTable('emails', {
  id: text('id').primaryKey(),
  toAddress: text('to_address').notNull(),
  subject: text('subject').notNull(),
  body: text('body').notNull(),
  createdAt: epochMs('created_at').notNull(),
  sentAt: epochMs('sent_at'),
});

export const outbox = pgTable('outbox', {
  id: text('id').primaryKey(),
  type: text('type').notNull(),
  payload: jsonb('payload').notNull(),
  createdAt: epochMs('created_at').notNull(),
  processedAt: epochMs('processed_at'),
  attempts: integer('attempts').notNull().default(0),
  lastError: text('last_error'),
});

export const oauthIdentities = pgTable(
  'oauth_identities',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    providerUserId: text('provider_user_id').notNull(),
    login: text('login').notNull(),
    createdAt: epochMs('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('oauth_identities_provider_user_idx').on(table.provider, table.providerUserId),
  ],
);

export const oauthStates = pgTable(
  'oauth_states',
  {
    id: text('id').primaryKey(),
    stateHash: text('state_hash').notNull(),
    provider: text('provider').notNull(),
    purpose: text('purpose').notNull(),
    sessionId: text('session_id').references(() => sessions.id, { onDelete: 'set null' }),
    redirectTo: text('redirect_to').notNull(),
    codeVerifier: text('code_verifier').notNull(),
    createdAt: epochMs('created_at').notNull(),
    expiresAt: epochMs('expires_at').notNull(),
    consumedAt: epochMs('consumed_at'),
  },
  (table) => [uniqueIndex('oauth_states_state_hash_idx').on(table.stateHash)],
);

export const magicLinkTokens = pgTable(
  'magic_link_tokens',
  {
    id: text('id').primaryKey(),
    email: text('email').notNull(),
    userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
    purpose: text('purpose').notNull(),
    sessionId: text('session_id').references(() => sessions.id, { onDelete: 'set null' }),
    redirectTo: text('redirect_to').notNull(),
    tokenHash: text('token_hash').notNull(),
    createdAt: epochMs('created_at').notNull(),
    expiresAt: epochMs('expires_at').notNull(),
    consumedAt: epochMs('consumed_at'),
  },
  (table) => [uniqueIndex('magic_link_tokens_token_hash_idx').on(table.tokenHash)],
);

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    createdAt: epochMs('created_at').notNull(),
    expiresAt: epochMs('expires_at').notNull(),
    consumedAt: epochMs('consumed_at'),
  },
  (table) => [uniqueIndex('refresh_tokens_token_hash_idx').on(table.tokenHash)],
);

export const projectJoinLinks = pgTable(
  'project_join_links',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    createdByUserId: text('created_by_user_id')
      .notNull()
      .references(() => users.id),
    createdAt: epochMs('created_at').notNull(),
    expiresAt: epochMs('expires_at').notNull(),
    revokedAt: epochMs('revoked_at'),
  },
  (table) => [uniqueIndex('project_join_links_token_hash_idx').on(table.tokenHash)],
);

export const joinRequests = pgTable(
  'join_requests',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    message: text('message').notNull().default(''),
    status: text('status').notNull(),
    createdAt: epochMs('created_at').notNull(),
    decidedAt: epochMs('decided_at'),
    decidedByUserId: text('decided_by_user_id').references(() => users.id),
  },
  (table) => [
    // Uniqueness only among PENDING rows: a user may re-request after a denial.
    uniqueIndex('join_requests_pending_idx')
      .on(table.projectId, table.userId)
      .where(sql`${table.status} = 'PENDING'`),
  ],
);

export const taskQuestions = pgTable(
  'task_questions',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    taskId: text('task_id')
      .notNull()
      .references(() => tasks.id),
    channelId: text('channel_id')
      .notNull()
      .references(() => channels.id),
    taskRevisionId: text('task_revision_id').notNull(),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: epochMs('created_at').notNull(),
    input: jsonb('input').notNull(),
  },
  (table) => [
    uniqueIndex('task_question_nonce').on(
      table.projectId,
      table.createdBy,
      sql`(${table.input}->>'nonce')`,
    ),
    index('task_questions_page').on(table.projectId, table.taskId, table.createdAt, table.id),
  ],
);
export const taskQuestionDecisions = pgTable(
  'task_question_decisions',
  {
    id: text('id').primaryKey(),
    questionId: text('question_id')
      .notNull()
      .references(() => taskQuestions.id),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    sequence: integer('sequence').notNull(),
    recordedBy: text('recorded_by')
      .notNull()
      .references(() => users.id),
    recordedAt: epochMs('recorded_at').notNull(),
    disposition: text('disposition').notNull(),
    answer: text('answer').notNull(),
    input: jsonb('input').notNull(),
    citation: jsonb('citation'),
  },
  (table) => [
    unique().on(table.questionId, table.sequence),
    uniqueIndex('task_question_decision_nonce').on(
      table.questionId,
      table.recordedBy,
      sql`(${table.input}->>'nonce')`,
    ),
  ],
);

export const projectNeeds = pgTable(
  'project_needs',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    creatorActorId: text('creator_actor_id').notNull(),
    requestKey: text('request_key').notNull(),
    creationContent: jsonb('creation_content').notNull(),
    kind: text('kind').notNull(),
    status: text('status').notNull(),
    summary: text('summary').notNull(),
    skills: text('skills').array().notNull(),
    skillKeys: text('skill_keys').array().notNull(),
    destinationKind: text('destination_kind').notNull(),
    destinationId: text('destination_id'),
    revision: integer('revision').notNull(),
    createdAt: epochMs('created_at').notNull(),
    updatedAt: epochMs('updated_at').notNull(),
  },
  (table) => [
    unique('project_needs_project_id_creator_actor_id_request_key_key').on(
      table.projectId,
      table.creatorActorId,
      table.requestKey,
    ),
    index('project_needs_project_status_page').on(
      table.projectId,
      table.status,
      table.createdAt.desc(),
      sql`${table.id} COLLATE "C" DESC`,
    ),
    index('project_needs_open_page')
      .on(table.createdAt.desc(), sql`${table.id} COLLATE "C" DESC`)
      .where(sql`${table.status} = 'OPEN'`),
    index('project_needs_skill_keys').using('gin', table.skillKeys),
    check(
      'project_needs_kind_check',
      sql`${table.kind} IN ('DEVELOPMENT','DESIGN','DOCUMENTATION','TESTING','OTHER')`,
    ),
    check('project_needs_status_check', sql`${table.status} IN ('OPEN','FILLED','CLOSED')`),
    check('project_needs_revision_check', sql`${table.revision} >= 1`),
    check('project_needs_summary_check', sql`char_length(${table.summary}) BETWEEN 1 AND 500`),
    check(
      'project_needs_destination_kind_check',
      sql`${table.destinationKind} IN ('PROJECT','TASK','PROPOSAL','CHANNEL')`,
    ),
    check(
      'project_needs_destination_check',
      sql`(${table.destinationKind} = 'PROJECT' AND ${table.destinationId} IS NULL) OR (${table.destinationKind} <> 'PROJECT' AND ${table.destinationId} IS NOT NULL AND char_length(${table.destinationId}) BETWEEN 1 AND 200 AND ${table.destinationId} ~ '^[A-Za-z0-9][A-Za-z0-9._:-]*$')`,
    ),
    check(
      'project_needs_id_check',
      sql`char_length(${table.id}) BETWEEN 1 AND 200 AND ${table.id} ~ '^[A-Za-z0-9][A-Za-z0-9._:-]*$'`,
    ),
    check(
      'project_needs_request_key_check',
      sql`char_length(${table.requestKey}) BETWEEN 8 AND 200 AND ${table.requestKey} ~ '^[A-Za-z0-9][A-Za-z0-9._:-]*$'`,
    ),
    check('project_needs_created_at_check', sql`${table.createdAt} BETWEEN 0 AND 9007199254740991`),
    check('project_needs_updated_at_check', sql`${table.updatedAt} BETWEEN 0 AND 9007199254740991`),
  ],
);

/** Gauntlet v0 (0059): per-quest size rules and the verdict for each pull request that names a quest. */
export const questGauntletSettings = pgTable(
  'quest_gauntlet_settings',
  {
    taskId: text('task_id')
      .primaryKey()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    sizeClass: text('size_class').notNull(),
    maxChangedLines: integer('max_changed_lines'),
    budgetReason: text('budget_reason'),
    updatedBy: text('updated_by')
      .notNull()
      .references(() => users.id),
    updatedAt: epochMs('updated_at').notNull(),
  },
  (table) => [
    index('quest_gauntlet_settings_project_idx').on(table.projectId),
    check('quest_gauntlet_settings_size_class_check', sql`${table.sizeClass} IN ('S','M','L')`),
  ],
);

export const gauntletPulls = pgTable(
  'gauntlet_pulls',
  {
    id: text('id').primaryKey(),
    provider: text('provider').notNull(),
    providerRepositoryId: text('provider_repository_id').notNull(),
    pullNumber: integer('pull_number').notNull(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    connectionId: text('connection_id')
      .notNull()
      .references(() => repositories.id, { onDelete: 'cascade' }),
    taskId: text('task_id').references(() => tasks.id, { onDelete: 'set null' }),
    /** Migration 0081: only the project's quest rule brought this pull request in. */
    byRule: boolean('by_rule').notNull().default(false),
    linkedTaskIds: text('linked_task_ids')
      .array()
      .notNull()
      .default(sql`'{}'`),
    title: text('title').notNull(),
    htmlUrl: text('html_url').notNull(),
    pullState: text('pull_state').notNull(),
    draft: boolean('draft').notNull(),
    headSha: text('head_sha').notNull(),
    authorLogin: text('author_login'),
    authorProviderUserId: text('author_provider_user_id'),
    status: text('status'),
    checks: jsonb('checks')
      .notNull()
      .default(sql`'[]'`),
    changedLines: integer('changed_lines'),
    budget: integer('budget'),
    evaluatedSha: text('evaluated_sha'),
    requestedAt: epochMs('requested_at').notNull(),
    evaluatedAt: epochMs('evaluated_at'),
    evaluationError: text('evaluation_error'),
    checkRunId: text('check_run_id'),
    checkRunSha: text('check_run_sha'),
    publishState: text('publish_state').notNull(),
    publishError: text('publish_error'),
    publishedAt: epochMs('published_at'),
    createdAt: epochMs('created_at').notNull(),
    updatedAt: epochMs('updated_at').notNull(),
    leaseHolder: text('lease_holder'),
    leaseUntil: epochMs('lease_until'),
    rerunSeq: bigint('rerun_seq', { mode: 'number' }),
    rerunAttemptSeq: bigint('rerun_attempt_seq', { mode: 'number' }),
    rerunAttemptBase: text('rerun_attempt_base'),
    requestSeq: bigint('request_seq', { mode: 'number' }).notNull().default(0),
    evaluatedSeq: bigint('evaluated_seq', { mode: 'number' }).notNull().default(0),
  },
  (table) => [
    unique('gauntlet_pulls_provider_provider_repository_id_pull_number_key').on(
      table.provider,
      table.providerRepositoryId,
      table.pullNumber,
    ),
    index('gauntlet_pulls_project_idx').on(table.projectId),
    index('gauntlet_pulls_connection_idx').on(table.connectionId),
    index('gauntlet_pulls_head_idx').on(table.provider, table.providerRepositoryId, table.headSha),
    check('gauntlet_pulls_status_check', sql`${table.status} IN ('PASSED','BOUNCED','PENDING')`),
    check(
      'gauntlet_pulls_publish_state_check',
      sql`${table.publishState} IN ('NONE','PENDING','PUBLISHED','FAILED')`,
    ),
  ],
);

export const questRecords = pgTable(
  'quest_records',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    projectId: text('project_id').notNull(),
    taskId: text('task_id').notNull(),
    provider: text('provider').notNull(),
    providerRepositoryId: text('provider_repository_id').notNull(),
    pullNumber: integer('pull_number').notNull(),
    htmlUrl: text('html_url').notNull(),
    mergedSha: text('merged_sha').notNull(),
    mergedAt: bigint('merged_at', { mode: 'number' }).notNull(),
    recordedAt: bigint('recorded_at', { mode: 'number' }).notNull(),
  },
  (table) => [
    unique('quest_records_provider_provider_repository_id_pull_number_key').on(
      table.provider,
      table.providerRepositoryId,
      table.pullNumber,
    ),
    index('quest_records_user_idx').on(table.userId, table.recordedAt),
  ],
);

/** Migration 0081. No row means the project does not require a quest. */
export const gauntletProjectRules = pgTable('gauntlet_project_rules', {
  projectId: text('project_id')
    .primaryKey()
    .references(() => projects.id, { onDelete: 'cascade' }),
  requireQuest: boolean('require_quest').notNull(),
  updatedBy: text('updated_by')
    .notNull()
    .references(() => users.id),
  updatedAt: epochMs('updated_at').notNull(),
});

export const schema = {
  gauntletProjectRules,
  projectNeeds,
  questRecords,
  questGauntletSettings,
  gauntletPulls,
  taskQuestions,
  taskQuestionDecisions,
  profileDetails,
  users,
  sessions,
  organizations,
  orgMembers,
  projects,
  projectMedia,
  projectProgressBaselines,
  projectRoadmaps,
  projectMembers,
  invites,
  follows,
  channels,
  messages,
  messageMentions,
  threadSubscriptions,
  messageReactions,
  messageReactionVersions,
  projectMessageCounters,
  channelReadStates,
  proposals,
  proposalOptions,
  votes,
  proposalRevisions,
  tasks,
  taskRevisions,
  taskPublicationDrafts,
  taskPublications,
  taskPublicationEntries,
  buildSlots,
  runners,
  pledges,
  manifests,
  leases,
  runs,
  runEvents,
  pulls,
  repositories,
  sourceControlIdentities,
  githubConnectionStates,
  githubRepositoryCandidates,
  releases,
  entitlementGrants,
  creditAccounts,
  creditLedger,
  notifications,
  jams,
  jamTracks,
  jamTeams,
  jamSubmissions,
  jamScores,
  webhookDeliveries,
  auditLog,
  emails,
  outbox,
  oauthIdentities,
  oauthStates,
  magicLinkTokens,
  refreshTokens,
  projectJoinLinks,
  joinRequests,
};

export const TENANT_TABLES = [
  'users',
  'profile_details',
  'task_questions',
  'task_question_decisions',
  'sessions',
  'session_recovery_fences',
  'external_session_links',
  'external_session_ends',
  'provider_spend',
  'organizations',
  'org_members',
  'projects',
  'project_media',
  'project_needs',
  'quest_gauntlet_settings',
  'gauntlet_project_rules',
  'gauntlet_pulls',
  'project_progress_baselines',
  'project_roadmaps',
  'project_members',
  'invites',
  'follows',
  'channels',
  'messages',
  'message_mentions',
  'thread_subscriptions',
  'project_message_counters',
  'channel_read_states',
  'message_reactions',
  'message_reaction_versions',
  'proposals',
  'proposal_options',
  'votes',
  'proposal_revisions',
  'tasks',
  'task_revisions',
  'task_publication_drafts',
  'task_publications',
  'task_publication_entries',
  'build_slots',
  'runners',
  'pledges',
  'manifests',
  'leases',
  'runs',
  'run_events',
  'pulls',
  'repositories',
  'source_control_identities',
  'github_connection_states',
  'github_repository_candidates',
  'releases',
  'entitlement_grants',
  'credit_accounts',
  'credit_ledger',
  'notifications',
  'jams',
  'jam_tracks',
  'jam_teams',
  'jam_submissions',
  'jam_scores',
  'webhook_deliveries',
  'audit_log',
  'emails',
  'outbox',
  'oauth_identities',
  'oauth_states',
  'magic_link_tokens',
  'refresh_tokens',
  'project_join_links',
  'join_requests',
] as const;
