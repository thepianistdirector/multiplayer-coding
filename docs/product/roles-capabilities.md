<!-- generated-by: gsd-doc-writer -->
# Roles and Capabilities

Authorization is capability-based. Roles are convenience bundles. Server mutations and RLS policies check capabilities, never scattered role-name strings in UI components.

Source of truth for the maps below: `packages/domain/src/capabilities.ts` and `packages/domain/src/types.ts`.

## Project roles

| Role | Intent |
|------|--------|
| `OWNER` | Full project control including billing |
| `ADMIN` | Operate the project; cannot manage billing |
| `MAINTAINER` | Accept work, decide proposals, review, release |
| `REVIEWER` | Review PRs and participate socially |
| `BUILDER` | Take tasks, register a Personal Runner, start/cancel own runs |
| `MEMBER` | Social community participation |
| `OBSERVER` | Read-only community access |
| `SPONSOR` | View and allocate Treasury / sponsorship |

`OWNER`, `ADMIN`, `MAINTAINER`, `REVIEWER`, and `BUILDER` are Active Builder roles (`isActiveBuilderRole`). They consume personal external-builder entitlement unless the project or Organization sponsors the slot.

`MEMBER`, `OBSERVER`, and `SPONSOR` are social roles (`socialRoles`). They do not consume Active Builder quota.

## Organization roles

| Role | Intent |
|------|--------|
| `ORG_OWNER` | Full organization control including billing |
| `ORG_ADMIN` | Operate organization projects; cannot manage billing |
| `ORG_BILLING_ADMIN` | Billing, Treasury, and project view only — **not** private chat |
| `ORG_MEMBER` | Participate in organization projects they are invited to |
| `ORG_GUEST` | Restricted read access |

A billing admin cannot read private chat unless they also hold a project role that grants `channel.read`.

## Capability catalog

| Capability | Meaning |
|------------|---------|
| `project.view` | See project metadata allowed for the viewer |
| `project.configure` | Change general project settings |
| `project.invite` | Create invitations |
| `project.manage_roles` | Change member roles |
| `channel.read` | Read authorized channels |
| `channel.write` | Post to authorized channels |
| `proposal.create` | Create a proposal |
| `proposal.open_vote` | Open a voting window |
| `proposal.decide` | Record a maintainer decision |
| `task.create` | Create tasks |
| `task.assign` | Assign or claim routing |
| `task.accept_pledge` | Accept or reject an agent/resource pledge |
| `runner.register_personal` | Pair a Personal Runner into this project |
| `runner.register_project` | Register an organization-owned Project Runner |
| `run.start` | Start an authorized run |
| `run.cancel` | Cancel an authorized run |
| `repo.connect` | Connect or disconnect GitHub repositories |
| `pr.review` | Submit review actions through GitHub |
| `release.publish` | Publish a project release record |
| `treasury.view` | See Treasury balance and ledger |
| `treasury.manage` | Allocate credits / sponsorships |
| `billing.manage` | Change paid plans and payment methods |
| `audit.view` | Read audit events |

Platform-admin routes (`/admin/*`) use a separate platform-admin capability, not a project role.

## Project role → capability matrix

| Capability | OWNER | ADMIN | MAINTAINER | REVIEWER | BUILDER | MEMBER | OBSERVER | SPONSOR |
|------------|:-----:|:-----:|:----------:|:--------:|:-------:|:------:|:--------:|:-------:|
| `project.view` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `project.configure` | ✓ | ✓ | | | | | | |
| `project.invite` | ✓ | ✓ | ✓ | | | | | |
| `project.manage_roles` | ✓ | ✓ | | | | | | |
| `channel.read` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `channel.write` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | | |
| `proposal.create` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | | |
| `proposal.open_vote` | ✓ | ✓ | ✓ | | | | | |
| `proposal.decide` | ✓ | ✓ | ✓ | | | | | |
| `task.create` | ✓ | ✓ | ✓ | | | | | |
| `task.assign` | ✓ | ✓ | ✓ | | | | | |
| `task.accept_pledge` | ✓ | ✓ | ✓ | | | | | |
| `runner.register_personal` | ✓ | ✓ | | | ✓ | | | |
| `runner.register_project` | ✓ | ✓ | | | | | | |
| `run.start` | ✓ | ✓ | ✓ | | ✓ | | | |
| `run.cancel` | ✓ | ✓ | ✓ | | ✓ | | | |
| `repo.connect` | ✓ | ✓ | ✓ | | | | | |
| `pr.review` | ✓ | ✓ | ✓ | ✓ | | | | |
| `release.publish` | ✓ | ✓ | ✓ | | | | | |
| `treasury.view` | ✓ | ✓ | ✓ | ✓ | ✓ | | | ✓ |
| `treasury.manage` | ✓ | ✓ | | | | | | ✓ |
| `billing.manage` | ✓ | | | | | | | |
| `audit.view` | ✓ | ✓ | ✓ | | | | | |

ADMIN is `ALL` minus `billing.manage`. OWNER is `ALL`.

## Organization role → capability matrix

| Capability | ORG_OWNER | ORG_ADMIN | ORG_BILLING_ADMIN | ORG_MEMBER | ORG_GUEST |
|------------|:---------:|:---------:|:-----------------:|:----------:|:---------:|
| `project.view` | ✓ | ✓ | ✓ | ✓ | ✓ |
| `channel.read` | ✓ | ✓ | | ✓ | ✓ |
| `channel.write` | ✓ | ✓ | | ✓ | |
| `treasury.view` | ✓ | ✓ | ✓ | | |
| `treasury.manage` | ✓ | ✓ | ✓ | | |
| `billing.manage` | ✓ | | ✓ | | |
| Remaining OWNER caps | ✓ | ✓ except billing | | | |

`ORG_ADMIN` is `ALL` minus `billing.manage`. Effective access to a given project still requires project membership (or an explicit org policy that grants it). Billing-admin capabilities do not imply `channel.read`.

## Channel permissions

Channels may further restrict `channel.read` / `channel.write` via `channel_permissions`. A user must have both the project capability and channel permission.

Private and unlisted projects never grant `project.view` to anonymous users. Public non-draft projects are viewable without membership; write still requires membership.

## Contribution modes

Independent of roles, a project has a contribution mode that gates agent execution:

| Mode | Effect |
|------|--------|
| `OPEN_DISCUSSION_ONLY` | Chat and proposals only; no agent runs |
| `REQUEST_TO_BUILD` | Default for new public projects. Builder access is requested |
| `APPROVED_BUILDERS` | Only approved builder roles may pledge |
| `MAINTAINER_INVITE_ONLY` | Maintainers invite builders explicitly |
| `ISSUES_ONLY_NO_AGENT_RUNS` | Tasks exist; runners cannot start |

## Enforcement rules

1. Evaluate `hasCapability` / `assertCapability` on every mutation.
2. RLS helper functions (`current user`, `active membership`, `project capability`, `public visibility`) must be used instead of ad-hoc subqueries that recurse.
3. A revoked member loses access immediately. Do not cache authorization in the client as the source of truth.
4. Service-only tables in the `private` schema are never exposed through the anon or authenticated PostgREST roles.

Helpers live in `packages/domain/src/capabilities.ts`:

- `capabilitiesForProjectRole`
- `capabilitiesForOrgRole`
- `unionCapabilities`
- `hasCapability` / `assertCapability`
- `isActiveBuilderRole`
- `socialRoles`
