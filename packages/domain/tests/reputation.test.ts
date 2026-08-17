import { describe, expect, it } from 'vitest';
import * as domain from '../src/index.js';

describe('reputation', () => {
  it('loads the domain module without a linear computeReputation export', () => {
    expect(domain.treasuryBalance).toBeTypeOf('function');
    expect(domain).not.toHaveProperty('computeReputation');
    expect('computeReputation' in domain).toBe(false);
  });
});
