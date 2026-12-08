/**
 * The bio a new account starts with, and the test for "still the default".
 * Accounts created before the rename, and the account-transfer SQL functions in
 * migrations 0023-0026, wrote the former product name; those still count as the
 * default so a parked profile keeps being recognised.
 */
export function defaultBio(name: string): string {
  return `${name} on Tanduna`;
}

export function isDefaultBio(bio: string, name: string): boolean {
  return bio === defaultBio(name) || bio === `${name} on MULTIPLAYER`;
}
