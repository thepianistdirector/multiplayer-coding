import { DomainError } from './errors.js';
import { CAPACITY_PASS_DURATION_MS, PLAN_DEFINITIONS } from './plans.js';
import { QUOTA_CONSUMING_SLOT_STATES } from './types.js';
import type { PlanKey } from './plans.js';
import type { BuildSlotStatus as SlotStatus } from './types.js';

export type GrantSource =
  | 'personal_plan'
  | 'project_plan'
  | 'organization'
  | 'build_jam'
  | 'promotional'
  | 'capacity_pass';

export interface EntitlementGrant {
  id: string;
  source: GrantSource;
  planKey: PlanKey;
  key: string;
  value: number | boolean;
  subjectType: 'user' | 'project' | 'organization';
  subjectId: string;
  startsAt: number;
  expiresAt: number | null;
  priority: number;
}

export interface EffectiveEntitlements {
  numeric: Record<string, number>;
  flags: Record<string, boolean>;
  grants: EntitlementGrant[];
}

const SOURCE_PRIORITY: Record<GrantSource, number> = {
  promotional: 10,
  build_jam: 20,
  capacity_pass: 30,
  organization: 40,
  project_plan: 50,
  personal_plan: 60,
};

export function grantFromPlan(
  input: Omit<EntitlementGrant, 'key' | 'value' | 'priority'> & { planKey: PlanKey },
): EntitlementGrant[] {
  const plan = PLAN_DEFINITIONS[input.planKey];
  return Object.entries(plan.entitlements).map(([key, value]) => ({
    ...input,
    key,
    value,
    priority: SOURCE_PRIORITY[input.source],
  }));
}

export function isGrantActive(grant: EntitlementGrant, now: number): boolean {
  if (grant.startsAt > now) return false;
  if (grant.expiresAt !== null && grant.expiresAt <= now) return false;
  return true;
}

export function resolveEffectiveEntitlements(
  grants: readonly EntitlementGrant[],
  now: number,
): EffectiveEntitlements {
  const active = grants
    .filter((g) => isGrantActive(g, now))
    .slice()
    .sort((a, b) => a.priority - b.priority);
  const numeric: Record<string, number> = {};
  const flags: Record<string, boolean> = {};
  const additive = new Set<GrantSource>(['capacity_pass', 'build_jam', 'promotional']);
  for (const grant of active) {
    if (typeof grant.value === 'boolean') {
      flags[grant.key] = Boolean(flags[grant.key]) || grant.value;
    } else if (!additive.has(grant.source)) {
      numeric[grant.key] = Math.max(numeric[grant.key] ?? 0, grant.value);
    }
  }
  for (const grant of active) {
    if (typeof grant.value === 'number' && additive.has(grant.source)) {
      numeric[grant.key] = (numeric[grant.key] ?? 0) + grant.value;
    }
  }
  return { numeric, flags, grants: active };
}

export function numericEntitlement(effective: EffectiveEntitlements, key: string, fallback = 0): number {
  return effective.numeric[key] ?? fallback;
}

export function flagEntitlement(effective: EffectiveEntitlements, key: string): boolean {
  return effective.flags[key] === true;
}

export function assertOwnedProjectQuota(
  ownedActiveCount: number,
  effective: EffectiveEntitlements,
): void {
  const max = numericEntitlement(effective, 'max_owned_active_projects', 3);
  if (ownedActiveCount >= max) {
    throw new DomainError('QUOTA_EXCEEDED', 'Active owned project limit reached', {
      used: ownedActiveCount,
      max,
      resolution: ['archive_a_project', 'upgrade_builder_plus'],
    });
  }
}

export function assertExternalBuilderQuota(input: {
  unsponsoredExternalBuilderCount: number;
  effective: EffectiveEntitlements;
  sponsored: boolean;
}): void {
  if (input.sponsored) return;
  const max = numericEntitlement(input.effective, 'max_external_active_builder', 3);
  if (input.unsponsoredExternalBuilderCount >= max) {
    throw new DomainError('QUOTA_EXCEEDED', 'Unsponsored Active Builder limit reached', {
      used: input.unsponsoredExternalBuilderCount,
      max,
      resolution: ['get_sponsored', 'upgrade_builder_plus'],
    });
  }
}

export function assertBuildSlotQuota(input: {
  activeQuotaConsumingSlots: number;
  effective: EffectiveEntitlements;
}): void {
  const max = numericEntitlement(input.effective, 'active_build_slots', 5);
  if (input.activeQuotaConsumingSlots >= max) {
    throw new DomainError('QUOTA_EXCEEDED', 'Active Build Slot limit reached', {
      used: input.activeQuotaConsumingSlots,
      max,
      resolution: ['complete_or_cancel_slot', 'buy_capacity_pass', 'upgrade_project'],
    });
  }
}

export function assertConcurrentRunQuota(input: {
  activeRuns: number;
  effective: EffectiveEntitlements;
}): void {
  const max = numericEntitlement(input.effective, 'concurrent_local_runs', 2);
  if (input.activeRuns >= max) {
    throw new DomainError('QUOTA_EXCEEDED', 'Concurrent run limit reached', {
      used: input.activeRuns,
      max,
    });
  }
}

export function assertPersonalRunnerQuota(input: {
  registeredPersonalRunners: number;
  effective: EffectiveEntitlements;
}): void {
  const max = numericEntitlement(input.effective, 'max_personal_runners', 1);
  if (input.registeredPersonalRunners >= max) {
    throw new DomainError('QUOTA_EXCEEDED', 'Personal Runner limit reached', {
      used: input.registeredPersonalRunners,
      max,
    });
  }
}

export function assertProjectRunnerAllowed(effective: EffectiveEntitlements): void {
  if (!flagEntitlement(effective, 'project_runner')) {
    throw new DomainError('FORBIDDEN', 'Project Runner requires Project Scale or an equivalent grant', {
      required: 'project_runner',
    });
  }
}

export function slotConsumesQuota(status: SlotStatus): boolean {
  return (QUOTA_CONSUMING_SLOT_STATES as readonly string[]).includes(status);
}

export function capacityPassExpiry(now: number): number {
  return now + CAPACITY_PASS_DURATION_MS;
}
