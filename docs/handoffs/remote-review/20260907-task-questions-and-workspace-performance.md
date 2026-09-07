# Task questions and workspace query integration

This local candidate records critical task questions and explicit maintainer decisions, bounds the workspace switcher's database work, and repairs concurrent message retries. It is not yet deployed. The owner settled decision authority: a maintainer records the decision and may cite a decided poll; poll results and channel replies do not resolve questions automatically.

## Behavior and review

Task questions preserve their task revision, scoped channel, exact question and blocked work. Maintainers append WAIT, CONTINUE or STOP decisions using the expected decision revision. Exact nonce retries preserve the original result; changed input conflicts. Reads distinguish the recorded historical answer from current state and enforce current task/channel/poll visibility. Existing capabilities remain authoritative. Migration0050 adds guarded functions, append-only decision storage and forced RLS; no execution, lease, pledge, task-status or poll mutation follows a decision. Both application backends and five MCP tools implement this contract. No web question editor or agent wakeup is added.

Independent review reproduced and closed malformed enum, URL and UTF-16 parity defects before integration. The R2 closure passes original negative-control probes and file/PostgreSQL/MCP boundary checks. Copyable setup and public reference documentation now describe the exact32-tool source inventory, explicit maintainer authority, historical/current revision handling and hosted acceptance limits. Exact catalog assertions remain explicit; the three obsolete27-tool assertions failed before correction and pass afterward.

The workspace switcher retains target authorization, ordering, RLS and domain visibility while filtering and limiting the navigation query before loading rows. Exact native outputs match at8/80/800 projects across visibility, membership, invitation and revocation cases. Query counts fall26→10 anonymously and37→13 when signed in; at800 projects the observed row payload falls343,341→3,361 serialized bytes. Local and artificial-latency measurements are not production navigation claims. Independent14-case native review passes.

Concurrent message retries previously caught a uniqueness error then queried an already-aborted PostgreSQL transaction. A targeted ON CONFLICT(channel_id,nonce) DO NOTHING insert permits reading the committed winner in a fresh statement. It retains the existing first-saved-body behavior and single creation event. Real two-client barrier tests fail on the old implementation and pass on the correction; unrelated nonce/channel writes remain independent.

## Verification and release boundary

Combined runtime subject242c5dbca2f6ba1d460429418cd74b4279e32215 passes664 file-backed tests and925 PostgreSQL tests, with22 appropriate PostgreSQL skips and24 RLS cases included. Native matrix:103 files, exit0,226.99 seconds. Twelve pg deprecation warnings are retained, not suppressed or described as resolved. Root's subsequent documentation/catalog correction passes846 web tests,18-package types/lint, format and production build; no backend byte changed for that correction.

An independent populated0049→0050 rehearsal preserves exact existing project/channel/member/task/publication-entry/proposal/option rows and verifies50 migration ledger entries, forced RLS, guarded writes and restricted raw decision/citation columns. Its separate fixture has no populated frozen revision/publication history; the full matrix covers existing frozen-plan upgrade paths. All task databases and raw evidence are retained. The migration is additive, but production application and hosted role readback remain untested until an authorized release.

Durable evidence is retained under `/home/codex/tanduna-unified-20260906/integration-r34-1056/`. Local immutable reviews and commands are in `/tmp/tanduna-t156-r2-review-1123/`, `/tmp/tanduna-workspace-perf-review-1116/`, `/tmp/tanduna-message-retry-review-1045/`, `/tmp/tanduna-r34-pg-matrix-1130/` and `/tmp/tanduna-t156-guidance-1129/` and copied into the durable integration supplement.

Actual authenticated hosted Codex/Claude conversation and decision calls with browser/database readback remain pending. Full T156, the whole product roadmap, user acceptance, real Feedback issue delivery and contact destination delivery are not completed by these local checks. Production remains the separately verified R32 until a later release record establishes otherwise.
