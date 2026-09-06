# R8 final source/export review

APPROVE frozen source/export candidate235ec12a9d5471769a83d130f2d26cd4d37f4b5d for the authorized release sequence. No blocking source/export findings.

- `/home/codex/tanduna-work/release-node22-source` is clean at235ec12. The complete diff from healthy10b8e9f contains exactly the eight named account/guide/Node22 paths; no server-package, Home or held followed-home delta.
- AccountAction.tsx, Frame.tsx and the focused account-navigation test match the previously approved frozen account UI byte-for-byte. GuideContent's complete diff matches the separately approved current-guides patch. Package manifest is exactly10b8e9f plus engines.node=22.x. Endpoint/helper/test files are the separately approved ordinary logout implementation reported by root; this final packaging review does not repeat that implementation review.
- `/home/codex/tanduna-handoff/r8-flat-mapping.json` names235ec12 and maps271 source files unchanged. Every exported source file was independently byte-compared with its committed235ec12 blob:271 match, zero mismatches.
- Five configuration transforms bring the artifact to exactly276 files; zero unmapped or missing artifact files, excluding build/dependency/provider metadata directories. All five config files are byte-identical to the prior approvedR7flat configuration. Flat package retains engines.node=22.x.
- Home is byte-identical to10b8e9f. Held FollowedProjects.tsx, pg/followed-projects.ts and both followed-home test files are absent from the candidate; no held query is present in the unchanged server package diff. Existing ordinary follow/unfollow control remains from healthy baseline.

Root reports actual local PostgreSQL browser proof of logout, lost response after write/retry, cleared cookie, reload/login and native no-JavaScript POST, plus both frames1440/390/320 pending/error/dismiss without overflow/errors. Those are root runtime evidence, not reviewer-run tests. No new suites, provider writes, source edits or deployment actions were performed by this reviewer.

This approves source/export identity and bounded integration scope. Root must still verify the actual provider deployment's Node22 build, READY state/domain alias and live interactions before making release claims.
