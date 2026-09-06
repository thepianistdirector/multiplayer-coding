# Organization metadata — T068 / T128

T068's backend and T128's owner-only editor are integrated and locally verified after independent review. Production migration and release remain pending at this commit. Current mutable disposition remains in [STATE](../../../.planning/STATE.md).

## Persisted contract

`AppContract.updateOrganizationDetails(actorId, slug, patch, expected?)` edits only `name`, `description` and nullable `websiteUrl`. Only the current ORG_OWNER may write. Existing ordinary organization visibility and non-enumeration remain unchanged; members/admins do not acquire metadata write access. Identity, slug, billing associations, memberships and project associations are preserved.

The shared parser preserves valid authored text, including newlines and surrounding whitespace. New names must be nonblank and at most 100 UTF-16 units; descriptions at most 4000; websites are bounded at 2048 before and after canonicalization, absolute HTTP(S), without embedded credentials or literal controls/spaces. An empty description or null website clears the field. No URL is fetched. Expected values select exactly the dirty patch keys, enabling atomic stale-write rejection without conflicting with independent field changes. Existing empty/overlong legacy names can be repaired without revalidating untouched legacy fields.

The file implementation uses the existing serialized staging/persistence mechanism, rereads after awaited visibility checks, rechecks current ownership/conflicts and commits only after durable persistence. PostgreSQL migration0048 adds description/website columns with legacy defaults and an owner-checked, fixed-field SECURITY DEFINER helper. It locks the organization and owner membership, retains existing ENABLE/FORCE RLS and does not restore broad UPDATE permission. Ordinary read/create helper contracts remain compatible.

## Backend evidence

- Root read the complete 12-path patch and both test files, integrated byte-equal files into a separate main-based clone, and reproduced 9 PostgreSQL tests with 2 file-only skips on fresh `tanduna_t068_root_2005`.
- Independent frozen review: no findings; 12 file probes pass, including ownership changed during awaited lookup, same-field conflict during lookup, legacy repair and owner/no-op non-enumeration.
- Independent complete compatibility matrix: 605 file tests pass / 244 skip; 830 PostgreSQL tests pass / 19 skip. The 24 RLS cases are included in the PG total and separately pass. All stages exit0; original expected backend/runtime skips remain documented.
- Populated upgrades preserve original organization columns, memberships, projects and existing read/create functions. Guarded-write rollback, failed file persistence, ordinary creation interleaving and stale selected-field atomicity pass.
- Actual local database readback confirms 0048's columns/defaults, ENABLE/FORCE RLS, no app_user broad organization UPDATE, app_user guarded execute and denied app_service execute. The full function definition was retained.
- Root workspace typechecks/lint and the repository's configured formatting gate pass. Direct whole-file formatting of seven pre-existing server files still fails identically on the base; those paths were not broadly rewritten. These are different checks, not an unconditional formatting claim.

The production operator contains the byte-exact reviewed 0048 SQL inside BEGIN/COMMIT, transaction-local 5s lock / 30s statement timeouts, predecessor 0047 and duplicate 0048 guards, and same-transaction ledger insertion. Independent operator review has no findings. A fresh local rehearsal proves out-of-order/duplicate refusal, prior-ledger preservation and schema/grants. No production 0048 application has occurred at this checkpoint. Ambiguous commit outcomes require readback before retry; no reset/down-migration is supplied.

## Editor and recovery

The Fable-authored editor adds `/o/[orgSlug]/settings` and a single owner-only Edit link on the overview. The fixed slug is read-only. Name, Description and Website use the existing visual system; only essential one-word status/navigation labels are added. Saved metadata replaces generic overview copy, and absent metadata adds no explanatory paragraphs or role/billing controls.

The seven-path UI uses authenticated server actions and the accepted AppContract. Damaged forms with absent, duplicate or File fields reject before writing. Expired sessions and transport failures retain drafts on the editing page. Dirty fields carry their exact loaded expected values; untouched legacy fields remain valid. Reload retains unsaved fields, refreshes the baseline and permits explicit retry. Save/reload exclude overlapping operations.

Independent R3 review and root actual Next/actions/PostgreSQL probes found stale Saved/Unchanged feedback after new typing, and false Saved confirmation when a requested LF description met a fresh CRLF value. Those failures were returned to the same Fable session. R4 clears outdated confirmation without adding an Unsaved label, distinguishes untouched legacy comparison from exact requested-text confirmation, and carries a strict hidden list of retained editable fields so retry sends LF with fresh CRLF expected values. The marker cannot widen the three-field write scope or bypass owner/validation/CAS checks.

Actual author session: `4e828043-df6d-4884-8a28-3f2766afbb1c`, requested Fable5.1 Medium through the existing included restricted Claude CLI route. The source-only copy exposed no Git, secret files, shell or MCP tools. Existing CLI ancillary model usage is retained in its result and is not a billing attestation. All corrections returned to the same author; root inspected the complete original and correction diffs.

## Integrated verification

- Root full web suite: **650 tests PASS** across77 files; production build, web typecheck/lint and the configured repository formatting gate pass.
- Focused UI:48 organization settings tests,24 existing profile tests and5 organization creation tests pass.
- Root actual Next → server actions → app_user PostgreSQL: **four R3 negative cases become four R4 PASS** with unchanged assertions. The newline case includes a real explicit retry and exact saved LF readback. A separate **39-case general browser run passes**, covering owner/member/admin/anonymous routes, hidden organization non-enumeration, immutable slug, retained invalid/transport/expired-session drafts, conflict/reload, lost successful response, pending exclusion, clearing, keyboard paths, identity/member/project preservation, legacy empty/101-character names and long public metadata at1440/390/320px.
- Author's separate database:39 general browser cases plus5 confirmation/retry cases pass. Root's43 and author's44 cases overlap; they are not unique additive coverage. Expected404 and deliberately aborted requests are retained; neither final general run has page or unexpected console errors.
- Independent R4 closure: nine exact-component browser cases pass, while all nine identical assertions fail on R3. Five actual file AppContract boundary tests pass; three fail on R3 and two controls pass. Coverage includes repeated reload, a competing subsequent write, malformed retained-field markers, exact retry, legacy fields and canonical URLs.
- Root inspected rendered320px settings, legacy-name and public-pressure evidence. The earlier35/36 browser run's overflow, all four root R3 confirmation failures, independent R3 failures and original source snapshots remain preserved.

The integrated runtime and UI remain byte-equal to accepted T068 and frozen T128R4. One PostgreSQL test setup subsequently received a separately reviewed portability correction; no backend implementation or migration changed with either correction. Root's task database is `tanduna_r28_root_browser_2025`; the author's is `tanduna_t128_browser_2010`, both local127.0.0.1:55439. Local browser/server processes are closed after verification. These fixtures use synthetic accounts and native calls; two author-created membership rows are explicit fixture setup because no native organization membership writer exists.

## Release limits

The first GitHub integration run passed605 file tests, then passed829 PostgreSQL tests with19 skips and failed the new populated-organization upgrade fixture before its migration assertions. That fixture incorrectly required this development machine's127.0.0.1:55439 address; the existing CI service useslocalhost:5432. The correction preserves the configured local port, requires a loopback host and PostgreSQL protocol, and retains the fresh generated database, empty-schema guard and every populated-upgrade/preservation/grant assertion. Root reproduces all three focused PostgreSQL cases usinglocalhost; independent guard probes accept the actual CI/local forms and reject representative remote/non-PostgreSQL targets. The original failure log is retained. Full GitHub checks must pass on the corrected commit before merge.

T066/T067 profile records and T068/T128 organization records now reflect bounded evidence in the existing canonical roadmap; all145 task acceptance sets and dependencies remain unchanged. This does not close full v1, user acceptance, organization-scoped project creation or verified member-profile links (T069/T129).

Exact PR/CI/main checks, the reviewed0048 production operator and a matching deployment/readback remain required. Production preflight observed zero organizations/members/associated projects; populated preservation is therefore proved locally, not invented as a hosted populated upgrade. Hosted authenticated organization writes are NOT TESTED. Preserve authored metadata and the existing recovery/session schema during recovery; do not reset or down-migrate production.

Backend evidence is retained in `/home/codex/tanduna-unified-20260906/r28-organization-2015/`; the reviewed operator is `/tmp/tanduna-r28-migration-operator-2015/`. Source is based on reviewed 67bc13f, integrated on main 4da08fd. No source-control, runner, billing or GitHub-organization repository authority is expanded by organization metadata editing.
