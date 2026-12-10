/**
 * History that only removed features could create (runners and build jams). The server still reads it until the tables
 * are dropped (#203, A5), so the tests write the rows directly.
 */
import { grantFromPlan, type RunStatus } from '@multiplayer/domain';
import { MultiplayerApp } from '../../src/app.js';
import { insertGrantsFromPlan } from '../../src/pg/authz.js';
import { ownerTestPool, type TestApp } from './test-app.js';

type Quest = { id: string; projectId: string };

const sql = (text: string, values: unknown[]) => ownerTestPool()!.query(text, values);

export async function seedPledge(app: TestApp, quest: Quest, userId: string) {
  const runnerId = `rnr_${quest.id}`;
  const pledgeId = `plg_${quest.id}`;
  const createdAt = Date.now();
  const expiresAt = createdAt + 3_600_000;
  if (app instanceof MultiplayerApp) {
    app.db.runners.push({ id: runnerId, ownership: 'PERSONAL', ownerUserId: userId, projectId: null, name: 'Old runner', status: 'OFFLINE', publicKey: 'public-key', pairingCodeHash: null, createdAt });
    app.db.pledges.push({ id: pledgeId, projectId: quest.projectId, taskId: quest.id, taskRevisionHash: 'old', runnerId, contributorId: userId, adapter: 'simulated', capabilityLabel: 'old', maxDurationMs: 60_000, maxAttempts: 1, autoStart: false, workspaceWrite: false, networkPolicy: 'none', status: 'OFFERED', signature: 'old', expiresAt, createdAt });
  } else {
    await sql("INSERT INTO runners (id, ownership, owner_user_id, name, status, public_key, created_at) VALUES ($1, 'PERSONAL', $2, 'Old runner', 'OFFLINE', 'public-key', $3)", [runnerId, userId, createdAt]);
    await sql("INSERT INTO pledges (id, project_id, task_id, task_revision_hash, runner_id, contributor_id, adapter, capability_label, max_duration_ms, max_attempts, network_policy, status, signature, expires_at, created_at) VALUES ($1, $2, $3, 'old', $4, $5, 'simulated', 'old', 60000, 1, 'none', 'OFFERED', 'old', $6, $7)", [pledgeId, quest.projectId, quest.id, runnerId, userId, expiresAt, createdAt]);
  }
  return { runnerId, pledgeId };
}

export async function seedRun(app: TestApp, quest: Quest, userId: string, status: RunStatus) {
  const { runnerId, pledgeId } = await seedPledge(app, quest, userId);
  const runId = `run_${quest.id}`;
  const createdAt = Date.now();
  if (app instanceof MultiplayerApp) {
    app.db.runs.push({ id: runId, projectId: quest.projectId, taskId: quest.id, pledgeId, runnerId, status, branch: null, pullRequestId: null, checkpoint: null, createdAt });
  } else {
    await sql('INSERT INTO runs (id, project_id, task_id, pledge_id, runner_id, status, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)', [runId, quest.projectId, quest.id, pledgeId, runnerId, status, createdAt]);
  }
  return {
    async setStatus(next: RunStatus) {
      if (app instanceof MultiplayerApp) app.db.runs.find((run) => run.id === runId)!.status = next;
      else await sql('UPDATE runs SET status = $2 WHERE id = $1', [runId, next]);
    },
    async addUnusedLease() {
      const leaseId = `lse_${quest.id}`;
      const manifestId = `mnf_${quest.id}`;
      const expiresAt = Date.now() + 3_600_000;
      if (app instanceof MultiplayerApp) {
        app.db.leases.push({ id: leaseId, pledgeId, runId, runnerId, manifestId, manifestDigest: 'old', tokenHash: 'old', expiresAt, claimedAt: null, revokedAt: null });
      } else {
        await sql("INSERT INTO manifests (id, digest, manifest) VALUES ($1, 'old', '{}'::jsonb)", [manifestId]);
        await sql("INSERT INTO leases (id, pledge_id, run_id, runner_id, manifest_id, manifest_digest, token_hash, expires_at) VALUES ($1, $2, $3, $4, $5, 'old', 'old', $6)", [leaseId, pledgeId, runId, runnerId, manifestId, expiresAt]);
      }
      return {
        async expire() {
          if (app instanceof MultiplayerApp) app.db.leases.find((lease) => lease.id === leaseId)!.expiresAt = Date.now() - 1;
          else await sql('UPDATE leases SET expires_at = $2 WHERE id = $1', [leaseId, Date.now() - 1]);
        },
      };
    },
  };
}

export async function seedBuildSlot(app: TestApp, quest: Quest) {
  const id = `slt_${quest.id}`;
  const createdAt = Date.now();
  if (app instanceof MultiplayerApp) {
    app.db.buildSlots.push({ id, projectId: quest.projectId, title: 'Old slot', status: 'CANCELLED', taskId: quest.id, createdAt });
  } else {
    await sql("INSERT INTO build_slots (id, project_id, title, status, task_id, created_at) VALUES ($1, $2, 'Old slot', 'CANCELLED', $3, $4)", [id, quest.projectId, quest.id, createdAt]);
  }
}

/** A team in a jam that ends at `endsAt`, with a boost that never expires by itself: only the jam's end stops it. */
export async function seedJamGrant(app: TestApp, projectId: string, sponsorId: string, endsAt: number) {
  const jamId = `jam_${projectId}`;
  const teamId = `team_${projectId}`;
  const startsAt = Date.now() - 1000;
  const grant = { source: 'build_jam', planKey: 'project_boost', subjectType: 'project', subjectId: projectId, startsAt, expiresAt: null } as const;
  if (app instanceof MultiplayerApp) {
    app.db.jams.push({ id: jamId, slug: 'old-jam', name: 'Old jam', description: 'Old', startsAt, endsAt, sponsorUserId: sponsorId });
    app.db.jamTeams.push({ id: teamId, jamId, name: 'Old team', projectId });
    app.db.grants.push(...grantFromPlan({ id: `grn_${projectId}`, ...grant }));
    return;
  }
  await sql("INSERT INTO jams (id, slug, name, description, starts_at, ends_at, sponsor_user_id) VALUES ($1, 'old-jam', 'Old jam', 'Old', $2, $3, $4)", [jamId, startsAt, endsAt, sponsorId]);
  await sql("INSERT INTO jam_teams (id, jam_id, name, project_id) VALUES ($1, $2, 'Old team', $3)", [teamId, jamId, projectId]);
  const client = await ownerTestPool()!.connect();
  try {
    await insertGrantsFromPlan(client, grant);
  } finally {
    client.release();
  }
}
