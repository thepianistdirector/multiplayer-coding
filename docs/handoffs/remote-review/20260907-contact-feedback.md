# Contact and private Feedback intake

The local candidate adds a small Feedback dialog that files reports through the Tanduna GitHub App, plus a signed Resend inbound handler for hello@tanduna.com. Both integrations default to disabled. The existing authentication sender remains unchanged. X contact and Proposals navigation are a separate reviewed candidate.

## Current disposition

IMPLEMENTED and locally tested; live provider activation and destination delivery are NOT TESTED. Do not advertise hello@tanduna.com or enable Feedback merely because the source builds. No real issue, inbound mail, provider permission, spending setting or production deployment was created by these local checks.

The Mac task `01a079b1-aadc-7a53-9047-b9c645e335ea` reported directly to director task `01a07519-9ad7-7343-b729-80e83a894f0f` at September7 02:34UTC. Its provider inspection found:

- The personal GitHub account owning the private repository still had Free Actions allowance2000/2000 and a$0 StopUsage budget. The owner-reported Teams upgrade did not establish a changed allowance for this account. PR17 workflows remained failed on attempt2; no check override or merge occurred.
- Tanduna App4843932, installation159363552, repository1342795799 and bot325425949 were identified. The App lacked Issues write permission; selected-repository access still awaited GitHub's owner sudo step. Codex's connector installation is a different authority.
- Resend domainf392fc3d-6fed-4cfb-8535-7498177487e3 had outgoing sending verified, receiving disabled, no inbound webhook and an unpaid-invoice banner. Root-domain MX had no answer. Existing send.tanduna.com outbound MX and authentication SMTP were preserved.
- The public address hello@tanduna.com is approved; the destination inbox is still unspecified. The public address itself is not a forwarding destination.

## Feedback activation and recovery

Keep FEEDBACK_MODE=disabled until the existing Tanduna App has owner-approved Issues write permission for the intended private repository and its installation selection is confirmed. Use the existing App identity/key through the authorized secret store, never a broad personal or browser token. Set FEEDBACK_GITHUB_INSTALLATION_ID, FEEDBACK_GITHUB_REPOSITORY_ID and FEEDBACK_GITHUB_BOT_USER_ID from verified provider facts. The adapter requests only that repository and Issues write, validates the returned token authority and private repository, and checks exact bot/body identity during reconciliation.

With FEEDBACK_MODE=live, the root layout renders one normal-flow Feedback button; the form chunk is fetched on opening. Build and deploy with the intended flag. Verify one authorized synthetic report through the actual browser, private issue and durable SENT record before claiming live operation. Keep the repository private; visitors need no repository membership. The UI never exposes a private issue link or receipt identifier.

Only the explicitly entered message and optional email become issue content. A UUID identifies the immutable submission; no page URL, profile, session or hidden environment context is attached. Same-origin POST routes accept closed JSON, enforce the actual32KiB stream cap, and return only nonce/status. Durable admission is three reports per trusted address per ten minutes and thirty globally per hour. Proxy trust must match the real hosting boundary.

A native service outbox claim is committed before any provider create. A replay never blindly creates another issue. Known no-write rejection permits an intentional new submission; an uncertain outcome stays Pending. Check performs bounded read-only provider reconciliation with a durable shared limit of six admitted reconciliations per minute and per-receipt cooldown. Each lookup has a bounded request budget; this is not a strict wall-clock HTTP rate claim. There is no automatic polling, retry worker or promised background filing. Closing the dialog preserves its in-memory draft, but reloading the page does not provide durable browser recovery.

The transport bounds fetch and body parsing to twenty seconds. A timeout remains checkable with the original submission. If Check confirms no record, Retry reuses the same immutable submission; an uncertain original may still complete. Do not delete claims or force retries to escape an ambiguous outcome. Generic notification draining excludes site.feedback and site.feedback.control.

## Contact email activation and recovery

Lucas has privately confirmed the destination inbox; use that approved destination for CONTACT_EMAIL_TO, and keep it out of public artifacts. It must be a bare mailbox different from hello@tanduna.com. Resolve any Resend billing decision with Lucas; do not change spending merely to unblock a test. Confirm receiving support, preserve existing DNS/auth mail, and configure the domain's prescribed receiving MX plus a signed email.received webhook at https://tanduna.com/api/v1/contact-email.

Use CONTACT_EMAIL_MODE=resend, CONTACT_EMAIL_TO, RESEND_CONTACT_API_KEY and RESEND_CONTACT_WEBHOOK_SECRET through the authorized secret store. Keep CONTACT_EMAIL_PUBLIC=false during setup. The dedicated API capability must read received mail and send the forwarded message. Do not reuse or expose browser credentials or change the existing Supabase authentication sender.

The handler verifies the raw Svix signature/timestamp before constructing the application service. Only signed received events addressed exactly to hello@tanduna.com are forwarded. It retrieves the received body from the fixed Resend API, retains original subject/text/HTML, validates reply addresses and explicitly reports that attachments were not forwarded. Originals remain available in Resend. It does not fetch raw or attachment URLs or silently truncate content.

The native contact_email outbox record commits the prepared body and sending state before the outbound call. Retries reuse the same message and Resend idempotency key. Processing claims expire after sixty seconds; an ambiguous send older than twenty-three hours is blocked for manual reconciliation before Resend's idempotency retention ends. A provider response lost after sending must not lead to a new untracked send. There is no autonomous recovery scheduler. Generic notification draining excludes contact_email even with explicit custom topics.

A successful webhook acknowledges persisted provider acceptance, not delivery to the destination. Verify both actual incoming mail and the destination inbox, including Reply, before setting CONTACT_EMAIL_PUBLIC=true and rebuilding to publish the one-word Email link. That link uses only mailto:hello@tanduna.com; the destination inbox is never passed to the client. Live receiving, DNS, webhook, actual destination delivery and attachment handling remain provider acceptance gates.

## Local evidence

Root final behavioral UI R5 passed787web tests, eighteen workspace typechecks/lint tasks, formatting and a production build. Final R6 only replaces user-facing “nonce” with “submission”; root inspected the exact one-line difference. Initial R4 type widening and an over-parallelized local build exhausting database connections are preserved; the final build bounds local build workers without changing application source or database limits.

Backend review closes cross-instance reconciliation amplification using durable admission, plus actual native failure/rollback probes. Contact review closes a CI-incompatible hardcoded database test setup while preserving its ten behavioral assertions; the standard existing-database harness and three configuration probes pass. Focused GitHub, file, PostgreSQL and HTTP evidence is retained in the source review directories. The final native PostgreSQL18 matrix passed895 tests with21 skips across100 passing files, using a fresh task-specific database and the standard integration harness. The final R6 standard production build with both integrations disabled passed; its runtime homepage has no Feedback button and no browser errors.

Root browser evidence at /tmp/tanduna-feedback-browser-ui-0316 records seven native UI cases and six lazy-load/keyboard cases at1440/390/320. Separate /tmp/tanduna-feedback-browser-api-0315 records nine API groups and actual native claims/confirmations, including replay, conflicting bodies, stream limits and three-versus-four quota. These use a synthetic provider with real local PgApp/roles/outbox. Original driver failures, canceled prefetches and injected lost responses are retained. Actual GitHub issues and destination mail are not inferred from fixtures.

Independent reviews: /tmp/tanduna-feedback-backend-review-0234/REPORT.md, /tmp/tanduna-feedback-http-review-0226/REPORT.md, /tmp/tanduna-feedback-ui-review-0256/REPORT.md and /tmp/tanduna-contact-review-0300/REPORT.md. Private synthetic receipt artifacts, author environment and provider secrets do not belong in the public evidence package.
