# R25 integrated candidate validation

Recorded September 6, 2026 at 08:09 UTC by the sole replacement director. This is local candidate acceptance, not a PR, main merge, production migration or deployment claim. Parent checkpoint: `4b337d1e65622fe02e138db7dddecf2bc27727cf`; deployed R24 source: `1069ac8ce1fbbb6aae73700e3e5bec89fbbdfe0a`. Exact final commit is recorded in the subsequent packaging result rather than self-referenced here.

## Result and changed behavior

Repository-first creation verifies a personally owned GitHub candidate before atomic project/repository creation. A provider error leaves no half-created project; exact intent replay and repeated OAuth discovery are handled. Public projects require a public repository. Input and actor-bound staged image intent survive OAuth, uncertain responses and reload.

Projects support private staged PNG/JPEG/WebP, six selected images, eight MiB selected total, two MiB each, alt/caption/reference details, deliberate cover/order/removal, and expected-gallery conflict protection. Actual authoritative gallery readback controls whether creation details are confirmed. A concurrent metadata edit can leave the project successfully created while preserving earlier local intent for explicit comparison/apply/save. Media bytes enforce current visibility and ownership with private/no-store/nosniff responses.

Structured task requirements persist repository/base, model preferences, skills, scope, deliverable and verification expectations through guarded current-revision edits. Host observations bind the actual saved repository connection. New V3 publications freeze the requirements and observations; V1/V2 remain reconstructable. Missing requirements or observations produce actionable changes-requested instead of a fabricated passing review. An explicit anonymous public observation factory is available for authorized public content operations; default runtime remains installation-scoped and never falls back anonymously. Public facts do not prove installation permission or execution.

The 27-tool MCP inventory adds repository selection, task-planning fields and bounded conversation reads. Channel reads support authorized deterministic paging and inclusive revisits, without scheduling or exactly-once guarantees. Fable-authored guidance reuses a person's existing bounded posting authorization, keeps GitHub actions under separate authority, and records unresolved questions in ordinary client notes. Durable critical-decision semantics remain pending Lucas.

## Automated evidence

Node22.23.2 and existing locked dependencies. Commands ran from the primary checkout with the owning package where appropriate. Full local PostgreSQL database `tanduna_onboarding_finalpg_050344` was task-specific, with inherited production environment variables unset.

| Check | Result | Evidence |
| --- | --- | --- |
| `pnpm typecheck` | 18 packages pass | `/tmp/tanduna-r25-final-typecheck-050344.log` |
| `pnpm lint` | 18 packages pass | `/tmp/tanduna-r25-final-lint-050344.log` |
| `pnpm --filter @multiplayer/web build` | Final production build pass | `/tmp/tanduna-r25-final-build-050344.log` |
| Complete web Vitest | 546 pass / 73 files | `/tmp/tanduna-onboarding-web-full3-050344.log` |
| Complete server file Vitest | 571 pass / 213 backend skips / 83 files | `/tmp/tanduna-onboarding-server-full2-050344.log` |
| `TEST_PG=1 pnpm --filter @multiplayer/server test -- --fileParallelism=false` | 768 pass / 17 expected skips / 83 files | `/tmp/tanduna-onboarding-server-fullpg2-050344.log` |
| Final public observer GitHub package | 121 pass | `/tmp/tanduna-public-source-github-root-050344.log` |
| Final observer/persistence/brief file checks | 41 pass / 14 backend skips | `/tmp/tanduna-public-source-server-root-050344.log` |
| Final observer persistence PostgreSQL | 25 pass / 2 backend skips | `/tmp/tanduna-public-source-pg-root-050344.log` |
| Final guidance/docs/channel tests | 12 pass | `/tmp/tanduna-conversation-guidance-root-tests-050344.log` |
| `git diff --check` | Pass | Root check before freezing |
| `pnpm format:check` | FAILED: six pre-existing paths | `/tmp/tanduna-onboarding-format-all-050344.log` |

The format baseline is `.codex/handoff/tanduna-2026-09-04/edge-lease-delivery-pair2.json`, `packages/config/src/index.ts`, `packages/config/tests/analytics-config.test.ts`, `packages/db/src/schema.ts`, `pitch/demo-model.js`, and `pitch/index.html`. Five are unchanged; exact HEAD schema independently reproduces its pre-existing publication-table formatting. Only new wrapping was corrected. No unrelated baseline rewrite was used to claim a green full-format gate.

Inherited fixture failures were distinguished by exact4b comparison and repaired with explicit historical publication fixtures or actual V3 requirements, preserving DRAFT denial and frozen/claim gates. Cold1000-task pagination fixtures now ANALYZE seeded tables without widening the45-second tolerance or removing any forward/reverse assertions. Product V3 wave projection was corrected from schema2-only to schema2/3. The historical V1 migration fixture is explicitly V1 rather than calling the current V3 submit path and pretending it is old data.

## Local runtime evidence

Primary production build, dedicated PostgreSQL, synthetic GitHub provider only; no hosted user session was invented. Reports and source drivers:

- `/tmp/tanduna-onboarding-browser-050344/report.json`: seven groups covering1440/390/320, atomic provider failure/retry, JPEG/WebP upload/privacy, full local OAuth callback retention and candidate deduplication, durable upload-response loss/reload replay, gallery order/cover and real CAS409, public/private byte visibility.
- `/tmp/tanduna-onboarding-browser-recovery-050344/report.json`: three groups covering a real second `PgApp.updateStagedProjectMediaDetails` during provider wait, successfully created project with retained intent, three layouts/reload/keyboard explicit apply/save, and cover removal only after save.
- `/tmp/tanduna-onboarding-png-keyboard-050344/report.json`: actual PNG upload/readback and empty-alt error link/keyboard focus/corrected save.

No page errors or unexpected console errors. Root viewed primary and pressure screenshots. Lost-response injection uses the original browser upload key and known image bytes in a real HTTP201 request before suppressing the response because Playwright route.fetch omitted multipart file bytes; the earlier400 was a harness failure, not evidence of durable storage. The concurrent metadata change uses the actual app mutation, not direct fixture SQL. Local visibility mutation is explicitly a fixture operation. These proofs do not assert actual GitHub OAuth/network behavior in production.

## Independent review and migration boundaries

Stable subjects were independently inspected; root reproduced material focused checks and reviewed the complete proposal diffs. Key retained reports include:

- `/tmp/tanduna-ui-combined-review-050344.md`:94 independent UI/SSR/route tests, no open findings.
- `/tmp/tanduna-candidate-dedup-review-050344.md`: repeated OAuth candidate fix closed,13file/13PostgreSQL.
- `/tmp/tanduna-conversation-reads-review-050344.md`: public DRAFT/invitee authorization correction closed,9file/9PostgreSQL.
- `/tmp/tanduna-public-source-observer-review-050344.md`:115 suite tests plus3 independent public/App separation and saved-binding probes; no findings.
- `/tmp/tanduna-pg-acceptance-review-050344-HANDOFF.md`:57 PostgreSQL tests plus populated0044→0045 preservation/boundary proof.
- `/tmp/tanduna-force-upgrade-root-report-050344.json`: independently reproduced root populated0044→0045 upgrade, exact frozen rows/grants/policies preserved, idempotence and role checks.

Ordered candidate migrations are0041,0043,0044,0045.0042 was reserved but is unnecessary.0045 only enables FORCE RLS on the three existing task-publication tables; it changes no policy, grant or role. Production still has only through0040. The bytea media store follows the accepted bounded temporary storage decision, not a new object storage service or provider dependency.

## Remaining external acceptance

Feature PR creation, main merge, final exact-commit packaging and production release remain pending. SSH push exists; authenticated remote PR creation does not currently exist in available tools. Hosted authenticated repository-first creation, correction flow and actual Codex/Claude MCP login/write/readback are NOT TESTED. No14-project task-contract update, review pass, poll vote or publication is implied. No social posting, billing/private rollout or durable critical-decision authority was added. Active scope and human dependencies remain in `.planning/STATE.md` and `HUMAN-TASKS.md`.
