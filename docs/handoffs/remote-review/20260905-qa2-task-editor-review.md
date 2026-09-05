# Independent QA2 task-editor review

APPROVE the revised frozen seven-file `/tmp/tanduna-qa2-task-editor-r2.patch`, base `17c6f5565c2df44345fba7f41830d0351f7283a6`. Review clone `/tmp/tanduna-qa2-task-editor-review-source`. No subject or primary source edits.

## R1 finding — corrected in R2

**P3 — Preserve each unchanged occurrence when normalized scope text is duplicated.** `apps/web/lib/task-edit-form.ts:79` uses `saved[field].find(...)` independently for every submitted item. A saved array with two commands that normalize to the same text but have different LF/CRLF bytes reuses the first saved occurrence for both. Saving an unrelated field therefore changes the second command's bytes, contrary to this patch's explicit unchanged-scope guarantee.

Actual frozen helper reproduction, imported with Node22 `--experimental-strip-types`:

```text
saved:     ["echo first\necho next", "echo first\r\necho next"]
submitted: ["echo first\r\necho next", "echo first\r\necho next"]
result:    ["echo first\necho next", "echo first\necho next"]
unchanged: false
```

Requested correction: retain matching saved occurrences independently rather than repeatedly selecting the first. A same-position match or consumed-occurrence approach should account for insertion/removal and retain submitted bytes for genuinely new items. Add an ordinary focused regression with duplicate normalized commands and mixed saved line endings. No command execution or production occurrence is claimed. Root owns dispatch/integration of the correction.

## Otherwise reviewed

- Replacement model notes compare submitted originalModelNote with the current saved note before mutation. Existing atomic expectedRequirement CAS still protects writes after that read. Untouched stale Add notes preserve the saved note; explicit remove/clear behavior is unchanged. TaskModelForm is keyed by serialized requirement in the parent, preserving its existing prop-reset behavior.
- Scope fields submit independent ordered items, not newline-split commands. Existing expectedRevision, authoritative save, publication immutability and error/input retention paths remain. Size validation covers each scope array's combined text.
- Claimed-task test now explicitly models LEGACY_UNREVIEWED, preserving the correct new-draft claim prohibition. Separate draft correction asserts saved brief/frozen snapshot content and post-submit edit rejection.
- Server implementations, claim/publication guards, migrations and provider behavior are not changed by this subject.

## Independent checks

Offline frozen installation PASS; `git diff --check` PASS. Exact named commands under Node22:

- `pnpm --filter @multiplayer/web exec vitest run tests/task-actions.test.ts -t 'ordinary task form actions'`:9 PASS.
- `pnpm --filter @multiplayer/web exec vitest run tests/task-edit-form.test.ts -t 'ordinary task revision form'`:9 PASS.
- `pnpm --filter @multiplayer/server exec vitest run tests/task-revision-editor.test.ts -t 'ordinary task revision editor'`:4 PASS, file fixture.

22 selected tests passed independently. The targeted imported-helper reproduction above fails the unchanged-byte condition despite those passes.

Author's handoff additionally reports4 PG revision-editor cases,8 file/PG claim-state cases, build/typechecks and10 real local browser checks. I read `/tmp/tanduna-qa2-task-editor-evidence/report.json` (errors[], failure:null) and visually inspected its320px scope screenshot; these remain **author runtime evidence**, not independently rerun browser/PG proof. Root owns integrated reproduction. No production/provider/auth/security suite or execution performed by this review.

R2 disposition: APPROVE. Applied the exact two-file incremental `/tmp/tanduna-qa2-task-editor-r2-delta.patch` onto the reviewed R1 copy. The helper now favors the same saved position, then consumes each remaining matching occurrence at most once. Both added regressions cover unchanged mixed-ending duplicates plus reordered/removed/new items. Independently reran the exact task-edit-form ordinary pattern:11 PASS. R1 action9/file4 checks remain applicable because those source paths are unchanged. No new browser/build/PG claim for R2; root owns final integrated reproduction. The prior defect reproduction is retained above as review history.
