**Onboarding QA audit — 2026-09-05**

**Source:** `369ccca742fd18600904cc8d40ebc78aee34c754`, detached snapshot; Git status clean before and after review. Current primary `.planning/STATE.md` at 22:52 UTC identifies this source as deployed R15 and R16 as unshipped. That is release-status evidence, not independent deployment verification.

**Finding — P3: First steps contradicts its linked setup guide**

- **Observed in source:** `apps/web/components/tanduna/AuthOnboarding.tsx:114–116` describes MCP for Codex with email/password accounts and tells GitHub-only users to use the workspace.
- **Observed on production:** [The linked setup guide](https://tanduna.com/guide/connect-through-mcp) describes Codex **and Claude Code**, including optional GitHub browser sign-in. Matching source: `apps/web/components/tanduna/GuideContent.tsx:381`.
- **Reproduction:** A user who finishes username setup receives the First steps component; compare its “Beta and upcoming” paragraph with “Setup and scope.” The signed-in rendering was not exercised here.
- **Impact, inferred:** GitHub-only newcomers may abandon setup, and Claude Code users may miss the documented entry point.
- **Proposed fix:** Align First steps with the guide’s qualified beta wording, ideally sharing the summary. Preserve the distinction between a documented helper path and verified production login.
- **Acceptance:** Render First steps for a newly onboarded fixture account at desktop/mobile widths; confirm client names, account options and limitations agree with the linked guide.

No P1/P2 finding established within the exercised scope.

**AUTOMATED PASS — 16 focused tests**

Each command used `pnpm --filter @multiplayer/web exec vitest run` followed by:

| File and exact selection | Result |
|---|---:|
| `tests/account-navigation.test.ts -t 'ordinary account navigation'` | 8 passed |
| `tests/account-sign-out.test.ts -t 'ordinary account sign-out'` | 3 passed |
| `tests/account-response-copy.test.ts -t 'account response product copy'` | 1 passed |
| `tests/home-history-recovery.test.ts -t 'ordinary Home history recovery'` | 3 passed |
| `tests/qa-ordinary-polish.test.ts -t 'announces confirmed sign-out only on the signed-out destination'` | 1 passed; 7 skipped |

**RUNTIME VERIFIED — bounded, anonymous production**

Read-only Chromium checks via `node` and existing `@playwright/test`:

- `/`, `/auth/sign-in`, `/auth/sign-up`, `/auth/recover`, `/auth/onboarding`, `/auth/callback`, `/app` at **1440/390/320**: all 21 document responses HTTP 200; no captured page errors or document horizontal overflow.
- Empty and malformed email validation focused the email field on all three account forms.
- At 320px, keyboard activation exposed the mobile Create account link.
- A synthetic expired-link error fragment displayed recovery choices and focused the explanation. This did not exercise a real email link.
- Non-GET/HEAD requests were blocked by browser routing; validation generated none.

**NOT TESTED / limits**

Actual registration, confirmation delivery/resend, provider consent, username persistence, signed-in production workspace, and production sign-out were not exercised. Confirmation-panel copy was source-reviewed only; automated sign-out evidence uses local fixtures. No database, provider, billing or production records were changed. No implementation, Git writes, delegation, or security suites were performed.