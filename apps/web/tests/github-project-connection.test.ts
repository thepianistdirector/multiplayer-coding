import { describe, expect, it } from 'vitest';

import { buildGitHubAppInstallUrl } from '../lib/github-project-connection.js';

describe('GitHub project connection helpers', () => {
  it('builds the selected-repository installation URL with caller state', () => {
    expect(buildGitHubAppInstallUrl('tanduna-connect', 'opaque-state')).toBe('https://github.com/apps/tanduna-connect/installations/new?state=opaque-state');
  });
});
