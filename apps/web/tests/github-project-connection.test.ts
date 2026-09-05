import { describe, expect, it } from 'vitest';

import { buildGitHubAppInstallUrl, parseGitHubInstallationCallback, projectConnectedRepositoryFacts } from '../lib/github-project-connection.js';

describe('GitHub project connection helpers', () => {
  it('builds the selected-repository installation URL with caller state', () => {
    expect(buildGitHubAppInstallUrl('tanduna-connect', 'opaque-state')).toBe('https://github.com/apps/tanduna-connect/installations/new?state=opaque-state');
  });

  it('parses only positive installation ids and known setup actions', () => {
    expect(parseGitHubInstallationCallback(new URLSearchParams('installation_id=99&setup_action=install&state=opaque'))).toEqual({ installationId: 99, setupAction: 'install', state: 'opaque' });
    expect(() => parseGitHubInstallationCallback(new URLSearchParams('installation_id=0&setup_action=install'))).toThrow('installation id');
    expect(() => parseGitHubInstallationCallback(new URLSearchParams('installation_id=99&setup_action=remove'))).toThrow('setup action');
  });

  it('projects public and license facts while preserving stable repository and owner ids', () => {
    const result = projectConnectedRepositoryFacts({
      repository: { id: 42, nodeId: 'R_42', name: 'project', fullName: 'octo/project', owner: { id: 7, nodeId: 'U_7', login: 'octo' }, private: false, htmlUrl: 'https://github.com/octo/project', defaultBranch: 'main' },
      license: { key: 'agpl-3.0', name: 'GNU AGPLv3', spdxId: 'AGPL-3.0', htmlUrl: 'https://github.com/octo/project/blob/main/LICENSE', path: 'LICENSE' },
    });
    expect(result).toMatchObject({ repositoryId: 42, repositoryNodeId: 'R_42', ownerId: 7, ownerNodeId: 'U_7', ownerLogin: 'octo', visibility: 'PUBLIC' });
    expect(result.license?.spdxId).toBe('AGPL-3.0');
  });
});
