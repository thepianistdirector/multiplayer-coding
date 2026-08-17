import { describe, expect, it } from 'vitest';
import {
  assertCanViewProject,
  canEnumerateInSearch,
  canViewProject,
  isDiscoverablePublicly,
} from '../src/visibility.js';
import { DomainError } from '../src/errors.js';

const members = new Set(['alice', 'bob']);

const publicProject = {
  visibility: 'PUBLIC' as const,
  status: 'ACTIVE' as const,
  ownerUserId: 'bob',
  organizationId: null,
  memberUserIds: members,
};

const unlisted = { ...publicProject, visibility: 'UNLISTED' as const };
const privateProject = { ...publicProject, visibility: 'PRIVATE' as const, organizationId: 'org-aster' };

describe('project visibility', () => {
  it('indexes public projects for anonymous visitors', () => {
    expect(isDiscoverablePublicly(publicProject)).toBe(true);
    expect(canEnumerateInSearch(publicProject, { userId: null })).toBe(true);
    expect(canViewProject(publicProject, { userId: null })).toBe(true);
  });

  it('does not index unlisted projects and hides them from strangers', () => {
    expect(isDiscoverablePublicly(unlisted)).toBe(false);
    expect(canEnumerateInSearch(unlisted, { userId: null })).toBe(false);
    expect(canViewProject(unlisted, { userId: 'stranger' })).toBe(false);
    expect(canViewProject(unlisted, { userId: 'alice' })).toBe(true);
  });

  it('never enumerates a private project to unauthorized callers', () => {
    expect(isDiscoverablePublicly(privateProject)).toBe(false);
    expect(canEnumerateInSearch(privateProject, { userId: null })).toBe(false);
    expect(canEnumerateInSearch(privateProject, { userId: 'stranger' })).toBe(false);
    expect(canViewProject(privateProject, { userId: 'stranger' })).toBe(false);
    expect(() => assertCanViewProject(privateProject, { userId: 'stranger' })).toThrow(DomainError);
    try {
      assertCanViewProject(privateProject, { userId: 'stranger' });
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe('PRIVATE_PROJECT');
      expect((error as DomainError).message).toBe('Project not found');
    }
    expect(canViewProject(privateProject, { userId: 'alice' })).toBe(true);
  });
});
