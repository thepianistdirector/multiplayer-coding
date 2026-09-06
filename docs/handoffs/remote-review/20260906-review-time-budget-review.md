# Independent scheduled-review time-budget review

**APPROVED for future invocations only.** Proposed settings: `TANDUNA_TASK_REVIEW_TIMEOUT_MS=300000`, `TANDUNA_TASK_REVIEW_BATCH_SIZE=1`, service `TimeoutStartSec=360`. No implementation changes, service mutations, review invocations or private configuration-value reads were performed during this review.

## Exact inspected context

- Active checkout `/home/codex/tanduna-work/task-review-service-r16`, commit `92b79413783cf3ee441cd6e4477694c3221d17b2`.
- Wrapper source `/home/codex/tanduna-work/run-production-task-reviews-r16.mjs` currently assigns120000ms and batch2. Its private JSON file was NOT opened; inspection was limited to wrapper code and non-secret systemd properties.
- `systemctl --user show` confirms oneshot service, current startup limit5minutes, existing five-minute calendar timer `*-*-* *:00/5:00`, and the existing Node22/wrapper/working-directory route. No service/timer state was changed.

## Functional compatibility

`scripts/review-task-publications.mjs:27–30` accepts integer timeouts through300000inclusive. Lines50–51 pass the same configured value both to the Codex adapter and the saved attempt-recovery configuration, preserving grace5000. `task-publication-codex.ts:435–451` accepts that same maximum and applies it to the bounded whole adapter attempt, including input preparation, CLI/version startup and review. On timeout the existing process abort path terminates the child group; the unchanged250ms escalation and terminal FAILED classification remain in effect.

`task-publication-worker.ts:33–45` accepts batch1 and processes sequentially, so the proposed one-item batch has one maximum300-second review rather than two possible300-second reviews competing with a360-second unit startup budget. The extra60seconds is nominal process startup/persistence/cleanup headroom, not a second model attempt or evidence relaxation.

`pg/task-publications.ts:325–333` persists the new attempt deadline as reservation time +300000+5000. Current-attempt checks at terminal persistence still enforce exact attempt identity and expiry. Existing persisted attempts keep their already-recorded deadline; the new setting does not extend or replace an invocation already running. Preserve that invocation and its result.

CLI model remains `gpt-6-astra`, requested reasoning `high`, existing `forced_login_method="chatgpt"` account route, version check, schema, request/snapshot binding, text-only findings and output parsing all remain unchanged. This increases an actual execution time budget; it does not alter tests, result requirements, publication acceptance or provider evidence.

## Relevant limits and rollout notes

- The actual terminal-result recovery margin remains **5seconds**. `TimeoutStartSec=360` does not extend the305-second application attempt deadline. Very slow final database work may still miss that deadline; this proposal does not promise otherwise.
- The existing due queue selects PENDING and expired RUNNING, **not FAILED** (`pg/task-publication-worker.ts:40–41`, `task-publication-worker.ts:20–24`). Therefore changing settings alone will not rerun the existing Motion/Lore timeout failures. Reuse the existing explicit failed-review retry path when separately authorized; do not silently alter their status or current findings.
- With a five-minute calendar timer, a review approaching300seconds plus startup/cleanup can still be active at the next tick. The same unit is left running rather than duplicated; a tick may be skipped, so this is not a guarantee of one completed review every five minutes. This behavior is documented in the [official systemd timer manual source](https://raw.githubusercontent.com/systemd/systemd/main/man/systemd.timer.xml) at its Description section.
- Keep timer, model/account configuration, project scope, result schema, grace and all unrelated settings unchanged. Verify future wrapper values and loaded unit timeout after root's normal configuration reload; no restart/cancellation of the existing invocation is needed for this approval.

No blocking configuration/lifecycle incompatibility found. No inference is made that the longer budget guarantees successful review of40–48task plans. Report each actual future terminal result separately. This is source/configuration review only; no new provider run or review result is claimed.
