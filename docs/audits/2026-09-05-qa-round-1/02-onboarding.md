**Tanduna onboarding QA — 2026-09-05**

Source: `f66612bcb2eec9b868a0d1a4955cbfd0cba6feba` (detached HEAD). No tracked changes before or after review. Candidate source is not proof of deployed behavior.

**Verification**

| Command | Result |
|---|---|
| `pnpm --filter @multiplayer/web exec vitest run tests/account-navigation.test.ts -t 'ordinary account navigation'` | AUTOMATED PASS: 8 |
| `pnpm --filter @multiplayer/web exec vitest run tests/account-response-copy.test.ts -t 'account response product copy'` | AUTOMATED PASS: 1 |
| `pnpm --filter @multiplayer/web exec vitest run tests/account-sign-out.test.ts -t 'ordinary account sign-out'` | AUTOMATED PASS: 3 |

Read-only Chromium checks through `node`, using the existing Playwright installation:

- **RUNTIME VERIFIED:** `/`, `/auth/sign-in`, `/auth/sign-up`, `/auth/recover`, `/auth/onboarding`, `/app`, `/auth/callback` on [production](https://tanduna.com), at 1440, 390 and 320px: all returned HTTP 200, with no document overflow or captured page errors.
- Mobile sign-in remained visible. Keyboard activation reached sign-in and account creation.
- Empty sign-in, sign-up and recovery submissions displayed field errors and focused email. No write requests occurred.
- Anonymous workspace/onboarding entry and empty callback offered usable navigation.

**Findings**

1. **P3 — Sign-out destination omits completion feedback.**  
   **Observed:** [The production destination](https://tanduna.com/auth/sign-in?notice=signed-out) renders the ordinary sign-in form without a signed-out notice.  
   **Source:** `apps/web/components/tanduna/AccountAction.tsx:46` navigates there after confirmed success; `apps/web/app/auth/sign-in/page.tsx:30` does not consume the notice parameter.  
   **Impact:** Users receive no explicit acknowledgment that their requested sign-out finished. Actual production sign-out was not exercised.  
   **Proposed fix:** Display a short completion notice after confirmed sign-out.  
   **Acceptance:** In a disposable account flow, successful sign-out announces completion; failed sign-out retains its retry path.

2. **P3 — Confirmation-email retry guidance points to an ambiguously labelled action.**  
   **Source-observed:** `apps/web/components/tanduna/AuthSignUpForm.tsx:94` tells users to “go back and submit again,” but the available controls are “Use a different email” and “Back to sign in” (`:104–106`). The former actually reopens the form with the existing email retained.  
   **Impact, inferred:** A user waiting for confirmation may think retrying requires another address or navigate to sign-in prematurely. This confirmation state was not production-tested.  
   **Proposed fix:** Clearly label the existing return action for retrying with the same email and explain the next step.  
   **Acceptance:** After a confirmation-required response, a user can identify how to retry the same address without guessing; verify email issuance separately.

**Gaps and limits**

Actual account creation, email delivery/resend, confirmation, GitHub sign-in, username persistence, authenticated workspace rendering and production sign-out are **NOT TESTED**. Server/network failure recovery has focused test evidence, not production browser evidence. No blocking defect was demonstrated in the exercised anonymous flows.

No implementation, deployment, delegation, account changes or production record mutations were performed. The four campaigns and owner were untouched.