# Auditor 05 — Projects / orgs / memberships / capabilities

**Area:** Projects / orgs / memberships / capabilities  
**Overall:** PARTIAL. Domain role→capability maps and visibility helpers are real. `MultiplayerApp` enforces `requireCap` on many writes and hides private slugs from anonymous search. That is not Phase 1 / Phase 8 done: live app is a file-backed store, SQL RLS is a stub, several mutations have no capability check, contribution terms are absent, and private chat can leak by channel id.

## Capability matrix (server vs UI-only)

Source: `packages/domain/src/capabilities.ts`. Server gate: `requireCap`. UI only hides a button on three pages.

| Capability | Server mutation | UI |
| --- | --- | --- |
| `project.view` | `requireView` / `getPublicProject` | Layout + public page map `DomainError` → `notFound()` |
| `project.configure` | **Unused** | Settings/general stub |
| `project.invite` | `inviteToProject` | **No invite UI** |
| `project.manage_roles` | `grantBuilder` only | Access settings stub |
| `channel.read` | **No read API** | Channel page does not check. **IDOR** |
| `channel.write` | `postMessage`; `vote` reuses this | Composer shown to any signed-in user; server rejects |
| `proposal.create` / `open_vote` / `decide` | Implemented | Decide hidden unless cap |
| `task.create` / `assign` / `accept_pledge` | Implemented | Incomplete UI gates |
| `runner.register_personal` | **Not checked** | Pairs for any session user |
| `runner.register_project` | PROJECT path + Scale grant | Org runners stub |
| `run.start` / `run.cancel` | `offerPledge` / `cancelRun` | Cancel hidden unless cap |
| `repo.connect` / `release.publish` | **Unused** | Integrations/releases stubs |
| `pr.review` | `reviewPullRequest` | Hidden unless cap |
| `treasury.view` | **No list method** | Public visitors can see balance via `getPublicProject` |
| `treasury.manage` | **`creditTreasury` has no `requireCap`** | No allocate UI |
| `billing.manage` | `sponsorBuilder`, `applyCapacityPass`. **`applyPlan` has no actor/cap** | Billing stubs |
| `audit.view` | Writes only; **no list/export** | Audit pages empty |

**Org-cap union bug:** `capabilitiesFor` unions org-role caps onto a project whenever the actor is an org member after `requireView` passes. On a **public** org project, `ORG_OWNER`/`ORG_ADMIN` gets `ALL` without project membership. Docs say effective access still requires project membership.

**Mutations with no capability check:** `applyPlan`, `creditTreasury`, `createJam` (empty guard), `addJamTrack`, `scoreSubmission`, `pairRunner` PERSONAL, runner event helpers.

## Requirement verdicts

| ID | Verdict | Notes |
| --- | --- | --- |
| PROJ-01 | PARTIAL | UI selects all visibilities/kinds; does not send `organizationId`, SPDX, or terms. UNLISTED never seeded |
| PROJ-02 | PARTIAL | UNLISTED enumerable in Explore for any authorized user. Spec: not indexed |
| PROJ-03 | PARTIAL | Search/slug 404 yes. Channel IDOR and release IDOR fail. No OG/autocomplete/analytics tests |
| PROJ-05 | VERIFIED_DONE (server) | `acceptInvite` as BUILDER skips `assertExternalBuilderQuota` |
| PROJ-06 | PARTIAL | Server yes; no sponsor/request UI |
| PROJ-07 | STUB | Defaults OPEN_SOURCE to MIT. No picker. No gate on pledge |
| PROJ-08 | MISSING | No acknowledgement model |
| PROJ-09 | PARTIAL | Maps exist. Seed only assigns a subset of roles. No `changeRole` |
| PROJ-10 | PARTIAL | Pattern correct where used; rule is not true for every mutation + RLS |
| ORG-01 | PARTIAL | Create + billing id + inheritance. Policies/audit/repos stubs |
| ORG-02 | PARTIAL | Only `ORG_OWNER` is ever assigned |
| ORG-03 | PARTIAL | Invite+accept do not charge. No accept-invite UI. `sponsored` stays false |
| ORG-04 | STUB | Domain map correct; no integration test; channel IDOR bypasses |
| PROF-03 | MISSING | No consented private badges |

## Channel / release IDOR

- `channels/[channelId]/page.tsx` loads messages by `channelId` only. Layout authorizes `projectSlug`. `/p/neon-colony/channels/{asterChannelId}` leaks private chat.
- `projects/.../releases/[releaseId]/page.tsx` — no `requireView`.

## Phase criteria

Phase 1 criteria 2–4 and Phase 8 criteria 1, 2, and 4 are not met. `docs/implementation-status.md` overclaims this area.

## Gaps for plan

1. `getScopedChannel(projectSlug, channelId, userId)` requiring `project.view` **and** `channel.read`.
2. Enforce `channel.read` on every message/thread/subscription read. Seed `ORG_BILLING_ADMIN` test.
3. Stop union-without-membership.
4. Authorize every mutation listed above.
5. SPDX required for OPEN_SOURCE and COMMUNITY_JAM; block external contribution if null.
6. PROJ-08 acknowledgement before code submit on PRIVATE_COMMERCIAL.
7. Accept-by-token route; invite UI; `acceptInvite` must not grant Active Builder without quota or `sponsored: true`.
8. UNLISTED: seed + tests; Explore uses `isDiscoverablePublicly` only.
9. `createProject`: validate enums; require org membership to set `organizationId`.
10. RLS to match the matrix including channels/messages.
11. Non-leak suite: OG, autocomplete, analytics, error envelope, channel-id and release-id probes.
12. PROF-03 consented anonymized badges.
13. Org Phase 8: real policies, audit export, contribution terms, sponsor-on-invite.
14. Replace implementation-status checkboxes for this area.
