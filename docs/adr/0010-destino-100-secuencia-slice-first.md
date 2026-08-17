# ADR 0010 — Destination is 100% of the master plan; sequence is slice-first

- **Status:** Accepted
- **Date:** 2026-08-17
- **Deciders:** MULTIPLAYER engineering (unified Fable 5 + GPT 5.6 Sol audit; execution plan 2026-08-17)

## Context

The master plan (`MULTIPLAYER_COMPREHENSIVE_CODEX_BUILD_PROMPT.md`) defines v1 as 94 requirements (AUTH-01 … OPS-04), phases 0–10, screens §29, scenarios A–G, and Definition of Done §48.

Two independent audits estimated honest completion at 18–24%. The repository is a file-backed vertical prototype with real domain rules, not the v1 product. Status docs had claimed phases 0–10 shipped; GSD state had claimed 0% and empty apps. Both were false.

Cutting **scope** would abandon requirements the plan treats as v1. Cutting **sequence** is required: a trusted contribution slice must exist before amplitude (Build Jams, admin, billing UI, the remaining route inventory, desktop).

ADRs 0001–0009 still stand. They describe the destination architecture. This ADR only orders the work against the distance those decisions have not yet traveled.

## Decision

1. **Destination:** 100% of master plan v1. That means all 94 requirements DONE (not PARTIAL), scenarios A–G as **product E2E** (browser → API → Postgres → edge/runner), and DoD §48 signed. Out-of-scope §9 stays out of scope (no native Git hosting, no auto-merge/deploy, no equity/withdrawal, no managed compute, joining remains free, local-first credentials).

2. **Sequence:** slice-first. Close **A + B + C + D + G** as product E2E before amplitude (Build Jams, admin, billing UI, remaining §29 screens, desktop). Amplitude is waves 6–10 in the unified plan, not a substitute for the slice. Do not start Jams/admin/desktop as a way to look complete.

3. **Postgres is the only product authority.** `PERSISTENCE_MODE=file` / `.data/app.json` is a non-concurrent unit-test fixture, not a production or multi-tab runtime. RLS is mandatory on every tenant table.

4. **The only runner is the Rust binary** (`crates/runner-cli`). The TypeScript `apps/runner-cli` was removed. In-process `executeSimulatedRun` / `simulate_completion` are not product paths.

5. **Edge is fail-closed.** Unauthenticated leases, optional bearer, `CORS *`, and arbitrary `ownerId` on pair-start are defects, not defaults.

6. **Overclaim is forbidden.** Status checkboxes require a cited test at the taxonomy level the requirement implies (`implemented` → `integrated` → `persisted` → `security-tested` → `E2E-tested` → `production-proven`). In-memory A–G tests are taxonomy 1–2 and are not §47 acceptance.

7. **`MultiplayerApp` public methods** are the porting contract onto transactional commands/queries. Extract a modular monolith (`identity`, `projects`, `work`, `execution`, `integrations`, `billing`, `trust`) after the execution slice, not before.

Execution waves: [unified 100% plan](../reviews/2026-08-16-unified-audit-and-100-plan.md) §9 and [execution plan](../audits/2026-08-17-plan-ejecucion-maestro.md).

## Consequences

- Visible surface shrinks in Wave 0 (delete theatrical routes) and grows only when a wave’s exit evidence exists.
- Planning artifacts (`.planning/STATE.md`, `docs/implementation-status.md`, `docs/completion-report.md`, README claims) track ~20% and Wave 0 in progress — never “0% empty repo” and never “phases 0–10 shipped.”
- File-backed demo accounts and Vitest A–G remain useful as unit evidence; they do not authorize a completion report.
- ADR 0001 (Postgres/RLS), 0002 (GitHub SoT), 0004 (local-first runner), and 0005 (signed pledge/lease) become true only when the corresponding wave exit criteria are met.
