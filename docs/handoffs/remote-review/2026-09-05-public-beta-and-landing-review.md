# Independent ordinary review — public beta policy and landing clarity

Source: root's frozen nine-path beta working diff against `235ec12` in `/home/codex/tanduna-work/release-node22-source`, plus the separate four-path `/tmp/tanduna-landing-clarity.patch`. Reviewed together in isolated `/tmp/tanduna-public-beta-review`. No edits to either subject. No provider calls or security/Auth/RLS suites.

## Result

**Source approved for both bounded changes. No material blocker found.** Release remains conditional on root's exact PostgreSQL, build and browser evidence.

Beta behavior matches the latest explicit owner choice: public project creation bypasses the old active-owned quota; existing public projects receive `beta_free=true`; new public projects persist the flag. File hydration grandfathering handles old missing fields while preserving an explicit false flag. Both the file model and PostgreSQL mapper expose the marker. No payment activation is added.

I compared the replacement `create_project_guarded` body with the existing function in 0025. The only function differences are the `p_visibility <> 'PUBLIC'` condition around the existing quota check, inclusion of `beta_free` in the inserted columns, and its public-visibility value. Existing function controls and grants are retained, without an investigation or new control work. 0035 has no dependency on reserved 0034; the migration runner checks each filename independently, so a later 0034 addition is not skipped merely because 0035 was applied first. Required 0035 must precede deployment of its schema/map readers.

The permanent marker records the owner's future grandfathering promise. This change does not implement the end-of-beta switch or future billing; a later publication/billing slice must explicitly honor `betaFree` and end automatic public beta marking. Current copy presents that post-beta policy as future behavior and says payments/checkout are inactive.

Landing changes align with current source: project participation and voting are surfaced; capacity pledging/dispatch stay upcoming; confirmed-contribution voting credit remains upcoming; MCP is labelled beta with its confirmed email/password helper prerequisite and lack of complete Codex-client proof. The linked guide explicitly handles GitHub-only account limitations. Poll power begins at 1, eligible voters are snapshotted, and advisory recommendations do not replace a maintainer decision. Brand links now go to `/`; Home remains `/app`. Revealing existing hero facts at mobile widths changes no control; root should verify wrapping/spacing at 390 and 320.

## Independently reproduced

Using Node 22.23.2 in the isolated review copy, frozen offline install with `--ignore-scripts` passed (no dependency changes).

- `pnpm --filter @multiplayer/server exec vitest run tests/public-beta-projects.test.ts -t 'ordinary public beta creation'` — **2 passed**. Fifth/seventh public projects and persisted grandfathering facts; old-file hydration.
- `pnpm --filter @multiplayer/web exec vitest run tests/project-create-form.test.ts -t 'the beta creator policy preserves free projects and labels future paid publication'` — **1 passed**, 10 unrelated cases skipped.
- `pnpm --filter @multiplayer/web exec vitest run tests/account-navigation.test.ts -t 'sends workspace brand links to the landing while keeping Home at the account hub'` — **1 passed**, 7 unrelated cases skipped.

Not run here: PostgreSQL migration/runtime, browser rendering, build or production. Root is reproducing those. This review does not include GitHub integration edits or the held followed-Home candidate.
