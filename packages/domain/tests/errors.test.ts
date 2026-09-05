import { describe, expect, it, vi } from 'vitest';

const DOMAIN_ERROR_BRAND = Symbol.for('@multiplayer/domain/DomainError');

describe('DomainError identity', () => {
  it('recognizes an error created by a separately evaluated module copy', async () => {
    vi.resetModules();
    const first = await import('../src/errors.js');
    const error = new first.DomainError('NOT_FOUND', 'Project not found');

    vi.resetModules();
    const second = await import('../src/errors.js');

    expect(second.DomainError).not.toBe(first.DomainError);
    expect(error).not.toBeInstanceOf(second.DomainError);
    expect(second.isDomainError(error)).toBe(true);
  });

  it('rejects unbranded and unsupported lookalikes', async () => {
    const { isDomainError } = await import('../src/errors.js');
    const shapedObject = { name: 'DomainError', code: 'NOT_FOUND', message: 'Project not found' };
    const shapedError = Object.assign(new Error('Project not found'), {
      name: 'DomainError',
      code: 'NOT_FOUND',
      details: {},
    });
    const brandedObject = Object.assign(shapedObject, { [DOMAIN_ERROR_BRAND]: true });
    const unsupported = Object.assign(new Error('unsupported'), { code: 'UNSUPPORTED' });
    Object.defineProperty(unsupported, DOMAIN_ERROR_BRAND, { value: true });

    expect(isDomainError(shapedObject)).toBe(false);
    expect(isDomainError(shapedError)).toBe(false);
    expect(isDomainError(brandedObject)).toBe(false);
    expect(isDomainError(unsupported)).toBe(false);
  });
});
