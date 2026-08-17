import { describe, expect, it } from 'vitest';
import { isReservedUsername } from '../src/reserved-usernames.js';

describe('reserved usernames', () => {
  it('reserves sponsor so it cannot be claimed as a capability backdoor', () => {
    expect(isReservedUsername('sponsor')).toBe(true);
    expect(isReservedUsername('Sponsor')).toBe(true);
    expect(isReservedUsername('alice')).toBe(false);
  });
});
