import { DomainError } from './errors.js';
import { CAPABILITIES, type Capability, type OrgRole, type ProjectRole } from './types.js';

const ALL: readonly Capability[] = CAPABILITIES;

const PROJECT_ROLE_CAPABILITIES: Record<ProjectRole, readonly Capability[]> = {
  OWNER: ALL,
  ADMIN: ALL.filter((c) => c !== 'billing.manage'),
  MAINTAINER: [
    'project.view',
    'project.invite',
    'channel.read',
    'channel.write',
    'proposal.create',
    'proposal.open_vote',
    'proposal.decide',
    'task.create',
    'task.assign',
    'task.accept_pledge',
    'run.start',
    'run.cancel',
    'repo.connect',
    'pr.review',
    'release.publish',
    'treasury.view',
    'audit.view',
  ],
  REVIEWER: [
    'project.view',
    'channel.read',
    'channel.write',
    'proposal.create',
    'pr.review',
    'treasury.view',
  ],
  BUILDER: [
    'project.view',
    'channel.read',
    'channel.write',
    'proposal.create',
    'runner.register_personal',
    'run.start',
    'run.cancel',
    'treasury.view',
  ],
  MEMBER: ['project.view', 'channel.read', 'channel.write', 'proposal.create'],
  OBSERVER: ['project.view', 'channel.read'],
  SPONSOR: ['project.view', 'channel.read', 'treasury.view', 'treasury.manage'],
};

const ORG_ROLE_CAPABILITIES: Record<OrgRole, readonly Capability[]> = {
  ORG_OWNER: ALL,
  ORG_ADMIN: ALL.filter((c) => c !== 'billing.manage'),
  ORG_BILLING_ADMIN: ['project.view', 'treasury.view', 'treasury.manage', 'billing.manage', 'plan.apply'],
  ORG_MEMBER: ['project.view', 'channel.read', 'channel.write'],
  ORG_GUEST: ['project.view', 'channel.read'],
};

export function capabilitiesForProjectRole(role: ProjectRole): ReadonlySet<Capability> {
  return new Set(PROJECT_ROLE_CAPABILITIES[role]);
}

export function capabilitiesForOrgRole(role: OrgRole): ReadonlySet<Capability> {
  return new Set(ORG_ROLE_CAPABILITIES[role]);
}

export function unionCapabilities(...sets: ReadonlySet<Capability>[]): Set<Capability> {
  const out = new Set<Capability>();
  for (const set of sets) {
    for (const cap of set) out.add(cap);
  }
  return out;
}

export function hasCapability(
  capabilities: ReadonlySet<Capability>,
  required: Capability,
): boolean {
  return capabilities.has(required);
}

export function assertCapability(
  capabilities: ReadonlySet<Capability>,
  required: Capability,
  message = 'Missing capability',
): void {
  if (!hasCapability(capabilities, required)) {
    throw new DomainError('FORBIDDEN', message, { required });
  }
}

export function isActiveBuilderRole(role: ProjectRole): boolean {
  return role === 'OWNER' || role === 'ADMIN' || role === 'MAINTAINER' || role === 'BUILDER' || role === 'REVIEWER';
}

export function socialRoles(): readonly ProjectRole[] {
  return ['MEMBER', 'OBSERVER', 'SPONSOR'];
}
