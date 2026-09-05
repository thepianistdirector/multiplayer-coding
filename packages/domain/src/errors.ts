export type DomainErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'QUOTA_EXCEEDED'
  | 'INVALID_STATE'
  | 'INVALID_INPUT'
  | 'LEASE_REPLAY'
  | 'MANIFEST_MISMATCH'
  | 'PROVIDER_LIMIT'
  | 'PRIVATE_PROJECT';

const DOMAIN_ERROR_BRAND = Symbol.for('@multiplayer/domain/DomainError');

const DOMAIN_ERROR_CODES: ReadonlySet<string> = new Set<DomainErrorCode>([
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'QUOTA_EXCEEDED',
  'INVALID_STATE',
  'INVALID_INPUT',
  'LEASE_REPLAY',
  'MANIFEST_MISMATCH',
  'PROVIDER_LIMIT',
  'PRIVATE_PROJECT',
]);

export class DomainError extends Error {
  readonly code: DomainErrorCode;
  readonly details: Record<string, unknown>;
  declare readonly [DOMAIN_ERROR_BRAND]: true;

  constructor(code: DomainErrorCode, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
    this.details = details;
    Object.defineProperty(this, DOMAIN_ERROR_BRAND, { value: true });
  }
}

export function isDomainError(error: unknown): error is DomainError {
  if (!(error instanceof Error)) return false;
  const candidate = error as Error & {
    readonly [DOMAIN_ERROR_BRAND]?: unknown;
    readonly code?: unknown;
  };
  return (
    candidate[DOMAIN_ERROR_BRAND] === true &&
    typeof candidate.code === 'string' &&
    DOMAIN_ERROR_CODES.has(candidate.code)
  );
}
