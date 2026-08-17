# Auditor 15 — Notifications / reputation / moderation

**Area:** Notifications / reputation / moderation  
**Overall:** Nothing in this area is VERIFIED_DONE. Phase 10 plan `10-01` is unchecked. PROF-04, NOTF-01..03, REPU-01, MODR-01..03 are Pending. `docs/implementation-status.md` marks “Inbox” done; that is an overclaim.

## Inbox / NOTF-01 — PARTIAL

In-app list exists. Filters, categories, and most event types do not.

| Required filter | Status |
| --- | --- |
| Mentions | MISSING — no `@` parse |
| Replies | MISSING — thread route is a heading stub |
| Invitations | PARTIAL — in-app if invitee already exists |
| Roles | PARTIAL — `grantBuilder` only |
| Proposals | MISSING |
| Pledges | PARTIAL — offer notifies maintainers; accept does not notify contributor |
| Runner / run | PARTIAL — draft PR notify only |
| PR review | MISSING |
| Jam deadlines | MISSING |
| Billing | MISSING |
| Moderation | MISSING |

Model has no `category`. `inbox()` is an unfiltered sort. `notifyMaintainers` always titles “Project update”. Shell has no Inbox link. No `notifications` SQL table. Test only asserts `inbox('usr_alice').length > 0`. `@multiplayer/notifications` is unused (`echo ok` tests).

## NOTF-02 — STUB

`/app/settings/notifications` is a heading plus a false persist claim. Missing: per-category prefs, project mute, digest, mark read, archive. `Notification.read` is always `false` on insert and never flipped.

## Email / NOTF-03 — MISSING

Zero email template files. Resend not wired. `.env.example` has `RESEND_API_KEY` / `EMAIL_FROM`. Config does not load them. Docs say Resend is “implemented”; it is not.

All §37 templates missing: magic link, invitations, builder request, pledge accepted/invalidated, runner blocked, run completed/failed, review requested, jam deadline, subscription/payment, capacity threshold.

Privacy rule (never include private task/message content unless opted in) is unenforceable — there is no mailer. `outbox` exists and is never written.

## Reputation / REPU-01 — STUB

`computeReputation` is an unused weighted sum. No callers, no tests. This is the simplistic global score §24 forbids. Missing: event projections, evidence links, badges, reliability sample-size gate, private-project consent badges, anti-gaming (self-accept reject, micro-caps, revert-on-abuse, collusion flag).

No hidden fraud score is exposed — vacuously, because there is no fraud subsystem. Profile is name + public projects.

## PROF-04 + MODR-01 — MISSING

No `user_blocks`, `user_mutes`, `moderation_reports`, `project_bans`, slow-mode, invite-restriction. No APIs. Settings access/contributions/security are heading stubs. Contribution-mode enum exists only in docs.

## MODR-02 — PARTIAL

`createProject` does not set a contribution mode. Implicit gate: `MEMBER` has no `run.start`. Not a real default: mode is not stored, shown, or switchable. Other modes unimplemented.

## MODR-03 — PARTIAL (audit only)

| Piece | Status |
| --- | --- |
| Moderator queue | STUB — `/admin/moderation` heading |
| Emergency freeze | MISSING — docs only |
| Content tombstones | MISSING — `deletedAt` always null |
| Audit trail | PARTIAL — 5 writes: org.create, project.create, capacity_pass.apply, pledge.accept, pr review. Missing most §22.6 events. No hash chain despite `AUDIT_HASH_KEY`. SQL `audit` schema empty |

## Email summary

| Question | Answer |
| --- | --- |
| Templates present? | No |
| Resend wired? | No |

## Gaps for plan (10-01)

1. Schema: notifications (category, project_id, read_at, archived_at), prefs, blocks, mutes, reports, actions, flags, bans, hash-chained audit, outbox; contribution_mode + frozen_at on projects.
2. Domain: CONTRIBUTION_MODES; default public create → REQUEST_TO_BUILD; anti-gaming reputation projector; badges; no single public score.
3. Notify emitters + categories. Stop generic “Project update”.
4. Inbox UX: filters, unread, mark read, archive, keyboard, Shell + mobile Inbox. Wire `@multiplayer/notifications`.
5. Prefs: per-category in-app/email, project mute, digest, private-content opt-in.
6. Email: §37 templates; Resend + `EMAIL_MODE=mock`; outbox + digest; never put private bodies in mail unless opted in.
7. Trust: report, block, mute, ban, slow mode, invite restrictions, creation throttles.
8. Moderation ops: queue, reasons, appeals, freeze, tombstones, full §22.6 audit.
9. Admin pages beyond permission-gated headings.
10. Tests: category matrix, prefs/mute/digest, email redaction, reputation anti-gaming, default mode, freeze, tombstone, audit completeness.
11. Docs honesty: uncheck Phase 2 Inbox; do not claim Resend until a client exists.
