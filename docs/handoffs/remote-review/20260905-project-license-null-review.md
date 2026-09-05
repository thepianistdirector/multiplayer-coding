# Explicit-null project license — independent review

Decision: APPROVED. No blocking finding.

Frozen patch `/tmp/tanduna-project-license-null.patch`, three paths against `6ecdd6a53cee17df8cca5e189e19b5f8c6732fda`, applied in `/tmp/tanduna-project-license-null-independent`. Author/primary/release source unchanged.

Both creation expressions now default only when licenseSpdx is undefined. An explicit null therefore remains unknown, explicit AGPL-3.0 remains AGPL-3.0, and omission keeps the existing OPEN_SOURCE→MIT default. File project construction and PG create_project_guarded argument agree. The existing SQL function stores the supplied nullable argument directly and the project mapper preserves null. No existing stored record is rewritten, no new default is introduced and no migration/control/MCP transport is changed.

Independent checks, Node22.23.2 and locked offline dependencies:

- `pnpm --filter @multiplayer/server exec vitest run tests/project-license-null.test.ts -t 'ordinary public project license intent'`: file 3/3 PASS.
- Same exact command with TEST_PG=1 and own disposable database `tanduna_license_null_independent_20260905`: PG 3/3 PASS.
- Tests assert all three intent cases on creation and getPublicProject readback; file persistence is reloaded into a fresh app, while PG additionally inspects the committed project row. The public-query calls in these tests use the owner viewer ID; no separate anonymous browser claim is made.
- Server `exec tsc --noEmit`: PASS.
- `git diff --check`: PASS.

Root should replay the actual MCP create using licenseSpdx:null and preserve that expected null; this reviewer did not invoke a client/provider or mutate production. Previous wrongly defaulted records are not silently repaired by this prospective fix. No broad Auth/RLS/security suite was run.
