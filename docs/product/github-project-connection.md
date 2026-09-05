# GitHub project connection

Tanduna uses GitHub as the source of truth for repositories, issues, pull requests, reviews, checks, and releases. A GitHub App supplies repository authority for repositories explicitly selected during installation. GitHub sign-in identifies a Tanduna user through the existing Supabase OAuth flow; it does not grant repository access and is not exchanged for an installation token.

## GitHub App registration

The first useful connection needs these repository permissions:

- Metadata: read, to identify selected repositories and stable repository and owner IDs.
- Contents: read, to inspect repository facts and the detected license file.
- Issues: read, for issue discovery.
- Pull requests: read and write, for pull request and review discovery and creation of draft pull requests.
- Checks: read, to display check runs.
- Commit statuses: read, to display combined commit status.

It does not need administration, organization members, workflows, Actions, or Contents write permission for this slice. Draft pull requests are created from a branch that already exists in GitHub; this adapter does not push commits or create branches.

Subscribe to `installation`, `installation_repositories`, `issues`, `pull_request`, `pull_request_review`, `check_run`, `check_suite`, and `status`. Add `repository` if the product must react immediately to rename, archive, transfer, or deletion. Configure:

- Webhook URL: `{PUBLIC_APP_URL}/api/v1/github/webhook`
- Setup URL: `{PUBLIC_APP_URL}/api/v1/github/install/callback`
- Installation entry point: `https://github.com/apps/{APP_SLUG}/installations/new`
- User authorization callback: leave blank; user identity remains in Supabase GitHub OAuth.

The runtime will need an App ID, app slug, private key, webhook secret, public app URL, and the API version. Secrets belong in the runtime secret store and are not project data.

GitHub documents the permission model in [Choosing permissions for a GitHub App](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/choosing-permissions-for-a-github-app). The JWT and installation-token exchange follow [Authenticating as a GitHub App installation](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/authenticating-as-a-github-app-installation). Event payloads are defined in [Webhook events and payloads](https://docs.github.com/en/webhooks/webhook-events-and-payloads).

## Connection journey

1. A signed-in project maintainer chooses **Connect GitHub**. The server creates a short-lived, single-use connection state associated with that user and project, then redirects to the installation entry point.
2. The maintainer installs or updates the GitHub App and selects repositories. GitHub redirects to the setup URL with `installation_id`, `setup_action`, and the original state.
3. The server validates and consumes that state, confirms the actor may maintain the project, exchanges an App JWT for an installation access token, and lists only repositories visible to the installation.
4. The maintainer chooses the repository to connect. Tanduna persists the installation ID, GitHub repository ID and node ID, owner ID and node ID, repository name, default branch, visibility, and observed license facts. Login and repository names are display values and may change.
5. Repository reads use a fresh installation token. A draft pull request is shown as created only after GitHub returns the created pull request. API, timeout, permission, and malformed-response failures remain explicit; the adapter does not retry or substitute mock data.

The package client implements the installation token exchange, selected-repository listing, public and license facts, issues, pull requests, reviews, check runs, combined statuses, and confirmed draft pull request creation. It uses native cryptography and an injected HTTP transport, with no production dependency added.

## Contributor work and voting credit

GitHub activity alone does not create voting credit. A later authoritative workflow must correlate all of the following:

1. The GitHub actor's stable numeric and node IDs are explicitly linked to a Tanduna member. A matching username is insufficient.
2. GitHub confirms the relevant contribution and its repository, commit, pull request, review, and check state.
3. The work is accepted under the connected project's policy; opening a pull request alone is insufficient.
4. A project maintainer confirms the accepted work and resulting voting credit in Tanduna.
5. Tanduna persists an idempotent evidence reference and the maintainer confirmation before changing voting weight.

That persistence and voting mutation require server contracts and database work outside this adapter packet.

## Current integration gaps

This packet does not wire runtime configuration, setup-state persistence, project-to-installation persistence, callback or repository routes, UI, or webhook-specific reducers. The existing server currently supplies a placeholder repository name to its source-control adapter; live mode must remain disabled until the server resolves a connected repository by stable ID. `createGitHubAdapter({ mode: 'live' })` therefore fails explicitly. Production wiring must construct `createGitHubAppClient` and `createLiveGitHubAdapter` with stored installation mappings before enabling live repository operations.
