import { describe, expect, it } from 'vitest';
import {
  assertBuildSlotQuota,
  assertConcurrentRunQuota,
  assertExternalBuilderQuota,
  assertOwnedProjectQuota,
  assertPersonalRunnerQuota,
  capacityPassExpiry,
  grantFromPlan,
  resolveEffectiveEntitlements,
} from '../src/entitlements.js';
import { DomainError } from '../src/errors.js';
import { CAPACITY_PASS_DURATION_MS } from '../src/plans.js';

const now = 1_700_000_000_000;

function personalFree(userId: string) {
  return grantFromPlan({
    id: 'g1',
    source: 'personal_plan',
    planKey: 'personal_free',
    subjectType: 'user',
    subjectId: userId,
    startsAt: 0,
    expiresAt: null,
  });
}

describe('entitlements and quotas', () => {
  it('blocks a fourth active owned project on the free personal plan', () => {
    const effective = resolveEffectiveEntitlements(personalFree('alice'), now);
    expect(() => assertOwnedProjectQuota(3, effective)).toThrow(DomainError);
    assertOwnedProjectQuota(2, effective);
  });

  it('lets users join socially without consuming Active Builder quota', () => {
    const effective = resolveEffectiveEntitlements(personalFree('alice'), now);
    assertExternalBuilderQuota({
      unsponsoredExternalBuilderCount: 0,
      effective,
      sponsored: false,
    });
    expect(() =>
      assertExternalBuilderQuota({
        unsponsoredExternalBuilderCount: 3,
        effective,
        sponsored: false,
      }),
    ).toThrow(/Unsponsored Active Builder/);
    assertExternalBuilderQuota({
      unsponsoredExternalBuilderCount: 3,
      effective,
      sponsored: true,
    });
  });

  it('blocks a sixth free-project Build Slot and unlocks with a Capacity Pass', () => {
    const projectGrants = grantFromPlan({
      id: 'pf',
      source: 'project_plan',
      planKey: 'project_free',
      subjectType: 'project',
      subjectId: 'neon',
      startsAt: 0,
      expiresAt: null,
    });
    const free = resolveEffectiveEntitlements(projectGrants, now);
    expect(() =>
      assertBuildSlotQuota({ activeQuotaConsumingSlots: 5, effective: free }),
    ).toThrow(/Active Build Slot/);
    const withPass = resolveEffectiveEntitlements(
      [
        ...projectGrants,
        ...grantFromPlan({
          id: 'pass',
          source: 'capacity_pass',
          planKey: 'capacity_pass',
          subjectType: 'project',
          subjectId: 'neon',
          startsAt: now,
          expiresAt: capacityPassExpiry(now),
        }),
      ],
      now,
    );
    expect(withPass.numeric.active_build_slots).toBe(15);
    assertBuildSlotQuota({ activeQuotaConsumingSlots: 5, effective: withPass });
    expect(capacityPassExpiry(now) - now).toBe(CAPACITY_PASS_DURATION_MS);
  });

  it('expires Build Jam grants without changing other entitlements', () => {
    const grants = [
      ...grantFromPlan({
        id: 'pf',
        source: 'project_plan',
        planKey: 'project_free',
        subjectType: 'project',
        subjectId: 'jam-proj',
        startsAt: 0,
        expiresAt: null,
      }),
      ...grantFromPlan({
        id: 'jam',
        source: 'build_jam',
        planKey: 'project_boost',
        subjectType: 'project',
        subjectId: 'jam-proj',
        startsAt: now - 1000,
        expiresAt: now - 1,
      }),
    ];
    const effective = resolveEffectiveEntitlements(grants, now);
    expect(effective.numeric.active_build_slots).toBe(5);
  });

  it('enforces personal runner and concurrent run quotas', () => {
    const personal = resolveEffectiveEntitlements(personalFree('alice'), now);
    assertPersonalRunnerQuota({ registeredPersonalRunners: 0, effective: personal });
    expect(() =>
      assertPersonalRunnerQuota({ registeredPersonalRunners: 1, effective: personal }),
    ).toThrow(/Personal Runner/);

    const project = resolveEffectiveEntitlements(
      grantFromPlan({
        id: 'pf',
        source: 'project_plan',
        planKey: 'project_free',
        subjectType: 'project',
        subjectId: 'neon',
        startsAt: 0,
        expiresAt: null,
      }),
      now,
    );
    assertConcurrentRunQuota({ activeRuns: 1, effective: project });
    expect(() => assertConcurrentRunQuota({ activeRuns: 2, effective: project })).toThrow(
      /Concurrent run/,
    );
  });
});
