import { describe, expect, it } from 'vitest';
import { readAuthResponse, type AuthFlow } from '../components/tanduna/AuthContract';

describe('account response product copy', () => {
  it('keeps conflict messages specific to the form that submitted them', async () => {
    for (const explicitCode of [false, true]) {
      for (const flow of ['sign_in', 'onboarding'] satisfies AuthFlow[]) {
        const response = Response.json(explicitCode ? { error: { code: 'CONFLICT' } } : {}, { status: 409 });
        const outcome = await readAuthResponse(flow, response, 'http://localhost');
        expect(outcome.kind).toBe('error');
        if (outcome.kind !== 'error') throw new Error('Expected a recoverable message');
        expect(outcome.code).toBe(flow === 'onboarding' ? 'username_taken' : 'unexpected');
      }
    }
  });
});
