# Auditor 02 — Requirements matrix

**Area:** Requirements matrix  
**Overall:** **32 VERIFIED_DONE**, **42 PARTIAL**, **7 STUB_OR_FAKE**, **13 MISSING**, **0 UNVERIFIED**

`.planning/REQUIREMENTS.md` contains 94 IDs. The file’s “88 total” coverage line does not match the checkbox/traceability lists.

Runtime is a file-backed in-memory `MultiplayerApp` (`.data/app.json`). `GITHUB_MODE` / `BILLING_MODE` “live” are the same mock adapters. Postgres/RLS is not the live path. Domain types are often ahead of app/service/UI/RLS.

## Table

| ID | Phase | Status | Evidence | Gap |
| --- | --- | --- | --- | --- |
| AUTH-01 | 1 | MISSING | `apps/web/app/auth/callback/page.tsx` placeholder; no OAuth client | No GitHub OAuth sign-in |
| AUTH-02 | 1 | MISSING | Sign-in is email+password only | No magic-link flow |
| AUTH-03 | 1 | VERIFIED_DONE | Local demo form + `signIn` | File-backed local passwords (`local:${password}`) |
| AUTH-04 | 1 | PARTIAL | Reserved list + SQL `unique (lower(username))` | `isReservedUsername` never called; onboarding stub |
| AUTH-05 | 1 | PARTIAL | Cookie session + `sessions` model | No device list or revoke; sessions page stub |
| AUTH-06 | 1 | MISSING | No reauth/step-up | Sensitive ops use the same session cookie |
| AUTH-07 | 1 | STUB_OR_FAKE | Account settings page | No delete/export workflow |
| AUTH-08 | 1 | STUB_OR_FAKE | Callback placeholder | No redirect allowlist; no GitHub App vs user-token split |
| PROF-01 | 1 | STUB_OR_FAKE | User has `bio`/`locale` | No avatar, skills, links, timezone persistence |
| PROF-02 | 2 | PARTIAL | `/u/[username]` lists public owned projects | No verified GitHub identity; no evidence |
| PROF-03 | 8 | MISSING | No badge types or UI | — |
| PROF-04 | 10 | MISSING | No block/mute tables or methods | — |
| PROJ-01 | 1 | VERIFIED_DONE | `createProject` + new-project form | File-backed, not Postgres |
| PROJ-02 | 1 | VERIFIED_DONE | Visibility helpers + `searchProjects` | Live path is file store; SQL RLS is projects SELECT only |
| PROJ-03 | 1 | PARTIAL | Generic “Project not found”; explore e2e | Channel page skips view checks; release page loads by ID; no OG |
| PROJ-04 | 7 | VERIFIED_DONE | Quota + `!archivedAt` count | No archive mutation/UI |
| PROJ-05 | 1 | VERIFIED_DONE | `joinCommunity` + free join UI + test D | File-backed |
| PROJ-06 | 7 | VERIFIED_DONE | `grantBuilder`/`sponsorBuilder` + test D | File-backed |
| PROJ-07 | 1 | PARTIAL | `licenseSpdx` defaults MIT | No SPDX picker; no gate before external code |
| PROJ-08 | 8 | MISSING | No acknowledgement model or UI | — |
| PROJ-09 | 1 | VERIFIED_DONE | Roles + capability map + `requireCap` | Some mutations skip caps |
| PROJ-10 | 1 | PARTIAL | Many writes use `requireCap` | `creditTreasury`/`createJam` unguarded; chat read open; SQL SELECT-only |
| ORG-01 | 1 | PARTIAL | `createOrganization` + org overview | Policies/runners/repos pages are titles only |
| ORG-02 | 1 | VERIFIED_DONE | `ORG_ROLES` + map + unit test | No UI to assign org roles |
| ORG-03 | 8 | VERIFIED_DONE | `acceptInvite` + test C | File-backed |
| ORG-04 | 1 | PARTIAL | Billing admin lacks `channel.read` in map | Channel page does not check `channel.read` |
| DISC-01 | 2 | PARTIAL | Copy present on landing | Headline is not `Build wild things together.` |
| DISC-02 | 2 | PARTIAL | `/explore` + `q` | No category/open-needs/active-build/sort/cursor pagination |
| DISC-03 | 2 | PARTIAL | Substring on name/tagline/slug | Not Postgres FTS; no profiles/needs/tasks/proposals/releases/jams |
| DISC-04 | 2 | PARTIAL | Formula in `trending.ts` | Domain-only; unused by explore |
| DISC-05 | 2 | VERIFIED_DONE | Public routes exist | Pages are thin; release page has no visibility check |
| CHAT-01 | 2 | PARTIAL | Four columns on `/p/*` | No ⌘K palette or ⌘P switcher |
| CHAT-02 | 2 | PARTIAL | `authorType` + in-process presence | Thread stub; no reactions/mentions/attachments/typing |
| CHAT-03 | 2 | PARTIAL | Nonce idempotency; `deletedAt` unused | No edit history, sanitized markdown, or keyset pagination |
| CHAT-04 | 2 | MISSING | No channels/messages tables or RLS | Private chat readable by channel id |
| CHAT-05 | 2 | PARTIAL | Context rail `hidden xl:block` | No mobile bottom nav or sheets |
| PROP-01 | 3 | VERIFIED_DONE | Four panels on proposal detail | Resource commitments are copy-only |
| PROP-02 | 3 | VERIFIED_DONE | `vote()` only stores ballots | — |
| PROP-03 | 3 | PARTIAL | `transitionProposal` + machine | Votes/decisions do not persist proposal revision |
| TASK-01 | 3 | PARTIAL | Criteria + status + list | No dependencies, labels, assignments, board |
| TASK-02 | 3 | VERIFIED_DONE | `updateTask` + test B | File-backed |
| TASK-03 | 3 | PARTIAL | Approve can set `DONE` | No evidence or manual-completion reason gate |
| SLOT-01 | 3 | VERIFIED_DONE | `QUOTA_CONSUMING_SLOT_STATES` | — |
| SLOT-02 | 7 | VERIFIED_DONE | Free 5 + pass + test D | File-backed |
| SLOT-03 | 3 | PARTIAL | Check then push | No DB transaction or advisory lock |
| RUNR-01 | 5 | PARTIAL | Hashed pairing on edge; rust pair | Web `pairRunner` skips codes; keys in files; JS CLI pair is fake |
| RUNR-02 | 8 | PARTIAL | `assertProjectRunnerAllowed` + test C | No org-machine credential isolation |
| RUNR-03 | 5 | VERIFIED_DONE | Capability report + forbidden keys | Not used by TS `pairRunner` |
| RUNR-04 | 5 | VERIFIED_DONE | `RunnerPolicy::conservative` | Not applied in TS app pairing |
| PLED-01 | 5 | PARTIAL | Stores `taskRevisionHash` | Signature is `sig:${user.id}:${taskId}`; no verify |
| PLED-02 | 5 | VERIFIED_DONE | Manifest+lease+audit | File-backed |
| PLED-03 | 5 | PARTIAL | `canAutoStart` defined | Never called; `acceptPledge` always leases |
| EXEC-01 | 5 | VERIFIED_DONE | Hash/single-use/TTL | File-backed + edge duplicate |
| EXEC-02 | 5 | VERIFIED_DONE | `LEASE_REPLAY` / mismatch tests | — |
| EXEC-03 | 5 | PARTIAL | Build Room lists events | No UI stream; no hidden-reasoning filter |
| EXEC-04 | 5 | VERIFIED_DONE | `blockProviderLimit` + test E | — |
| EXEC-05 | 5 | PARTIAL | Simulated tests+draft PR | No real git push/fork; mock GitHub |
| EXEC-06 | 5 | VERIFIED_DONE | Simulated adapter + UI + test A | — |
| GHUB-01 | 4 | MISSING | No App install API; in-memory adapter | — |
| GHUB-02 | 4 | PARTIAL | HMAC + route | No delivery-ID store; no idempotent side effects |
| GHUB-03 | 6 | PARTIAL | Local git/gh flags | No real local `git`/`gh` execution in product path |
| GHUB-04 | 8 | MISSING | `encryptedSecrets: []` / `secretRefs: []` | No installation token in lease |
| GHUB-05 | 4 | STUB_OR_FAKE | Local `pr.state = approved` | Pretends review succeeded without GitHub confirm |
| GHUB-06 | 4 | VERIFIED_DONE | Mock adapter + webhook tests | “live” mode is the same mock |
| GHUB-07 | 4 | VERIFIED_DONE | `draft: true` + policy deny | — |
| BILL-01 | 7 | PARTIAL | Pure `resolveEffectiveEntitlements(grants, now)` | Not specified `resolveEntitlements(subject, activeGrants, planDefinitions, now)` |
| BILL-02 | 7 | VERIFIED_DONE | `PLAN_DEFINITIONS` + tests | — |
| BILL-03 | 7 | PARTIAL | Quota errors include `resolution` | No downgrade UX; no over-quota resolution flow |
| BILL-04 | 7 | PARTIAL | HMAC + map + mock checkout | No portal, grace, failed-payment, or reconciliation |
| BILL-05 | 7 | VERIFIED_DONE | Mock adapter + test | — |
| TRES-01 | 7 | VERIFIED_DONE | Micro-unit ledger + `creditTreasury` | File-backed |
| TRES-02 | 7 | VERIFIED_DONE | `assertNoWithdrawal`; no withdraw method | — |
| TRES-03 | 7 | PARTIAL | `creditTreasury(..., reason)` | No `audit()`; no admin/capability check |
| JAM-01 | 9 | PARTIAL | `createJam` + form | Auth `if` is empty; no rules/branding/rubric/prizes |
| JAM-02 | 9 | VERIFIED_DONE | `registerJamTeam` grants in-window + test F | File-backed |
| JAM-03 | 9 | PARTIAL | `demoUrl` + `releaseId: null` | No repo or activity record |
| JAM-04 | 9 | PARTIAL | `scoreSubmission`/`jamGallery` | Rubric is a free string |
| JAM-05 | 9 | VERIFIED_DONE | Expired jam grants drop + test F | Prize fulfillment absent (allowed outside Treasury) |
| NOTF-01 | 2 | PARTIAL | Flat `inbox()` | No category filters |
| NOTF-02 | 10 | STUB_OR_FAKE | Notifications settings page | No prefs, mute, digest, archive |
| NOTF-03 | 10 | MISSING | `packages/notifications` is a type only | No email templates |
| REPU-01 | 10 | PARTIAL | `computeReputation` | Domain-only; not projected; no anti-gaming |
| MODR-01 | 10 | MISSING | No report/block/mute/ban/slow-mode APIs | — |
| MODR-02 | 3 | PARTIAL | `requestBuilder`; joiners default `MEMBER` | No `REQUEST_TO_BUILD` field |
| MODR-03 | 10 | STUB_OR_FAKE | Admin moderation heading | No queue, freeze, or tombstones |
| SEC-01 | 1 | PARTIAL | RLS on 5 tables; TS mirror | Not every tenant table; no live Postgres matrix |
| SEC-02 | 10 | PARTIAL | Webhook HMAC; pairing rate limit; log redaction | No CSP, markdown sanitize, or general rate limits |
| I18N-01 | 10 | STUB_OR_FAKE | Five unused strings; `html lang="en"` | UI not translated |
| ACCS-01 | 10 | MISSING | One `aria-label`; no axe/keyboard tests | — |
| PERF-01 | 10 | MISSING | No budgets, virtualization, or measurements | — |
| OPS-01 | 0 | PARTIAL | Scripts exist; `db:reset` wipes files | Not a real migrate+services stack |
| OPS-02 | 5 | PARTIAL | Rust pair exists; `pnpm runner:dev` → JS stub | Documented flow does not pair a real runner |
| OPS-03 | 0 | VERIFIED_DONE | Seed users/projects/jam | File seed, not SQL seed |
| OPS-04 | 10 | VERIFIED_DONE | Runbooks under `docs/operations/` | Docs only; not exercised |

## Critical gaps (P0)

- **AUTH-01 / AUTH-02 / AUTH-08:** No GitHub OAuth or magic-link; callback is a placeholder.
- **CHAT-04 / PROJ-03 / ORG-04 / PROJ-10:** Private chat readable by channel id. Channels/messages not in SQL.
- **SEC-01:** RLS SELECT-only on five tables; running app is a JSON file.
- **GHUB-05:** Approve writes local `pr.state` and can mark tasks `DONE`.
- **TRES-03 / JAM-01:** Unguarded ledger credit; `createJam` authorization is a no-op.
- **PLED-01 / RUNR-01:** Fake signatures and web pairing; keys on disk.

## High gaps (P1)

Onboarding/sessions/reauth/delete; profile/settings; SPDX/ack; discovery FTS/filters; chat UX; proposal revision + task graph; GitHub App + streamed Build Room; billing downgrade/LS; jam object; notifications/reputation/moderation; i18n/a11y/perf/local DX.

## Gaps for plan

See unified report P0 + waves 1–10. This matrix is the denominator for requirement close-out.
