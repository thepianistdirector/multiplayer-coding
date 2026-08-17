export class NotImplementedError extends Error {
  readonly code = 'NOT_IMPLEMENTED' as const;

  constructor(method: string) {
    super(`NOT_IMPLEMENTED: ${method}`);
    this.name = 'NotImplementedError';
  }
}

export function notImplemented(method: string): never {
  throw new NotImplementedError(method);
}
