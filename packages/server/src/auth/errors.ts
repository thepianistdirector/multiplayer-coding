import { DomainError, type DomainErrorCode } from '@multiplayer/domain';

/**
 * `REAUTH_REQUIRED` is specified for the reauth gate but is not yet on
 * `DomainErrorCode` (packages/domain is locked for this package). The runtime
 * `code` is still `REAUTH_REQUIRED` so the web layer can branch on it.
 */
export const REAUTH_REQUIRED_CODE = 'REAUTH_REQUIRED' as DomainErrorCode;

export function reauthRequiredError(
  message = 'Recent reauthentication required',
): DomainError {
  return new DomainError(REAUTH_REQUIRED_CODE, message);
}
