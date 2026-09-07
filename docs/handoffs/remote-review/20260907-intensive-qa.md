# Intensive platform QA and correction candidate — September 7, 2026

This packet repairs reproduced navigation, draft recovery, task guidance and legacy execution UI defects. It does not establish full product completion or deployment. The dirty primary checkout and the director's working checkout were not edited.

## Subject and applicability

QA1–QA6 inspected frozen `ee757217b7a066ee6b0e7dbf5b1b1b249c2d12c1`. After Lucas requested the latest workspace, QA7–QA12 all inspected a new frozen copy of the director's clean local source at `cc2456bc2cbff5028f74de00f0441efa7780ebd2`. All corrections were integrated in a separate clone of that newer source. Earlier findings were revalidated there; obsolete internal MCP documentation changes were discarded.

The subsequent fetch of `main` returned `7b8e306ec2f0646ae7411e1dbe9ecfeec5fa2a23` (PR21), whose source tree exactly matches `cc2456bc`. This candidate therefore includes the latest workspace organization. **This work was performed on a local copy. Changes made after that copy may supersede a finding or require reconciliation; compare the PR with current source and target behavior before merging or deploying.**

Twelve bounded discovery/QA assignments ran in batches. The navigation worker handled QA7 and the separate QA11 evidence-page pass after an additional thread creation was temporarily refused. Separate workers implemented the isolated runner correction, reviewed the frozen complete candidate and performed final native-browser verification. Root integrated the proposals and reproduced material tests and runtime behavior.

## Finding disposition

| Findings | Reproduced problem | Correction / disposition |
| --- | --- | --- |
| QA1-F1, QA3-O3, QA4-04 | Signing in from a public project loses its destination. | Explicit project and project/organization creation return allowlist, carried through local and Supabase auth and username onboarding. No implicit join; channel return restrictions remain intact. |
| QA1-F2, QA11-07 | Inline maintainer / run evidence links rely on color. | Persistent underlines through the shared inline-link rule and task notice style. |
| QA1-F3 | Minimum body width overflows at 320px with classic scrollbars. | Remove the global minimum body width; narrow runtime checks include actual 305px layout width. |
| QA2-01 | The helper can echo an immediately pasted password. | Enable raw input and attach listeners before printing the prompt; restore terminal state on submit, cancellation and input end. Real PTY tests cover immediate Unicode input, deletion and cancellation. |
| QA2-02 | MCP documentation omits tools and conversation reads. | Internal inventory was already corrected in the newer snapshot. Public guide now describes reads and current question tools. No obsolete count patch applied. |
| QA3-01, QA4-01, QA9-03 | Lost organization creation response leads to false “Nothing was created.” | Retry can offer the existing organization only after a scoped owner check. Draft remains and persistence errors remain errors. |
| QA4-02, QA9-04 | Checking the proposal list after a connection failure destroys the draft. | Recovery opens the list in a separately labelled tab, keeping the authoring tab intact. |
| QA4-03, QA5-04, QA7-03 | Empty / existing organizations cannot be rediscovered. | Actor-scoped organization summaries on Home, backed by file and PostgreSQL/RLS queries. Other memberships are not enumerated. |
| QA5-02, QA7-01, QA9-05, QA10-F2 | Both mobile menus leave keyboard focus behind an open panel. | Shared dismissal on focus exit, outside pointer, route/link selection and Escape; inline sidebar disclosures retain their behavior. |
| QA5-03, QA7-02 | Own profile/settings have no workspace entry. | Existing signed-in identity links to the user's public profile and its authorized editor. |
| QA5-05, QA7-04 | Observer is told to join again to create a proposal. | Earlier shortcut was already fixed upstream. Direct-route denial now explains role restrictions. |
| QA5-01, QA6-02, QA11-01 | Local Approve changes cached provider state and completes a task without GitHub. | Retire the web review action/form and link to GitHub. Only actual CLOSED/MERGED records appear in that group. Legacy fixture methods are not represented as provider writes; no historic or production records are rewritten. |
| QA5-06, QA6-01, QA11-03/04 | Simulated start does nothing; slot activation silently consumes quota and errors. | Existing execution / capacity surfaces retain their saved state and readable history; obsolete start/activation controls are removed. No new execution protocol. |
| QA5-07, QA11-05 | Ordinary long runner evidence expands mobile document width. | Preserve whitespace and wrap long event text on run and pull pages. |
| QA5-08, QA11-06 | Pull details say to use GitHub without linking to it. | Provider links on detail and files surfaces. |
| QA6-03, QA12-02 | Lost-response Jam retry creates duplicate slugs in the file fixture. | File backend enforces the same slug conflict as PostgreSQL, including simultaneous attempts. Recovery copy no longer denies a committed creation. |
| QA6-04 | CLI pairs the wrong local identity after a gateway reply. | Unsupported gateway enrollment is refused before network access or local state initialization. Simulation requires explicit `--offline`. |
| QA6-05 | Pause / kill has no supported CLI recovery. | Expose existing core resume policy in CLI and desktop command layer. Process-restart tests retain identity and pause until explicit resume. |
| QA6-06 | Runner docs promise missing transport/keychain and give broken commands. | Correct commands, storage and implemented-versus-planned boundaries. |
| QA8-F1/F2 | Opened task omits saved source/manual QA requirements and calls an exemption “missing.” | Reuse the saved planning/observation renderer in public and workspace task views; honor saved command exemptions without claiming completed checks. |
| QA9-01 | Six controlled form families lose text during hydration or the next edit. | Capture the existing server-rendered draft before React touches child inputs; adopt it before paint while keeping authoritative baselines/revisions. Jam authoring uses the same preservation path. |
| QA9-02 | Proposal / organization inputs accept edits during a successful save and then discard them. | Disable authoring controls while pending. Same protection on Jam creation; failure keeps values. |
| QA10-F1 | Profile says Saved after an unsaved edit. | Confirmation is shown only while the draft matches the confirmed baseline. |
| QA11-02 | Cancel leaves stale UI; retry throws CANCELLED→CANCELLED. | Revalidate run views and make authorized cancellation idempotent. PostgreSQL serializes retries; one cancellation event is persisted. |
| QA12-01 | Non-host Jam POST loses the form in a generic 404. | Capability-consistent initial form gate; backend denial remains a recoverable form response if authority changes after opening. Hosts and platform admins remain allowed. |
| QA1/QA7 polish | Guide current section is off-screen; Home brand truncates; readiness text repeats. | Reveal the active horizontal guide item without moving focus, fit the Home brand, remove the redundant readiness sentence, and label the creation destination New project. |

The independent frozen-subject reviewer found one regression in the first Jam gate: platform admins without the host flag were excluded. The gate now admits host **or** platform admin, and a dedicated test covers both plus ordinary denial and authority revocation after the form is opened. No other actionable regression was reported in that review.

## Existing product gaps and explicit exclusions

These observations are accounted for, not represented as repaired or operational:

- QA3-O1: accepting a Builder invitation for an existing Member preserves the current role. Unconditional role replacement would bypass promotion/reauth semantics. Existing authorization tests remain; clarification of that unused web journey belongs to membership administration work.
- QA3-O2: invitations, join links and role administration have backend contracts but no ordinary web editor. This packet does not add a new administration surface.
- QA8-O1: revision-bound task questions and maintainer decisions work through MCP, but have no task-page editor/notification path. The current setup brief explicitly describes that boundary. No automatic execution gate is inferred from WAIT/STOP records.
- QA12: registration works, but Jam submission/scoring has no ordinary web continuation. Full submission and result management remains product work, with authorization and acceptance needed on that surface.
- QA1's optional roadmap jump / larger information-hierarchy redesign is not bundled with these corrections. Existing navigation works; the new workspace's owner-approved hierarchy is preserved.
- Local signup, actual email delivery, hosted Supabase sessions, actual GitHub consent/repository creation, paid provider review, production writes, Tauri GUI, physical devices and Safari/Firefox were not exercised. Seeded local actors and synthetic provider seams do not prove those targets.

The review permission, invitation and paused-runner observations do not authorize reopening hosted execution, changing capacity policy, or silently expanding source-control authority. GitHub remains authoritative. Full v1, user acceptance and release acceptance remain unfinished.

## Evidence and commands

Root integration evidence:

- **AUTOMATED PASS:** web package 881 tests / 96 files; file server 666 tests with 284 PostgreSQL-specific skips; PostgreSQL 928 tests with 22 explicit skips on a newly created task database and full migration chain. The full PG pass preceded the final cancellation change; the complete owning quota/cancellation, organization and Jam files were then rerun: 6 PG and 6 file tests pass, including simultaneous cancel retries, unauthorized replay denial and one event.
- **AUTOMATED PASS:** workspace typecheck, lint and configured formatting; production Next build; Rust formatting, all-target clippy with warnings denied and 45 workspace tests.
- **RUNTIME VERIFIED:** configured Playwright suite 10 tests, including 21 held-JavaScript cases across seven flows and three widths, committed-response-loss organization recovery, owner Home entry, profile confirmation, both menus, public navigation and private/missing errors. Root also replayed the original QA9 21-case matrix before committing its regression harness. No page exceptions in the passing held-JavaScript matrix.
- **AUTOMATED PASS / RUNTIME VERIFIED:** QA8 exercised all 32 advertised MCP tools over 98 recorded RPC requests, with expected negative controls, publication/question/claim workflows, reloads and exact HTTP/MCP brief equality. That frozen baseline's MCP handlers are unchanged by this correction; the helper and public guide changes have focused tests in the 881-web run.
- **Independent native verification:** 51 distinct cases pass with no confirmed product failure or page exception, including 32 legacy route/width checks, immediate cancellation + exact POST replay with one event, 5,877-byte matching briefs, pending input locks, organization/profile navigation and 320px classic-scrollbar rendering. The frozen source and compiled build were run against separate local fixtures; 26 screenshots and the adjudicated driver failures are retained in `/tmp/tanduna-qa-native-verification`.
- **Independent review:** all 60 files in the frozen web/server snapshot plus the six runner correction paths inspected; 49 focused web, 6 file and 7 runner tests independently reproduced. PostgreSQL and hosted browser acceptance were explicitly outside that review.

The 404 smoke assertions retain whole-response equality after replacing only the requester's own slug echo in Next Flight routing. Status and all other bytes still compare, and known private titles must remain absent. Old headline expectations were updated to the already-existing public copy. Tests now reside in the web package so their Playwright dependency resolves; no test was dropped.

Representative reproduction (use only disposable local stores/databases):

```sh
pnpm --filter @multiplayer/web test
pnpm --filter @multiplayer/server test
TEST_PG=1 TEST_PG_URL=postgresql://postgres@127.0.0.1:55543/tanduna_qa_candidate_20260907 pnpm --filter @multiplayer/server exec vitest run --fileParallelism=false
pnpm typecheck
pnpm lint
pnpm format:check
pnpm --filter @multiplayer/web build
pnpm rust:check
PLAYWRIGHT_BASE_URL=http://127.0.0.1:3687 pnpm --filter @multiplayer/web test:e2e --workers=1
```

The database name and port above describe the disposable QA environment, not production configuration. The Playwright target must use its own seeded file store. See `docs/operations/local-development.md` for setup.

Discovery reports and original failures remain in `/tmp/tanduna-qa1-report/report.md` and `/tmp/tanduna-qa2-report/REPORT.md` through `/tmp/tanduna-qa12-report/REPORT.md`. Root logs use `/tmp/tanduna-qa-candidate-*`; browser replays use `/tmp/tanduna-qa-candidate-proof`. These are local replay artifacts, not deployment evidence. Raw browser session exports and fixture stores are intentionally excluded from the PR.

Root's final compiled candidate also reproduced the repaired run/pull/Build Slot layouts at a 305px layout width, verified the persistent computed underline, and replayed cancellation with its complete original request headers: HTTP 200 and one stored event. An initial replay driver omitted browser headers and received the correct sign-in redirect; that failure is retained separately.

[Run evidence at 320px](20260907-intensive-qa/run-logs-final-320.png) · [Pull files at 320px](20260907-intensive-qa/pull-files-final-320.png). These screenshots contain synthetic records.

## Director handoff

Lucas authorized this correction PR and its CI follow-through. Merge and production deployment remain the director's decision. Compare the latest PR head to current main, inspect its fresh CI and remaining target-specific acceptance, then merge/deploy only under that separate authority. There is no database migration in this patch. Reverting the patch restores the previous application/CLI behavior; it does not undo legitimate user-created records or require deleting identities.

The authoring task cannot send to another Codex task through the tools currently exposed. This written handoff is not represented as a delivered task message. The final response must distinguish the PR/CI result from that messaging limitation.


## Director integration and additional review — September 7

The director reviewed immutable PR head f1628bdc277a52e76e8b45435ae81cc287cea651, reproduced 881 web tests, full types/build and six owning file tests, and inspected both completed CI logs: 666 file, 928 PostgreSQL and separate24RLS. All16checks passed. Independent auth/organization/Jam/cancellation/runner boundary review passed55web,6file,6freshPG and7CLI/desktop tests without an actionable finding in that scope.

Further native UI review found two defects. Pending organization/Jam Cancel anchors queued navigation to Home after the committed creation response arrived. They now render as natively disabled buttons while pending and retain the original link while idle. Native pointer/keyboard verification confirms the response lands at the created object's destination exactly once.

Prehydration adoption also treated browser-normalized CRLF biography text as an edit, and the submitted form could rewrite an untouched biography while saving another field. The shared profile helper preserves original bytes when only newline rendering differs. A first correction exposed a separate Reload-retained draft regression; final hidden bio intent follows the existing exact dirty state, preserving an explicit LF retry against a fresh CRLF baseline. Exact authorization, expected values, validation and reload comparison remain unchanged. Native conflict→Reload→Save confirms persisted LF and clears intent only after confirmation. Untouched CRLF causes zero POSTs; early edits to another field preserve it; genuine early biography edits save correctly. Original failures and the first correction's failed retry remain retained.

Actual first-party Claude Fable5.1 Medium authored the narrow frontend follow-ups. Root inspected and integrated them. Two static status hints were removed; new action/group labels are GitHub and Other. Development documentation now accurately distinguishes development eval support from production CSP. The release preparer explicitly accounts for the two moved browser tests, two desktop source paths, Playwright config and runner README as nondeployment inputs;17tests preserve unknown-adjacent rejection and unchanged upload bytes/limits.

Root correction13f80b4 was normally merged with deployed PR23/main0a3003f9, producing4e588190c53c127d014f0c00a92c4808bc9d5fa2. That combined source passes888web, full18-package types/lint, formatting and production build. An initial concurrent typecheck ran while Next replaced generated .next/types and failedTS6053; the completed-build sequential rerun passes without source/test relaxation. The independent maintained10browser tests all pass,0skip/flaky, including21held-JavaScript cases. Three supplemental proposal loads preserve content/one-main/width and have no page/HTTP errors; their strict network assertions retain failures on22 explicitly marked Next prefetch cancellations. No zero-network-failure claim follows.

The exact4e588190 package has466mapped sources,14assets,255transferfiles and3,127,031 files-object bytes. Materialization, frozen offline install and production build pass; root compared every mapped source and every upload file after build. Subsequent final hint/document changes require final-package binding and fresh current-head CI before merge. Deployment is still R35; this QA correction is not yet released.

Director evidence: /home/codex/tanduna-unified-20260906/intensive-qa-1405/. Independent UI records: /tmp/tanduna-pr22-ui-review-1404/{REPORT.md,R2-REPORT.md}; combined runtime: /tmp/tanduna-pr22-combined-browser-1433/REPORT.md; packaging: /tmp/tanduna-pr22-package-review-1423/HANDOFF.md. Fixture stores and session exports stay outside the repository.
