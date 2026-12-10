export function buildGitHubAppInstallUrl(appSlug: string, state?: string): string {
  const slug = appSlug.trim();
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(slug)) throw new Error('GitHub App slug is invalid');
  const url = new URL(`https://github.com/apps/${encodeURIComponent(slug)}/installations/new`);
  if (state !== undefined) {
    if (state.trim() === '') throw new Error('GitHub installation state is invalid');
    url.searchParams.set('state', state);
  }
  return url.toString();
}
