#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const argumentsList = process.argv.slice(2);
const hasFlag = (flag) => argumentsList.includes(flag);
const valueFor = (flag) => {
  const index = argumentsList.indexOf(flag);
  return index >= 0 ? argumentsList[index + 1] : undefined;
};

const apply = hasFlag('--apply');
const sourceOnly = hasFlag('--source-only');
const renderInitialSql = hasFlag('--render-initial-sql');
if ([apply, sourceOnly, renderInitialSql].filter(Boolean).length > 1) {
  throw new Error('--apply, --source-only, and --render-initial-sql are mutually exclusive');
}

if (hasFlag('--help')) {
  console.log(`Usage:
  node scripts/upsert-public-beta-campaigns.mjs --source-only
  node --loader ./scripts/typescript-loader.mjs scripts/upsert-public-beta-campaigns.mjs --render-initial-sql --owner-id <user-id>
  DATABASE_URL=... node --loader ./scripts/typescript-loader.mjs scripts/upsert-public-beta-campaigns.mjs --owner-id <user-id>
  DATABASE_URL=... node --loader ./scripts/typescript-loader.mjs scripts/upsert-public-beta-campaigns.mjs --owner-id <user-id> --apply

Options:
  --source <path>           Override the campaign JSON source.
  --repository-root <path>  Load Tanduna's existing TypeScript/PG APIs from this source root.
  --owner-id <user-id>      Required existing owner account. OWNER_USER_ID is equivalent.
  --source-only             Validate content without loading code or connecting to PostgreSQL.
  --render-initial-sql      Print a guarded initial-import transaction for Supabase execute_sql.
  --apply                   Commit the checked four-campaign transaction. Omit for read-only check mode.`);
  process.exit(0);
}

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const sourceFile = path.resolve(
  valueFor('--source') ?? path.join(scriptDirectory, '..', 'docs', 'product', 'community-project-drafts.json'),
);
const repositoryRoot = path.resolve(valueFor('--repository-root') ?? path.join(scriptDirectory, '..'));
const ownerUserId = (valueFor('--owner-id') ?? process.env.OWNER_USER_ID ?? '').trim();
const databaseUrl = process.env.DATABASE_URL;

const slugs = ['commonwild', 'motion-foundry', 'lore-commons', 'patchwork-studio'];
const licenseSpdx = 'AGPL-3.0';
const repositoryOwner = 'thepianistdirector';
const channelNames = ['general', 'current-build', 'proposals', 'releases'];
const grantKeys = [
  'active_build_slots',
  'concurrent_local_runs',
  'connected_repositories',
  'attachment_bytes',
  'max_attachment_bytes',
  'run_event_retention_days',
  'raw_artifact_retention_days',
  'sponsored_builder_slots',
  'project_runner',
];

function requiredText(value, field) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${field} must be non-empty text`);
  }
  return value.trim();
}

function objectValue(value, field) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${field} must be an object`);
  }
  return value;
}

function textArray(value, field, { nonEmpty = false } = {}) {
  if (!Array.isArray(value) || (nonEmpty && value.length === 0)) {
    throw new Error(`${field} must be ${nonEmpty ? 'a non-empty' : 'an'} array`);
  }
  return value.map((item, index) => requiredText(item, `${field}.${index}`));
}

function token(value) {
  return value.replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '').toLowerCase();
}

function repositoryUrl(slug) {
  return `https://github.com/${repositoryOwner}/${slug}`;
}

function idsFor(campaign) {
  const prefix = `concept_${token(campaign.project.slug)}`;
  return {
    projectId: `prj_${prefix}`,
    creditAccountId: `cred_${prefix}`,
    auditId: `aud_${prefix}`,
    channelIds: channelNames.map((name) => `chn_${prefix}_${token(name)}`),
    taskIds: campaign.tasks.map((_, index) => `tsk_${prefix}_${String(index + 1).padStart(3, '0')}`),
    revisionIds: campaign.tasks.map(
      (_, index) => `trev_${prefix}_${String(index + 1).padStart(3, '0')}`,
    ),
    proposalId: `prp_${prefix}_planning`,
    optionIds: campaign.discussionPoll.options.map(
      (_, index) => `opt_${prefix}_${String(index + 1).padStart(2, '0')}`,
    ),
    grantIds: grantKeys.map((key) => `grn_${prefix}_${token(key)}`),
  };
}

function taskRevisionFields(task) {
  return {
    title: task.title,
    goal: task.goal,
    body: task.body,
    acceptanceCriteria: task.acceptanceCriteria,
    repositoryId: task.repositoryId,
    baseSha: task.baseSha,
    allowedPaths: task.allowedPaths,
    prohibitedPaths: task.prohibitedPaths,
    requiredCommands: task.requiredCommands,
    networkPolicy: task.networkPolicy,
    secretScope: task.secretScope,
    maxExecutionPermissions: task.maxExecutionPermissions,
    expectedArtifactType: task.expectedArtifactType,
  };
}

function validateCampaign(raw, expectedSlug, index) {
  const record = objectValue(raw, `campaigns.${index}`);
  const project = objectValue(record.project, `${expectedSlug}.project`);
  const campaign = objectValue(record.campaign, `${expectedSlug}.campaign`);
  const expectedRepositoryUrl = repositoryUrl(expectedSlug);

  if (project.slug !== expectedSlug) throw new Error(`Expected campaign slug ${expectedSlug}`);
  if (project.visibility !== 'PUBLIC' || project.kind !== 'OPEN_SOURCE') {
    throw new Error(`${expectedSlug} must remain PUBLIC and OPEN_SOURCE`);
  }
  if (project.licenseSpdx !== licenseSpdx) {
    throw new Error(`${expectedSlug} must declare ${licenseSpdx}`);
  }
  requiredText(project.name, `${expectedSlug}.project.name`);
  requiredText(project.tagline, `${expectedSlug}.project.tagline`);
  const projectDescription = requiredText(
    project.descriptionMarkdown,
    `${expectedSlug}.project.descriptionMarkdown`,
  );
  requiredText(project.category, `${expectedSlug}.project.category`);
  if (
    !projectDescription.includes(expectedRepositoryUrl) ||
    !/no product code|no product implementation/i.test(projectDescription) ||
    !/crowdfunding is not open/i.test(projectDescription)
  ) {
    throw new Error(`${expectedSlug} description must state the repository and from-zero status`);
  }

  if (campaign.coverAltText !== null) {
    requiredText(campaign.coverAltText, `${expectedSlug}.campaign.coverAltText`);
  }
  if (!Array.isArray(campaign.links) || campaign.links.length !== 2) {
    throw new Error(`${expectedSlug} must have repository and license links`);
  }
  const expectedLinks = [
    expectedRepositoryUrl,
    `${expectedRepositoryUrl}/blob/main/LICENSE`,
  ];
  for (const [linkIndex, rawLink] of campaign.links.entries()) {
    const link = objectValue(rawLink, `${expectedSlug}.campaign.links.${linkIndex}`);
    requiredText(link.label, `${expectedSlug}.campaign.links.${linkIndex}.label`);
    if (link.url !== expectedLinks[linkIndex]) {
      throw new Error(`${expectedSlug} campaign link ${linkIndex + 1} is not canonical`);
    }
  }
  if (!Array.isArray(campaign.storySections) || campaign.storySections.length === 0) {
    throw new Error(`${expectedSlug} storySections must be non-empty`);
  }
  for (const [sectionIndex, rawSection] of campaign.storySections.entries()) {
    const section = objectValue(rawSection, `${expectedSlug}.campaign.storySections.${sectionIndex}`);
    requiredText(section.heading, `${expectedSlug}.campaign.storySections.${sectionIndex}.heading`);
    requiredText(section.bodyMarkdown, `${expectedSlug}.campaign.storySections.${sectionIndex}.bodyMarkdown`);
  }
  const stage = campaign.storySections[0];
  if (
    stage.heading !== 'Project stage' ||
    !stage.bodyMarkdown.startsWith('In preparation') ||
    !stage.bodyMarkdown.includes(expectedRepositoryUrl) ||
    !stage.bodyMarkdown.includes(licenseSpdx) ||
    !/no product code|no product implementation/i.test(stage.bodyMarkdown) ||
    !/crowdfunding is not open/i.test(stage.bodyMarkdown)
  ) {
    throw new Error(`${expectedSlug} first story section must carry current preparation facts`);
  }

  if (!Array.isArray(record.tasks) || record.tasks.length !== 6) {
    throw new Error(`${expectedSlug} must contain exactly six tasks`);
  }
  for (const [taskIndex, rawTask] of record.tasks.entries()) {
    const task = objectValue(rawTask, `${expectedSlug}.tasks.${taskIndex}`);
    if (task.status !== 'BACKLOG') throw new Error(`${expectedSlug} source tasks must be BACKLOG`);
    requiredText(task.title, `${expectedSlug}.tasks.${taskIndex}.title`);
    requiredText(task.goal, `${expectedSlug}.tasks.${taskIndex}.goal`);
    const body = requiredText(task.body, `${expectedSlug}.tasks.${taskIndex}.body`);
    if (
      !body.includes(expectedRepositoryUrl) ||
      !/no product implementation/i.test(body) ||
      !/not ready for agent execution/i.test(body)
    ) {
      throw new Error(`${expectedSlug} task ${taskIndex + 1} must state current readiness`);
    }
    textArray(task.acceptanceCriteria, `${expectedSlug}.tasks.${taskIndex}.acceptanceCriteria`, {
      nonEmpty: true,
    });
    if (task.repositoryId !== null || task.baseSha !== null) {
      throw new Error(`${expectedSlug} task ${taskIndex + 1} must remain unconnected`);
    }
    textArray(task.allowedPaths, `${expectedSlug}.tasks.${taskIndex}.allowedPaths`);
    textArray(task.prohibitedPaths, `${expectedSlug}.tasks.${taskIndex}.prohibitedPaths`);
    if (
      textArray(task.requiredCommands, `${expectedSlug}.tasks.${taskIndex}.requiredCommands`).length !== 0 ||
      task.networkPolicy !== 'none' ||
      textArray(task.secretScope, `${expectedSlug}.tasks.${taskIndex}.secretScope`).length !== 0 ||
      textArray(task.maxExecutionPermissions, `${expectedSlug}.tasks.${taskIndex}.maxExecutionPermissions`)
        .length !== 0 ||
      task.expectedArtifactType !== null
    ) {
      throw new Error(`${expectedSlug} task ${taskIndex + 1} exceeds inert planning defaults`);
    }
  }

  const poll = objectValue(record.discussionPoll, `${expectedSlug}.discussionPoll`);
  requiredText(poll.title, `${expectedSlug}.discussionPoll.title`);
  requiredText(poll.body, `${expectedSlug}.discussionPoll.body`);
  if (!Array.isArray(poll.options) || poll.options.length !== 3) {
    throw new Error(`${expectedSlug} discussion poll must have three options`);
  }
  for (const [optionIndex, rawOption] of poll.options.entries()) {
    const option = objectValue(rawOption, `${expectedSlug}.discussionPoll.options.${optionIndex}`);
    requiredText(option.key, `${expectedSlug}.discussionPoll.options.${optionIndex}.key`);
    requiredText(option.label, `${expectedSlug}.discussionPoll.options.${optionIndex}.label`);
    requiredText(option.explanation, `${expectedSlug}.discussionPoll.options.${optionIndex}.explanation`);
    textArray(option.risks, `${expectedSlug}.discussionPoll.options.${optionIndex}.risks`);
    if (option.estimatedTokens !== null || option.estimatedDeveloperMinutes !== null) {
      throw new Error(`${expectedSlug} poll estimates must remain unknown`);
    }
  }
  if (poll.advisory !== null || Object.keys(objectValue(poll.policy, `${expectedSlug}.policy`)).length) {
    throw new Error(`${expectedSlug} poll must remain an unopened discussion draft`);
  }
  return record;
}

const source = JSON.parse(await readFile(sourceFile, 'utf8'));
if (source?.version !== 1 || !Array.isArray(source.campaigns) || source.campaigns.length !== 4) {
  throw new Error('Expected a version 1 source with exactly four campaigns');
}
const records = source.campaigns.map((raw, index) => ({
  campaign: validateCampaign(raw, slugs[index], index),
  ids: idsFor(raw),
}));

const sourcePlan = {
  source: sourceFile,
  ownerUserId: sourceOnly ? null : ownerUserId,
  totals: { projects: 4, tasks: 24, discussionPolls: 4, pollOptions: 12 },
  licenseSpdx,
  repositories: records.map(({ campaign, ids }) => ({
    slug: campaign.project.slug,
    projectId: ids.projectId,
    repositoryUrl: repositoryUrl(campaign.project.slug),
  })),
};

if (sourceOnly) {
  console.log(JSON.stringify({ mode: 'source-only', ...sourcePlan }, null, 2));
  process.exit(0);
}
if (!ownerUserId) throw new Error('--owner-id or OWNER_USER_ID is required');
const domain = await import(pathToFileURL(path.join(repositoryRoot, 'packages', 'domain', 'src', 'index.ts')).href);
if (JSON.stringify(Object.keys(domain.PLAN_DEFINITIONS.project_free.entitlements)) !== JSON.stringify(grantKeys)) {
  throw new Error('project_free entitlement keys changed; review this importer before use');
}
for (const record of records) record.poll = domain.normalizeProposalPoll(record.campaign.discussionPoll);

async function loadOwner(connection, lock = false) {
  const result = await connection.query(
    `SELECT id, username, display_name FROM users WHERE id = $1${lock ? ' FOR UPDATE' : ''}`,
    [ownerUserId],
  );
  if (result.rows.length !== 1) {
    throw new Error(`OWNER_USER_ID must identify one existing account; found ${result.rows.length}`);
  }
  return result.rows[0];
}

async function loadProjectState(connection, record, lock = false) {
  const { campaign, ids } = record;
  const result = await connection.query(
    `SELECT id, slug, owner_user_id, status, license_spdx
       FROM projects
      WHERE id = $1 OR slug = $2${lock ? ' FOR UPDATE' : ''}`,
    [ids.projectId, campaign.project.slug],
  );
  if (result.rows.length === 0) return { state: 'absent' };
  if (result.rows.length !== 1) throw new Error(`${campaign.project.slug} id and slug resolve to different rows`);
  const project = result.rows[0];
  if (
    project.id !== ids.projectId ||
    project.slug !== campaign.project.slug ||
    project.owner_user_id !== ownerUserId
  ) {
    throw new Error(`${campaign.project.slug} does not match its deterministic ID and supplied owner`);
  }

  const [members, tasks, proposals, options] = await Promise.all([
    connection.query('SELECT user_id, role FROM project_members WHERE project_id = $1', [ids.projectId]),
    connection.query(
      'SELECT id, status, revision, revision_id FROM tasks WHERE project_id = $1 ORDER BY id',
      [ids.projectId],
    ),
    connection.query(
      'SELECT id, status, poll_mode FROM proposals WHERE project_id = $1 ORDER BY id',
      [ids.projectId],
    ),
    connection.query(
      `SELECT id FROM proposal_options WHERE proposal_id = $1 ORDER BY sort_order, id`,
      [ids.proposalId],
    ),
  ]);
  const ownerMembership = members.rows.filter(
    (member) => member.user_id === ownerUserId && member.role === 'OWNER',
  );
  if (ownerMembership.length !== 1) throw new Error(`${campaign.project.slug} must retain one owner membership`);
  if (
    tasks.rows.length !== 6 ||
    JSON.stringify(tasks.rows.map((task) => task.id).sort()) !== JSON.stringify([...ids.taskIds].sort())
  ) {
    throw new Error(`${campaign.project.slug} must retain its six deterministic tasks`);
  }
  if (
    proposals.rows.length !== 1 ||
    proposals.rows[0].id !== ids.proposalId ||
    proposals.rows[0].status !== 'DISCUSSION'
  ) {
    throw new Error(`${campaign.project.slug} must retain its single DISCUSSION poll`);
  }
  if (
    options.rows.length !== 3 ||
    JSON.stringify(options.rows.map((option) => option.id).sort()) !== JSON.stringify([...ids.optionIds].sort())
  ) {
    throw new Error(`${campaign.project.slug} must retain its three poll options`);
  }
  return {
    state: 'existing',
    project,
    counts: {
      members: members.rows.length,
      ownerMemberships: ownerMembership.length,
      tasks: tasks.rows.length,
      discussionPolls: proposals.rows.length,
      pollOptions: options.rows.length,
    },
    preservedTaskState: tasks.rows,
  };
}

async function assertAbsentIdsAvailable(connection, record) {
  const { campaign, ids } = record;
  const checks = [
    ['channels', ids.channelIds],
    ['credit_accounts', [ids.creditAccountId]],
    ['audit_log', [ids.auditId]],
    ['tasks', ids.taskIds],
    ['proposals', [ids.proposalId]],
    ['proposal_options', ids.optionIds],
    ['entitlement_grants', ids.grantIds],
  ];
  for (const [table, idsToCheck] of checks) {
    const collision = await connection.query(`SELECT id FROM ${table} WHERE id = ANY($1::text[]) LIMIT 1`, [
      idsToCheck,
    ]);
    if (collision.rows.length) throw new Error(`${campaign.project.slug} ID collision in ${table}`);
  }
  const revisionCollision = await connection.query(
    `SELECT revision_id AS id FROM tasks WHERE revision_id = ANY($1::text[])
     UNION ALL
     SELECT id FROM task_revisions WHERE id = ANY($1::text[])
     LIMIT 1`,
    [ids.revisionIds],
  );
  if (revisionCollision.rows.length) throw new Error(`${campaign.project.slug} task revision ID collision`);
}

async function insertCampaign(connection, record, timestampRef) {
  const { campaign, ids, poll } = record;
  const project = campaign.project;
  await connection.query(
    `INSERT INTO projects (
       id, organization_id, owner_user_id, slug, name, tagline, description_markdown,
       visibility, kind, status, license_spdx, cover_object_key, category, created_at,
       archived_at, cover_alt_text, campaign_links, campaign_story_sections
     ) VALUES ($1,NULL,$2,$3,$4,$5,$6,'PUBLIC','OPEN_SOURCE','ACTIVE',$7,NULL,$8,$9,NULL,$10,$11::jsonb,$12::jsonb)`,
    [
      ids.projectId,
      ownerUserId,
      project.slug,
      project.name,
      project.tagline,
      project.descriptionMarkdown,
      licenseSpdx,
      project.category,
      timestampRef.value++,
      campaign.campaign.coverAltText,
      JSON.stringify(campaign.campaign.links),
      JSON.stringify(campaign.campaign.storySections),
    ],
  );
  await connection.query(
    `INSERT INTO project_members(project_id,user_id,role,sponsored,created_at)
     VALUES ($1,$2,'OWNER',false,$3)`,
    [ids.projectId, ownerUserId, timestampRef.value++],
  );
  await connection.query(
    `INSERT INTO credit_accounts(id,owner_type,owner_id,balance_micro) VALUES ($1,'project',$2,0)`,
    [ids.creditAccountId, ids.projectId],
  );
  for (const [index, name] of channelNames.entries()) {
    await connection.query(
      `INSERT INTO channels(id,project_id,name,topic,kind) VALUES ($1,$2,$3,$3,$4)`,
      [ids.channelIds[index], ids.projectId, name, name === 'releases' ? 'announcement' : 'text'],
    );
  }
  const grants = domain.grantFromPlan({
    id: 'unused',
    source: 'project_plan',
    planKey: 'project_free',
    subjectType: 'project',
    subjectId: ids.projectId,
    startsAt: 0,
    expiresAt: null,
  });
  for (const [index, grant] of grants.entries()) {
    await connection.query(
      `INSERT INTO entitlement_grants(
         id,source,plan_key,key,value,subject_type,subject_id,starts_at,expires_at,priority
       ) VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10)`,
      [
        ids.grantIds[index],
        grant.source,
        grant.planKey,
        grant.key,
        JSON.stringify(grant.value),
        grant.subjectType,
        grant.subjectId,
        grant.startsAt,
        grant.expiresAt,
        grant.priority,
      ],
    );
  }
  await connection.query(
    `INSERT INTO audit_log(id,actor_user_id,action,entity_type,entity_id,created_at)
     VALUES ($1,$2,'project.create','project',$3,$4)`,
    [ids.auditId, ownerUserId, ids.projectId, timestampRef.value++],
  );
  for (const [index, task] of campaign.tasks.entries()) {
    const fields = taskRevisionFields(task);
    await connection.query(
      `INSERT INTO tasks(id,project_id,title,status,revision,revision_id,revision_hash,fields,created_at)
       VALUES ($1,$2,$3,'BACKLOG',1,$4,$5,$6::jsonb,$7)`,
      [
        ids.taskIds[index],
        ids.projectId,
        fields.title,
        ids.revisionIds[index],
        await domain.hashTaskRevision(fields),
        JSON.stringify(fields),
        timestampRef.value++,
      ],
    );
  }
  await connection.query(
    `INSERT INTO proposals(
       id,project_id,author_user_id,title,body,status,revision,created_at,
       poll_mode,poll_policy,advisory,vote_opened_at,vote_snapshot
     ) VALUES ($1,$2,$3,$4,$5,'DISCUSSION',1,$6,'SNAPSHOT_WEIGHTED',$7::jsonb,NULL,NULL,'[]'::jsonb)`,
    [
      ids.proposalId,
      ids.projectId,
      ownerUserId,
      campaign.discussionPoll.title,
      campaign.discussionPoll.body,
      timestampRef.value++,
      JSON.stringify(poll.policy),
    ],
  );
  for (const [index, option] of poll.options.entries()) {
    await connection.query(
      `INSERT INTO proposal_options(
         id,proposal_id,label,sort_order,option_key,explanation,
         estimated_token_min,estimated_token_max,estimate_basis,estimate_provenance,risks,
         estimated_developer_minutes_min,estimated_developer_minutes_max,
         developer_estimate_basis,developer_estimate_provenance
       ) VALUES ($1,$2,$3,$4,$5,$6,NULL,NULL,NULL,NULL,$7::jsonb,NULL,NULL,NULL,NULL)`,
      [
        ids.optionIds[index],
        ids.proposalId,
        option.label,
        index,
        option.key,
        option.explanation,
        JSON.stringify(option.risks),
      ],
    );
  }
}

async function updateCampaignMetadata(connection, record) {
  const { campaign, ids } = record;
  const project = campaign.project;
  const result = await connection.query(
    `UPDATE projects
        SET name = $3,
            tagline = $4,
            description_markdown = $5,
            visibility = 'PUBLIC',
            kind = 'OPEN_SOURCE',
            license_spdx = $6,
            category = $7,
            cover_alt_text = $8,
            campaign_links = $9::jsonb,
            campaign_story_sections = $10::jsonb
      WHERE id = $1 AND owner_user_id = $2
      RETURNING id`,
    [
      ids.projectId,
      ownerUserId,
      project.name,
      project.tagline,
      project.descriptionMarkdown,
      licenseSpdx,
      project.category,
      campaign.campaign.coverAltText,
      JSON.stringify(campaign.campaign.links),
      JSON.stringify(campaign.campaign.storySections),
    ],
  );
  if (result.rows.length !== 1) throw new Error(`${project.slug} metadata update lost its owner boundary`);
}

function sqlLiteral(value) {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) throw new Error('Rendered SQL only accepts safe integer numbers');
    return String(value);
  }
  if (typeof value !== 'string') throw new Error('Rendered SQL only accepts text, integer, or null values');
  return `'${value.replaceAll("'", "''")}'`;
}

function sqlTextArray(values) {
  return `ARRAY[${values.map(sqlLiteral).join(', ')}]::text[]`;
}

function renderParameterizedStatement(statement) {
  return `${statement.text.trim().replace(/\$(\d+)/g, (_, rawIndex) => {
    const index = Number(rawIndex) - 1;
    if (index < 0 || index >= statement.values.length) {
      throw new Error(`Missing rendered SQL parameter $${rawIndex}`);
    }
    return sqlLiteral(statement.values[index]);
  })};`;
}

async function initialInsertStatements() {
  const statements = [];
  const recorder = {
    async query(text, values = []) {
      statements.push({ text, values });
      return { rows: [] };
    },
  };
  const timestampRef = { value: Date.now() };
  for (const record of records) await insertCampaign(recorder, record, timestampRef);
  return statements;
}

async function renderInitialImportSql() {
  const projectIds = records.map((record) => record.ids.projectId);
  const projectSlugs = records.map((record) => record.campaign.project.slug);
  const taskIds = records.flatMap((record) => record.ids.taskIds);
  const revisionIds = records.flatMap((record) => record.ids.revisionIds);
  const proposalIds = records.map((record) => record.ids.proposalId);
  const optionIds = records.flatMap((record) => record.ids.optionIds);
  const channelIds = records.flatMap((record) => record.ids.channelIds);
  const grantIds = records.flatMap((record) => record.ids.grantIds);
  const accountIds = records.map((record) => record.ids.creditAccountId);
  const auditIds = records.map((record) => record.ids.auditId);
  const owner = sqlLiteral(ownerUserId);
  const projects = sqlTextArray(projectIds);
  const slugsSql = sqlTextArray(projectSlugs);
  const tasks = sqlTextArray(taskIds);
  const revisions = sqlTextArray(revisionIds);
  const proposals = sqlTextArray(proposalIds);
  const options = sqlTextArray(optionIds);
  const channels = sqlTextArray(channelIds);
  const grants = sqlTextArray(grantIds);
  const accounts = sqlTextArray(accountIds);
  const audits = sqlTextArray(auditIds);
  const inserts = (await initialInsertStatements()).map(renderParameterizedStatement).join('\n\n');

  return `-- Generated by scripts/upsert-public-beta-campaigns.mjs --render-initial-sql.
-- Initial import only: refuses an existing owner mismatch, campaign, slug, or deterministic ID.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
LOCK TABLE projects IN SHARE ROW EXCLUSIVE MODE;

DO $tanduna_preflight$
BEGIN
  IF (SELECT count(*) FROM users WHERE id = ${owner}) <> 1 THEN
    RAISE EXCEPTION 'Supplied owner ID must identify exactly one existing user';
  END IF;
  IF EXISTS (SELECT 1 FROM projects WHERE id = ANY(${projects}) OR slug = ANY(${slugsSql})) THEN
    RAISE EXCEPTION 'One or more campaign projects or slugs already exist';
  END IF;
  IF EXISTS (
    SELECT 1 FROM channels WHERE id = ANY(${channels})
    UNION ALL SELECT 1 FROM credit_accounts WHERE id = ANY(${accounts})
    UNION ALL SELECT 1 FROM audit_log WHERE id = ANY(${audits})
    UNION ALL SELECT 1 FROM tasks WHERE id = ANY(${tasks})
    UNION ALL SELECT 1 FROM proposals WHERE id = ANY(${proposals})
    UNION ALL SELECT 1 FROM proposal_options WHERE id = ANY(${options})
    UNION ALL SELECT 1 FROM entitlement_grants WHERE id = ANY(${grants})
    UNION ALL SELECT 1 FROM tasks WHERE revision_id = ANY(${revisions})
    UNION ALL SELECT 1 FROM task_revisions WHERE id = ANY(${revisions})
  ) THEN
    RAISE EXCEPTION 'One or more deterministic campaign child IDs already exist';
  END IF;
END
$tanduna_preflight$;

${inserts}

DO $tanduna_postflight$
BEGIN
  IF (SELECT count(*) FROM projects WHERE id = ANY(${projects}) AND owner_user_id = ${owner}) <> 4 THEN
    RAISE EXCEPTION 'Expected four projects owned by the supplied user';
  END IF;
  IF (SELECT count(*) FROM project_members WHERE project_id = ANY(${projects})) <> 4
     OR (SELECT count(*) FROM project_members WHERE project_id = ANY(${projects}) AND user_id = ${owner} AND role = 'OWNER' AND NOT sponsored) <> 4 THEN
    RAISE EXCEPTION 'Expected four unsponsored owner memberships and no other memberships';
  END IF;
  IF (SELECT count(*) FROM channels WHERE id = ANY(${channels})) <> 16 THEN
    RAISE EXCEPTION 'Expected sixteen campaign channels';
  END IF;
  IF (SELECT count(*) FROM tasks WHERE project_id = ANY(${projects})) <> 24
     OR (SELECT count(*) FROM tasks WHERE id = ANY(${tasks}) AND status = 'BACKLOG' AND revision = 1) <> 24 THEN
    RAISE EXCEPTION 'Expected twenty-four revision-one BACKLOG tasks';
  END IF;
  IF (SELECT count(*) FROM proposals WHERE project_id = ANY(${projects})) <> 4
     OR (SELECT count(*) FROM proposals WHERE id = ANY(${proposals}) AND status = 'DISCUSSION' AND revision = 1 AND vote_opened_at IS NULL) <> 4 THEN
    RAISE EXCEPTION 'Expected four unopened revision-one DISCUSSION polls';
  END IF;
  IF (SELECT count(*) FROM proposal_options WHERE proposal_id = ANY(${proposals})) <> 12
     OR (SELECT count(*) FROM proposal_options WHERE id = ANY(${options})) <> 12 THEN
    RAISE EXCEPTION 'Expected twelve poll options';
  END IF;
  IF (SELECT count(*) FROM entitlement_grants WHERE id = ANY(${grants}) AND subject_type = 'project' AND subject_id = ANY(${projects}) AND plan_key = 'project_free') <> 36 THEN
    RAISE EXCEPTION 'Expected thirty-six project_free entitlement grants';
  END IF;
  IF (SELECT count(*) FROM credit_accounts WHERE id = ANY(${accounts}) AND owner_type = 'project' AND owner_id = ANY(${projects}) AND balance_micro = 0) <> 4 THEN
    RAISE EXCEPTION 'Expected four zero-balance project credit accounts';
  END IF;
  IF (SELECT count(*) FROM audit_log WHERE id = ANY(${audits}) AND actor_user_id = ${owner} AND action = 'project.create') <> 4 THEN
    RAISE EXCEPTION 'Expected four project.create audit rows';
  END IF;
  IF EXISTS (
    SELECT 1 FROM follows WHERE project_id = ANY(${projects})
    UNION ALL SELECT 1 FROM invites WHERE project_id = ANY(${projects})
    UNION ALL SELECT 1 FROM messages WHERE project_id = ANY(${projects})
    UNION ALL SELECT 1 FROM votes WHERE proposal_id = ANY(${proposals})
    UNION ALL SELECT 1 FROM proposal_revisions WHERE proposal_id = ANY(${proposals})
    UNION ALL SELECT 1 FROM task_revisions WHERE task_id = ANY(${tasks}) OR id = ANY(${revisions})
    UNION ALL SELECT 1 FROM build_slots WHERE project_id = ANY(${projects})
    UNION ALL SELECT 1 FROM runners WHERE project_id = ANY(${projects})
    UNION ALL SELECT 1 FROM pledges WHERE project_id = ANY(${projects})
    UNION ALL SELECT 1 FROM runs WHERE project_id = ANY(${projects})
    UNION ALL SELECT 1 FROM repositories WHERE project_id = ANY(${projects})
    UNION ALL SELECT 1 FROM pulls WHERE project_id = ANY(${projects})
    UNION ALL SELECT 1 FROM releases WHERE project_id = ANY(${projects})
    UNION ALL SELECT 1 FROM jam_teams WHERE project_id = ANY(${projects})
    UNION ALL SELECT 1 FROM jam_submissions WHERE project_id = ANY(${projects})
    UNION ALL SELECT 1 FROM project_join_links WHERE project_id = ANY(${projects})
    UNION ALL SELECT 1 FROM join_requests WHERE project_id = ANY(${projects})
    UNION ALL SELECT 1 FROM credit_ledger WHERE account_id = ANY(${accounts})
  ) THEN
    RAISE EXCEPTION 'Fresh campaign graph contains unexpected work or activity';
  END IF;
END
$tanduna_postflight$;

COMMIT;

SELECT jsonb_build_object(
  'projects', (SELECT count(*) FROM projects WHERE id = ANY(${projects})),
  'owner_memberships', (SELECT count(*) FROM project_members WHERE project_id = ANY(${projects}) AND user_id = ${owner} AND role = 'OWNER'),
  'channels', (SELECT count(*) FROM channels WHERE id = ANY(${channels})),
  'tasks', (SELECT count(*) FROM tasks WHERE id = ANY(${tasks})),
  'discussion_polls', (SELECT count(*) FROM proposals WHERE id = ANY(${proposals}) AND status = 'DISCUSSION'),
  'poll_options', (SELECT count(*) FROM proposal_options WHERE id = ANY(${options})),
  'project_free_grants', (SELECT count(*) FROM entitlement_grants WHERE id = ANY(${grants}) AND plan_key = 'project_free'),
  'credit_accounts', (SELECT count(*) FROM credit_accounts WHERE id = ANY(${accounts})),
  'credit_balance_micro', (SELECT COALESCE(sum(balance_micro), 0) FROM credit_accounts WHERE id = ANY(${accounts})),
  'audit_rows', (SELECT count(*) FROM audit_log WHERE id = ANY(${audits})),
  'votes', (SELECT count(*) FROM votes WHERE proposal_id = ANY(${proposals})),
  'pledges', (SELECT count(*) FROM pledges WHERE project_id = ANY(${projects})),
  'runs', (SELECT count(*) FROM runs WHERE project_id = ANY(${projects})),
  'repositories', (SELECT count(*) FROM repositories WHERE project_id = ANY(${projects})),
  'pulls', (SELECT count(*) FROM pulls WHERE project_id = ANY(${projects})),
  'releases', (SELECT count(*) FROM releases WHERE project_id = ANY(${projects}))
) AS imported_campaign_counts;
`;
}

function writeStdout(value) {
  return new Promise((resolve, reject) => {
    process.stdout.write(value, (error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

if (renderInitialSql) {
  await writeStdout(`${await renderInitialImportSql()}\n`);
  process.exit(0);
}
if (!databaseUrl) throw new Error('DATABASE_URL is required');

const [database, server] = await Promise.all([
  import(pathToFileURL(path.join(repositoryRoot, 'packages', 'db', 'src', 'pool.ts')).href),
  import(pathToFileURL(path.join(repositoryRoot, 'packages', 'server', 'src', 'index.ts')).href),
]);

// Keep connection, TLS CA, timeout, and provider behavior on Tanduna's shared
// database boundary. DATABASE_SSL_CA is handled by createPool.
const pool = database.createPool(databaseUrl, { max: 2 });
const app = new server.PgApp({ pool, servicePool: pool });
let client;
let transactionOpen = false;

try {
  client = await pool.connect();
  const owner = await loadOwner(client);
  const initialStates = [];
  for (const record of records) {
    const state = await loadProjectState(client, record);
    if (state.state === 'absent') await assertAbsentIdsAvailable(client, record);
    initialStates.push({ slug: record.campaign.project.slug, ...state });
  }

  // Exercise the public PgApp/AppContract read boundary for every existing record.
  for (const state of initialStates.filter((item) => item.state === 'existing')) {
    const appProject = await app.getProjectBySlug(state.slug, ownerUserId);
    if (appProject.id !== state.project.id) throw new Error(`${state.slug} AppContract read returned another project`);
  }

  const plan = {
    mode: apply ? 'apply' : 'check',
    ...sourcePlan,
    owner: { id: owner.id, username: owner.username, displayName: owner.display_name },
    campaigns: initialStates.map((state) => ({
      slug: state.slug,
      state: state.state,
      counts: state.counts ?? null,
      preservedTaskState: state.preservedTaskState ?? null,
      action: state.state === 'existing' ? 'update-project-campaign-metadata-only' : 'insert-campaign-graph',
    })),
  };

  if (!apply) {
    console.log(JSON.stringify({ ...plan, canApply: true }, null, 2));
  } else {
    await client.query('BEGIN');
    transactionOpen = true;
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("SET LOCAL statement_timeout = '30s'");
    await loadOwner(client, true);
    await client.query('LOCK TABLE projects IN SHARE ROW EXCLUSIVE MODE');
    const timestampRef = { value: Date.now() };
    for (const record of records) {
      const state = await loadProjectState(client, record, true);
      if (state.state === 'existing') {
        await updateCampaignMetadata(client, record);
      } else {
        await assertAbsentIdsAvailable(client, record);
        await insertCampaign(client, record, timestampRef);
      }
    }
    const finalStates = [];
    for (const record of records) {
      const state = await loadProjectState(client, record);
      if (state.state !== 'existing') throw new Error(`${record.campaign.project.slug} was not materialized`);
      finalStates.push({ slug: record.campaign.project.slug, counts: state.counts });
    }
    await client.query('COMMIT');
    transactionOpen = false;
    console.log(
      JSON.stringify(
        {
          ...plan,
          result: 'committed-one-transaction',
          finalCampaigns: finalStates,
          existingTaskRows: 'preserved',
          accountRolesAndPrivileges: 'unchanged',
        },
        null,
        2,
      ),
    );
  }
} catch (error) {
  if (client && transactionOpen) await client.query('ROLLBACK');
  throw error;
} finally {
  client?.release();
  await pool.end();
}
