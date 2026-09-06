# Existing reviewer worker: explicit-project configuration recovery

APPROVED for the four named public projects, through the existing supported projects host. This is a configuration correction only; it does not repair platform-wide queue discovery or prove a provider review has succeeded.

Read-only subject: `/home/codex/tanduna-work/run-production-task-reviews-r16.mjs` and its actual imported service checkout `/home/codex/tanduna-work/task-review-service-r16` (HEAD92b79413783cf3ee441cd6e4477694c3221d17b2). Reviewed existing `scripts/review-task-publications.mjs`, `packages/server/src/pg/task-publication-worker.ts`, `task-publication-worker.ts`, the adapter's environment/model selection, and publication review wrapper gates. No private environment/CA values were read.

## Evidence and exact configuration

Root evidence `/home/codex/tanduna-handoff/review-queue-runtime-diagnostic.json`: current_user app_user, no actor, zero publication rows. `/home/codex/tanduna-handoff/review-queue-actor-diagnostic.json`: same application role with the existing owner's actor context reads four SUBMITTED/PENDING records, each reason disabled, and the four projects are PUBLIC. Reason disabled in a saved PENDING record does not prevent the enabled CLI worker from reviewing it; due selection keys on status PENDING.

Retain the wrapper's dedicated-project connection validation, SSL configuration, existing Codex binary, enabled mode, timeout and existing ChatGPT login. Set only the supported scope values:

```text
TANDUNA_TASK_REVIEW_MODE=remote_codex
TANDUNA_TASK_REVIEW_SCOPE=projects
TANDUNA_TASK_REVIEW_ACTOR_ID=usr_supabase_e681975670444be1971aa9cff45c4523
TANDUNA_TASK_REVIEW_PROJECT_IDS=prj_concept_commonwild,prj_concept_motion_foundry,prj_concept_lore_commons,prj_concept_patchwork_studio
TANDUNA_TASK_REVIEW_DATABASE_URL=<existing APP_DATABASE_URL value in place>
TANDUNA_CODEX_BINARY=/home/codex/.local/bin/codex
TANDUNA_TASK_REVIEW_BATCH_SIZE=2
TANDUNA_TASK_REVIEW_TIMEOUT_MS=120000
```

`TANDUNA_TASK_REVIEW_QUEUE_DATABASE_URL` is not used in projects mode and can be omitted/removed from this wrapper's task-specific environment. Do not replace the application URL with the service connection, alter any grants, or change private connection values. Root reports the service connection lacks SELECT on task_publications; this proposal does not attempt to bypass that.

The four observed pending publication IDs (diagnostic did not associate each with a project, so no pairing is inferred):

- tpub_834d8d9e8f1f7bcd9d628314f6bbdcc6
- tpub_f0791b3ef85df65ed833a4ecb5d9d8a1
- tpub_4d4edbabba4c36a863ecd0fc258aae6a
- tpub_c320e83c7d0f5bb14f79571658c8171b

## Why the supported path fits

Projects mode does not create the unscoped queue pool. `createPgTaskPublicationWorkerHost` uses the existing application pool inside `withActor(actorId)` for due metadata, with `project_id = ANY(explicitIds)`, status SUBMITTED and review PENDING or expired RUNNING, ordered globally by created_at/id and bounded by the batch limit. It then invokes the ordinary `app.reviewTaskPublication(actorId,id)` wrapper, which rechecks task.create capability and current attempt/state, records actual provider evidence, and keeps provider calls outside the transaction. No task text is executed, no vote is cast and no plan is published by the worker.

The actual service checkout supports both V1 and V2 publication snapshots. CLI adapter remains the approved Codex path with explicitly requested gpt-6-astra/high, existing ChatGPT login in place, and no API-key fallback. Its child environment allowlist excludes database URLs and provider API keys. The configured actor authorizes the ordinary application mutation; evidence still identifies the Tanduna Codex process and does not imply a model/account owned by that actor.

Root should run the already planned read-only host.listDue check before switching the wrapper: limit10 can verify all four metadata records without invoking review; actual execution remains batch2. It is useful to confirm the actor still has task.create for each project because visible metadata alone is not a blanket mutation authorization. Current wrapper preserves those checks at review time.

## Limits and operational meaning

- This covers only these explicit four projects. Other/new creators' submissions are not discovered. The original all-public-platform scheduling requirement remains partially unresolved until a supported existing queue-reader connection is provisioned separately; no coverage claim should imply otherwise.
- Two successful due reviews are attempted per sweep. Four pending records need at least two sweeps (or two explicitly authorized invocations). Actual CLI/account availability, review duration/output and persisted outcomes remain runtime evidence, not established by this config review.
- CHANGES_REQUESTED/FAILED are not automatically selected again; FAILED requires the existing explicit requeue path. Expired RUNNING uses its persisted retryAfter. A PASSED review advances only to the existing reviewed/votable stage, not poll approval/publication.
- The projects host relies on explicit IDs and current actor scope; unlike platform_public mode it does not itself filter PUBLIC visibility or prefilter current capability before LIMIT. These four are currently PUBLIC and visible to the owner in the supplied diagnostic. If visibility/authority changes, reevaluate this temporary scope; repeated capability failures in the earliest due rows can obstruct later rows. Do not silently extend this fallback to other/private projects.
- Root owns wrapper replacement, schedule handling, read-only preflight and actual provider execution/monitoring. This reviewer invoked neither the reviewer nor production queries and changed no source, wrapper, timer, data, permissions, account settings or private values.
