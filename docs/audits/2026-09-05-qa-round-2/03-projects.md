**QA audit — one P2 finding**

Source: `369ccca742fd18600904cc8d40ebc78aee34c754`; detached HEAD, clean before and after review. Primary `.planning/STATE.md` at 22:52 UTC identifies this commit as deployed R15; R16 remains unshipped. That deployment identification is recorded status, not independently verified deployment provenance.

**P2 — Repository recovery can silently retain an incorrect connection status**

Observed in Chromium using the actual source component with mocked local endpoints on exclusive port `3433`:

1. Select a repository; let the selection POST succeed.
2. Fail its subsequent saved-connection GET.
3. Restore connectivity and click **Reload choices**.
4. The error disappears, but **“No repository connected”** remains despite the saved connection. Only the candidates endpoint is requested.
5. Supplying a fresh `initialConnection` prop also leaves the stale display unchanged.

The component initializes connection state once at [GitHubRepositoryConnection.tsx:75](/home/codex/tanduna-work/qa/20260905T230309Z-03-projects/apps/web/components/tanduna/GitHubRepositoryConnection.tsx:75). Recovery clears the error and reloads candidates without reading the saved connection at [line 111](/home/codex/tanduna-work/qa/20260905T230309Z-03-projects/apps/web/components/tanduna/GitHubRepositoryConnection.tsx:111).

**Impact:** users can mistake a successful save for an absent connection and repeat selection unnecessarily. This is a reproduced component defect; its occurrence with real GitHub in production remains untested.

**Proposed fix:** provide saved-status recovery through the authoritative project endpoint, reconcile fresh connection props, and retain an explicit unconfirmed state until reconciliation succeeds.

**Acceptance:** reproduce successful POST → failed GET → recovery; display the saved repository without another POST. Also verify a changed server prop updates the displayed connection.

**AUTOMATED PASS — 18 selected tests**

All commands used `pnpm --filter PACKAGE exec vitest run FILE -t PATTERN`.

| Package | File | Pattern | Passed |
|---|---|---|---:|
| `@multiplayer/server` | `tests/public-beta-projects.test.ts` | `ordinary public beta creation` | 2 |
| `@multiplayer/server` | `tests/public-beta-projects.test.ts` | `creates a fifth public project` | 1, PostgreSQL |
| `@multiplayer/server` | `tests/github-connection.test.ts` | `discovers only public repositories personally owned` | 1 |
| `@multiplayer/web` | `tests/project-create-form.test.ts` | `slug\|valid\|creating\|public visibility\|crowdfunding\|beta creator policy` | 8 |
| `@multiplayer/web` | `tests/github-repository-connection.test.ts` | `ordinary GitHub repository picker` | 5 |
| `@multiplayer/web` | `tests/docs-reference.test.ts` | `serves public Markdown` | 1 |

Server file runs used `TEST_PG=0`. PostgreSQL used `TEST_PG=1 TEST_PG_URL=postgresql://postgres@127.0.0.1:55439/tanduna_qa_20260905t230309z_03`. Unselected tests were skipped.

These checks establish fifth-plus-concurrent public creation in both local backends, saved beta-free/owner/license values, legacy file-marker hydration, creation-policy copy, mocked personal-repository filtering, and picker confirmation behavior. No additional concrete defect was established in those checks.

**RUNTIME VERIFIED — bounded production reads**

Fresh anonymous Chromium navigation observed:

- [Landing](https://tanduna.com/): HTTP 200, all four campaign links, no document overflow at 1440/390/320.
- `/app/projects/new`: redirected to sign-in.
- [Commonwild overview](https://tanduna.com/p/commonwild): HTTP 200, owner displayed, “No repository connected.”
- [Documentation](https://tanduna.com/docs): HTTP 200; forever-free public-beta policy and inactive billing stated.

No page errors occurred during those visits. The web-fetch tool failed; Chromium reads succeeded.

**Gaps / limits:** authenticated creation UI, real GitHub consent/installation/selection, picker keyboard/mobile behavior, populated-database migration upgrade, and future post-beta grandfathering enforcement were not verified. Production creation and repository writes were deliberately untouched. No source edits, commits, delegation, provider calls, or production mutations occurred; the local browser harness was stopped.