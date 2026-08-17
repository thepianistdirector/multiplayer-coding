/** Shared row mappers. Area modules may import this file; they must not import each other. */

export function asRecord(row: object): Record<string, unknown> {
  return row as Record<string, unknown>;
}
