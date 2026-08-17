# Completion report

**Date:** 2026-08-17  
**Product:** MULTIPLAYER  
**Authority:** [Unified audit + 100% plan](./reviews/2026-08-16-unified-audit-and-100-plan.md) §6 and §47; [implementation-status.md](./implementation-status.md)

---

## Disclaimer — this is not master-plan §47 acceptance

This file reports **only** the seven Vitest in-memory scenarios A–G in `packages/server/tests/scenarios.test.ts`.

They exercise `MultiplayerApp` in-process against a seeded in-memory database (and, after first boot, the same shapes as `.data/app.json`). They are taxonomy **level 1–2** evidence (`implemented`, in-process). They are **not**:

- master plan §47 acceptance
- Playwright / browser E2E
- Postgres + RLS
- an integrated web → edge → Rust runner loop
- permission to mark phases 0–10, the route inventory, or v1 as shipped

A prior version of this report claimed a runnable local v1 and treated A–G as accepted. That claim is **withdrawn**. Product verdicts below are copied from unified audit §6 (worse-wins). Do not use this file as a ship checklist.

---

## What may be claimed here

| Allowed | Not allowed |
| --- | --- |
| The seven Vitest names, files, and in-memory PASS/PARTIAL results | “A–G passed” as product |
| Taxonomy level 1–2 | Taxonomy 3–6 |
| The holes each test does not cover | Route inventory, live adapters, SQL RLS, Playwright |

---

## Scenarios A–G (Vitest in-memory only)

Suite: `packages/server/tests/scenarios.test.ts` — `describe('acceptance scenarios A–G')`.  
Runner: Vitest. Persistence under test: in-memory `MultiplayerApp` / `seedApp()`.

| Esc | Vitest title | In-memory result | Taxonomy | Product (§6 / §47) | What the unit actually exercised | Holes vs product bar |
| --- | --- | --- | --- | --- | --- | --- |
| A | `A: public contribution through simulated runner to draft PR` | PASS | 1–2 | **FAIL** | Join → builder grant → `pairRunner` → `offerPledge` (string signature) → `acceptPledge` → `claimLease` → `completeSimulatedRun` → local draft PR → `reviewPullRequest` marks task `DONE` | Product bar is browser → DB → edge → Rust runner → draft PR. Signature is fake; no auto-start; PR is mock; no contribution history; review is a local write |
| B | `B: task bait-and-switch invalidates pledge and unused lease` | PASS | 1–2 | **PARTIAL** | `updateTask` changes acceptance criteria; pledge → `INVALIDATED`; unused lease revoked; `claimLease` throws | No re-pledge path; Accept can remain visible after `INVALIDATED`; not transactional; no runner-race or UI |
| C | `C: private startup is invisible and invitees join free` | PASS | 1–2 | **FAIL** | `searchProjects` omits Aster; `getPublicProject` throws for an outsider; one invitee accepts; `applyPlan` + project runner object created in memory | One invite, not 30; no OG/API/autocomplete suite; no sponsor-on-invite; org pages and channel IDs still leak on the web |
| D | `D: free limits, social join, sponsorship, and Capacity Pass` | PASS | 1–2 | **PARTIAL** | 4th owned project blocked; social joins exceed 3; 4th unsponsored builder blocked; sponsor + Capacity Pass unlock a 6th slot | No archive/upgrade UI; invite-as-BUILDER can bypass quota; not concurrent; not Postgres |
| E | `E: provider limit preserves checkpoint` | PASS | 1–2 | **PARTIAL** | `blockProviderLimit` sets `BLOCKED_PROVIDER_LIMIT` and keeps checkpoint `before-limit` | Method is called directly; no Codex JSONL, gateway, or Build Room UI (wait / other-pledge / new-route) |
| F | `F: Build Jam create, grant, submit, judge, gallery, expiry` | PASS | 1–2 | **FAIL** | Uses the **seeded** jam; register team; `submitJam`; `scoreSubmission`; gallery average; grant expires; project row remains | Not authorized create; no create-project, structured rubric, or manage UI; `createJam` auth body is empty |
| G | `G: security — private hide, forged webhook, replayed lease, revoked runner` | PASS | 1–2 | **FAIL** | Search hides PRIVATE; forged GitHub HMAC fails; lease replay → `LEASE_REPLAY`; revoked runner cannot claim | Silos only: no attachment quarantine; no live SQL RLS; channel IDOR on the web; edge is fail-open |

Related domain units (still not §47): `packages/domain/tests/pledge-lease.test.ts` (revision invalidation, lease replay/mismatch), `packages/domain/tests/visibility.test.ts` (search/view helpers), `packages/domain/tests/entitlements.test.ts` (owned-project and slot quotas). Same taxonomy ceiling: **implemented**, in-process.

---

## Product E2E (not claimed)

| Esc | Required for §47 | Status |
| --- | --- | --- |
| A | Browser: join → builder → signed pledge → accept → Rust sim runner via edge → WS events → draft PR mock → confirmed review → DONE + evidence | Missing |
| B | A + transactional `updateTask` invalidates pledge/lease; claim fails; UI; runner race covered | Missing |
| C | Aster invisible in search, OG, autocomplete, `/o/*`, chat, PR, billing, analytics; invitee enters without paying | Missing |
| D | Limits 3/3/5 with resolution UI; 4th blocked under concurrency; Capacity Pass; cancel revokes; social joins free | Missing |
| E | Real Codex or JSONL fixture → `BLOCKED_PROVIDER_LIMIT` + checkpoint in Build Room; no bypass | Missing |
| F | Authorized jam, tracks, team, temporary grant, evidenced submission, judges+rubric, gallery, expiry without delete | Missing |
| G | RLS matrix, forged webhook, lease replay, anonymous IDOR → 404, attachment policy, enforced sandbox, fail-closed edge | Missing |

Playwright A–G against Postgres: **0 / 7**.

---

## How to replace this report

Write a new completion report only when a flow has been exercised at the required taxonomy level, with the test cited. Until Wave 10 / DoD §48, this file stays limited to the seven in-memory Vitest scenarios above.
