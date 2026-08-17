export type Uuid = string;

export function assertUuid(value: string, label = 'id'): Uuid {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new Error(`Invalid ${label}`);
  }
  return value;
}
