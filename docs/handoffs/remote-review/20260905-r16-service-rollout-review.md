# R16 staged review-service rollout

Decision: APPROVED for root's ordered rollout of the staged service. This review did not activate it or run a production/provider call.

Staged checkout `/home/codex/tanduna-work/task-review-service-r16` is clean at `92b79413783cf3ee441cd6e4477694c3221d17b2`. Its V2 parser/types, draft modules, plan-list modules, QA22 frozen-wave projection and migration0038 match the independently reviewed source byte-for-byte. The existing TypeScript loader matches too.

The staged wrapper `/home/codex/tanduna-work/run-production-task-reviews-r16.mjs` differs from the active wrapper in exactly one import path, pointing to the staged checkout. Existing dedicated-project configuration checks and private configuration file references are unchanged; no private values were read. Remote Codex mode, platform_public scope, existing Codex binary route, batch2 and timeout120000ms remain identical. Active unit still uses Node22.23.2, the old working directory/wrapper and a five-minute start timeout; its timer remains waiting on the existing schedule. Nothing was modified.

Compared with active baseline bd52f0e, the CLI review adapter, worker, PG worker, launcher script, file review persistence, root package manifest and lockfile are byte-identical. The material parser change is exactly the previously approved V1/V2 union and strict V2 wave validation. V1 shape/digest behavior remains supported; V2 names/order/assignments enter the same request/hash binding. No model/provider/timeout/batch behavior is changed.

Inspected root local startup evidence reports an enabled, project-scoped empty queue with zero processed records. Earlier independent tests cover V1 compatibility, V2 lifecycle, populated0038 upgrade, and V2 fixture evidence; root's actual local PG/Codex V2 proof remains separate evidence, not repeated here.

Required sequence for root: apply/review migration0038 first; switch the existing service WorkingDirectory to task-review-service-r16 and ExecStart to Node22 plus the staged r16 wrapper; reload the unit and verify its next/current run uses that pair; only then expose web V2 submission. Preserve the existing schedule and other settings. Avoid overlapping old/new invocations during the switch. Do not re-enable the V1-only worker while V2 records are queued.

No broad suites, private environment reads, source edits, active-unit changes, production mutations or provider invocations were performed. This approves staged source/configuration compatibility, not completed activation or a live review outcome.
