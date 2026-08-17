import { describe, expect, it } from 'vitest';
import {
  assertCapability,
  capabilitiesForOrgRole,
  capabilitiesForProjectRole,
} from '../src/capabilities.js';
import { DomainError } from '../src/errors.js';

describe('capabilities', () => {
  it('maps roles to capabilities instead of scattering role checks', () => {
    expect(capabilitiesForProjectRole('MEMBER').has('channel.write')).toBe(true);
    expect(capabilitiesForProjectRole('MEMBER').has('billing.manage')).toBe(false);
    expect(capabilitiesForProjectRole('BUILDER').has('task.accept_pledge')).toBe(false);
    expect(capabilitiesForProjectRole('MAINTAINER').has('task.accept_pledge')).toBe(true);
    expect(capabilitiesForOrgRole('ORG_BILLING_ADMIN').has('billing.manage')).toBe(true);
    expect(capabilitiesForOrgRole('ORG_BILLING_ADMIN').has('plan.apply')).toBe(true);
    expect(capabilitiesForOrgRole('ORG_BILLING_ADMIN').has('channel.write')).toBe(false);
    expect(capabilitiesForOrgRole('ORG_MEMBER').has('plan.apply')).toBe(false);
    expect(capabilitiesForProjectRole('OWNER').has('plan.apply')).toBe(true);
    expect(capabilitiesForProjectRole('MEMBER').has('plan.apply')).toBe(false);
    expect(capabilitiesForProjectRole('OWNER').has('jam.host')).toBe(true);
    expect(() =>
      assertCapability(capabilitiesForProjectRole('BUILDER'), 'billing.manage'),
    ).toThrow(DomainError);
  });
});
