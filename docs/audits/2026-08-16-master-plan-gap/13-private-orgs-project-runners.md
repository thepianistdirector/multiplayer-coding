# Auditor 13 — Private orgs / Project Runners / privacy

**Area:** Private orgs / Project Runners / privacy  
**Overall:** Partial. Domain visibility and invite-to-join-free are real. Phase 8 UI, GHUB-04 tokens, PROF-03 badges, PROJ-08 terms, org policies, and audit export are mostly missing. `docs/implementation-status.md` marks Phase 8 done.

## Privacy proof

Seed: org `aster-labs` + `project-aster` (PRIVATE / PRIVATE_COMMERCIAL).

### What holds (unauthorized Aster)

| Surface | Result |
| --- | --- |
| Anonymous / stranger search | Hidden (`canEnumerateInSearch`) |
| Alice slug probe | Hidden (`getPublicProject` → `requireView`) |
| Org slug probe | Hidden (`NOT_FOUND`) |
| Landing | Public only |
| Profile owned-projects | Public only — `/u/founder` lists no projects |
| Explore e2e logged out | Hidden |
| HTTP slug 404 | `/p/*`, `/projects/*`, `/o/*` |
| Site OG | Generic root metadata only — no per-project `generateMetadata` |
| Scoped task/run/PR | Cross-slug blocked |
| RLS intent (SQL) | Public-only select; test is string grep |

### Leaks and weak proofs

1. **Channel IDOR** — `/p/neon-colony/channels/{asterChannelId}` renders Aster messages.
2. **Release page** unauthenticated and unscoped.
3. **Explore/search when logged in** use `searchProjects(userId)` — founder sees Aster on `/explore`.
4. **Public demo copy names Aster** — sign-in “Project Aster owner”; seed display name `Aster Member`.
5. **`PRIVATE_PROJECT` vs `NOT_FOUND`** — distinct codes; JSON that serializes `error.code` enumerates existence.
6. **SQL RLS is not the live path** and is incomplete. `organizations` / `organization_members` have no RLS.
7. **`registerJamTeam` only `requireView`** — founder can attach Aster to a public jam.
8. Platform admin bypasses privacy (intended, but untested as a leak surface).
9. Scenario C is thin: no OG, 30 invitees, sponsorship, or tenant-isolated run/PR/chat/audit/Treasury.

## Sponsored slots

Join/invite do not charge (ORG-03 membership). Sponsorship math exists (`sponsorBuilder`, sponsored bypass of external quota). Plans: free 0, Boost 20, Scale 100.

Gaps: no sponsor UI; `acceptInvite` as BUILDER skips quota and does not set `sponsored`; Scenario C invites BUILDER then accepts unsponsored; new-project form cannot set `organizationId`; no org “sponsor all invitees” policy.

## Project Runner

Gating present: PROJECT ownership requires `runner.register_project` + `assertProjectRunnerAllowed` (Scale flag). Scenario C pairs `Aster project runner`. Host stores only `publicKey`.

GHUB-04 absent: no installation-token mint; host lease `secretRefs: []`; no in-memory install-token handling in runner-core; no Project Runner UI; no negative test without Scale; no Docker Project Runner backend.

RUNR-02 half-met. GHUB-04 not met.

## Org UI

No `/o/[orgSlug]/layout.tsx` and no org nav. `loadOrgWorkspace` is the only shared guard.

| Route | Class |
| --- | --- |
| `/o/[orgSlug]` | Thin real — name, billingAccountId, project list |
| `/projects` | Thin real |
| `/members` | Thin real — raw userId + role |
| `/billing` | Copy only |
| `/runners` `/treasury` `/policies` `/audit` `/settings` | Shell |

§29.16 missing: sponsored capacity, policy violations, pending reviews, active build capacity, audit/security, explicit Private state.

PROJ-08: no contribution terms, no ack before `offerPledge`.  
PROF-03: no consent flags, no anonymized private badges.

## Gaps for plan

1. Fix IDOR loaders (channel, release) like `getScopedTask`.
2. Split discovery: Explore/public search = `isDiscoverablePublicly` only.
3. Stop naming Aster in public UI.
4. Collapse `PRIVATE_PROJECT` to `NOT_FOUND` at every HTTP/JSON boundary; add OG/error/autocomplete tests.
5. Finish RLS to match `rls-policy-matrix.md` including orgs.
6. GHUB-04: mint short-lived installation tokens into encrypted lease secrets; memory only.
7. Project Runner product: org `/runners` register/list/revoke; fail without Scale.
8. Sponsored slots product: sponsor action; `acceptInvite` must not grant unsponsored BUILDER past quota.
9. PROJ-08 / PROF-03.
10. Org workspace 29.16 + `createProject` accepts `organizationId`.
11. Block private projects from public jam galleries unless explicitly published.
12. Rewrite Scenario C; uncheck Phase 8 until it passes.
