import { notFound } from 'next/navigation';
import { isDomainError, type DomainError } from '@multiplayer/domain';

const COLLAPSED_AUTH_CODES = new Set(['PRIVATE_PROJECT', 'FORBIDDEN', 'NOT_FOUND']);

export function isCollapsibleAuthError(error: unknown): error is DomainError {
  return isDomainError(error) && COLLAPSED_AUTH_CODES.has(error.code);
}

/** Private, forbidden, and missing resources are indistinguishable: generic 404. */
export function throwNotFoundOnAuthError(error: unknown): never {
  if (isCollapsibleAuthError(error)) {
    notFound();
  }
  throw error;
}

export function loadOrNotFound<T>(fn: () => T): T;
export function loadOrNotFound<T>(fn: () => Promise<T>): Promise<T>;
export function loadOrNotFound<T>(fn: () => T | Promise<T>): T | Promise<T> {
  try {
    const result = fn();
    if (typeof result === 'object' && result !== null && 'then' in result) {
      return Promise.resolve(result).catch((error: unknown) => {
        throwNotFoundOnAuthError(error);
      });
    }
    return result;
  } catch (error) {
    throwNotFoundOnAuthError(error);
  }
}

export async function loadOrNotFoundAsync<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    throwNotFoundOnAuthError(error);
  }
}

export function jsonNotFound(): Response {
  return Response.json({ error: { code: 'NOT_FOUND', message: 'Not found' } }, { status: 404 });
}

export function collapseAuthErrorToResponse(error: unknown): Response | null {
  if (isCollapsibleAuthError(error)) return jsonNotFound();
  return null;
}
