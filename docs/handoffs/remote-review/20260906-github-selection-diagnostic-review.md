# Independent repository-selection diagnostic review

APPROVE the bounded two-file patch /tmp/tanduna-github-selection-diagnostic.patch. No blocking functional finding.

Reviewed in isolated /tmp/tanduna-github-selection-diagnostic-review at b3e2b69 with that exact patch applied; no subject edits, provider calls, production access, broad Auth/security tests or delegation.

The new catch-side diagnostic logs a fixed prefix and object containing only kind (one of four fixed categories), code (uppercase/digit/underscore string limited to48characters, otherwise null), and integerHTTPstatus100–599 or null. It never passes the error object, message, responseBody, request/body/session data or provider operation to console. The message is inspected only for the fixed malformed-response classification. Existing GitHubApiError/GitHubUserApiError status/name fields match these classifiers; provider bodies are not accessed by reporting. DomainError and OriginError are skipped.

Original mutation/save order and response mapping remain unchanged. Failed selection still returns the same502 PROVIDER_ERROR response; no save is reported or invoked after the provider throws. The change helps classify an ordinary failure; it does not diagnose or fix the production502 by itself.

Independent exact command PASS2:
`PATH=/home/codex/tanduna-work/node-v22.23.2-linux-x64/bin:/opt/founderos-tools/bin:$PATH corepack pnpm --filter @multiplayer/web exec vitest run tests/github-selection-diagnostic.test.ts -t 'ordinary repository selection failure reporting'`

Frozen offline install only; git diff --check PASS. No build or browser claim needed for this server-only diagnostic review. Root retains deployment/production diagnosis responsibility.
