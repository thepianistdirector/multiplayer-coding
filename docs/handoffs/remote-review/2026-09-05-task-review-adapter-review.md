# Independent source review — textual task publication review adapter

Subject: frozen `/tmp/tanduna-task-publication-review.patch`, two new files against235ec12. Review copy `/tmp/tanduna-foundations-review`. Source assessment context read from `/tmp/tanduna-task-publication-assessment.md`. No subject edits, provider calls, task execution, broad suites or delegation.

**APPROVED as a disabled-by-default adapter foundation; no material source blocker found.** This does not approve publication integration, a live provider route or collaborator visibility changes.

Snapshot creation validates the complete versioned shape, clones before the first await, hashes supplied task fields without whitespace/array normalization, and deeply freezes detached content. Approval identity/revision/selected option key, task revisions, model instructions, ordered tasks and dependencies participate. The existing execution revision hash is unchanged. The adapter recomputes the request binding before processing and uses the detached request during async lifecycle/provider work.

Disabled mode stays PENDING without onRunning or transport work. Configured operation announces RUNNING only through the optional callback before transport; a rejected callback prevents the provider request. Timeout/cancellation returns FAILED even for uncooperative transport/body reads and does not promote a late result. The structured result binds request ID, snapshot hash, scope and exact ordered task IDs; verdict and blocking findings must agree, limitations are required, and reported provider/model/time/usage facts are retained. Injected transports always return fixture evidence, which the publication predicate rejects.

Integration limits are explicit and necessary: the predicate only establishes that the supplied request/result match and that result provenance is provider. The caller must still compare the current saved snapshot/approval, manage durable attempts, and enforce publication policy atomically. The approved option's actual frozen wording must be included in the text supplied for review, rather than assuming its key alone gives the reviewer that context. A real provider may only be composed after root's explicit route/configuration authority; this source has no environment/provider activation. A PASSED textual review is not task execution, code validation or completed contributor work.

Independently reproduced in isolated clone, Node22.23.2:
`pnpm --filter @multiplayer/server exec vitest run tests/task-publication-review.test.ts -t 'ordinary task publication review'`
**37 passed**. All fixture tests; no real provider call.

Not run: publication persistence/PG/browser/runtime because none is implemented by this two-file patch. Root owns subsequent integration and material reproduction.
