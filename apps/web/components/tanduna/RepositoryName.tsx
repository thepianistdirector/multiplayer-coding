/**
 * A GitHub owner/name that may wrap after the slash, never inside either word. Pair it with
 * `break-words` so a single word wider than its column still wraps instead of overflowing.
 */
export function RepositoryName({ fullName }: { fullName: string }) {
  const slash = fullName.indexOf('/');
  if (slash < 0) return <>{fullName}</>;
  return (
    <>
      {fullName.slice(0, slash + 1)}
      <wbr />
      {fullName.slice(slash + 1)}
    </>
  );
}
