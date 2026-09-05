import { DomainError } from '@multiplayer/domain';
import { beforeEach, expect, test, vi } from 'vitest';

const notFound = vi.fn(() => {
  throw Object.assign(new Error('NOT_FOUND_PAGE'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;404' });
});

vi.mock('next/navigation', () => ({
  notFound: () => notFound(),
  redirect: (href: string) => {
    throw Object.assign(new Error(`REDIRECT:${href}`), { digest: 'NEXT_REDIRECT' });
  },
}));

const { isCollapsibleAuthError, throwNotFoundOnAuthError, jsonNotFound, collapseAuthErrorToResponse } =
  await import('../lib/not-found');

beforeEach(() => {
  notFound.mockClear();
});

function capture(fn: () => void): unknown {
  try {
    fn();
    return null;
  } catch (error) {
    return error;
  }
}

function independentlyBrandedError(code: string, message: string): Error {
  const error = Object.assign(new Error(message), { name: 'DomainError', code, details: {} });
  Object.defineProperty(error, Symbol.for('@multiplayer/domain/DomainError'), { value: true });
  return error;
}

test('private and missing domain errors collapse to the same notFound()', () => {
  const privateErr = capture(() => throwNotFoundOnAuthError(new DomainError('PRIVATE_PROJECT', 'hidden')));
  const missingErr = capture(() => throwNotFoundOnAuthError(new DomainError('NOT_FOUND', 'gone')));
  const forbiddenErr = capture(() => throwNotFoundOnAuthError(new DomainError('FORBIDDEN', 'no')));
  expect(notFound).toHaveBeenCalledTimes(3);
  expect((privateErr as Error).digest).toBe((missingErr as Error).digest);
  expect((privateErr as Error).message).toBe((missingErr as Error).message);
  expect((forbiddenErr as Error).digest).toBe((missingErr as Error).digest);
});

test('JSON shape is identical for private vs missing', async () => {
  const privateRes = collapseAuthErrorToResponse(new DomainError('PRIVATE_PROJECT', 'hidden'));
  const missingRes = collapseAuthErrorToResponse(new DomainError('NOT_FOUND', 'gone'));
  expect(privateRes?.status).toBe(404);
  expect(missingRes?.status).toBe(404);
  expect(await privateRes?.json()).toEqual(await missingRes?.json());
  expect(await jsonNotFound().json()).toEqual({ error: { code: 'NOT_FOUND', message: 'Not found' } });
});

test('unauthorized is not collapsed to 404', () => {
  const error = new DomainError('UNAUTHORIZED', 'bad password');
  expect(isCollapsibleAuthError(error)).toBe(false);
  expect(collapseAuthErrorToResponse(error)).toBeNull();
});

test('a domain error from another module copy still collapses to 404', () => {
  const error = independentlyBrandedError('NOT_FOUND', 'Project not found');
  const result = capture(() => throwNotFoundOnAuthError(error));

  expect(notFound).toHaveBeenCalledOnce();
  expect((result as Error).digest).toBe('NEXT_HTTP_ERROR_FALLBACK;404');
});

test('unbranded lookalikes and unsupported branded errors are rethrown', () => {
  const lookalike = Object.assign(new Error('Project not found'), { name: 'DomainError', code: 'NOT_FOUND' });
  const unsupported = independentlyBrandedError('UNSUPPORTED', 'unsupported');

  expect(capture(() => throwNotFoundOnAuthError(lookalike))).toBe(lookalike);
  expect(capture(() => throwNotFoundOnAuthError(unsupported))).toBe(unsupported);
  expect(notFound).not.toHaveBeenCalled();
});
