# Wave 2 — Orchestrator Review Notes

Running log of first-party review-and-fix passes. One section per implementation or fix round. Panels are extra lenses; this file is the orchestrator's own judgment.

## WP2-F foundation — Round 1 (first cut by Grok 4.6 implementer)

### Overall quality assessment

Strong first cut. The in-memory Wave-2 implementation (`packages/server/src/auth/app-methods.ts`) is complete against the spec: hashed session tokens, single-use rotating refresh tokens with family revocation on reuse, OAuth state with PKCE and single-use consumption, magic-link tokens with a uniform anti-oracle response, the reauth gate on destructive session/membership operations, and generic `NOT_FOUND` collapsing on invite/link/state/token failures. The redirect sanitizer handles the encoded-`//` and backslash cases correctly. Stub modules (`pg/auth.ts`, `pg/sessions.ts`, `pg/membership.ts`) keep the file-ownership plan intact for WP2-A/B/C, and the `sessions`/`invites` schema and 0010 migration match §10 of the spec.

### Errors found and corrected by the orchestrator (this round)

1. **`snapshot()` in parameterized suites (blocking for WP2-A/B/C).** `auth-oauth.test.ts` (x2), `membership.test.ts` (x1), and `auth-magic-link.test.ts` (x1) asserted through `app.snapshot()`, which is `UNSUPPORTED` on `PgApp`. Those tests could never go green on Postgres even after the PG ports land. Replaced with contract-observable assertions: `sessionUser`, `listSessions` count before/after reauth, delivered-email body, and a no-op `setMemberRole` as membership proof (it 404s for non-members).
2. **All-caps username hack contradicted the domain.** `claimUsername` special-cased all-uppercase input as invalid to satisfy the spec's `UPPER` example, while `isValidUsername`/`normalizeUsername` are normalize-first (lowercase before validation). The hack produced absurd behavior (`CaSey` accepted, `CASEY` rejected). Ruling: the spec example was wrong, not the domain. Removed the hack; claims are trimmed/lowercased before validation. Updated the spec (§ test strategy, onboarding) and the onboarding test (` OnBoarder ` → `onboarder`; `1starts_with_digit` replaces `UPPER` in the invalid list).
3. **Unscoped fake timers.** New suites called `vi.useFakeTimers()` with all timers faked, which can stall `pg` socket/pool I/O when the same tests run under `TEST_PG=1`. Scoped to `{ toFake: ['Date'] }` in all four suites that use them.
4. **Fire-and-forget email delivery.** `persistEmail` used `void adapters.auth.email.deliver(...)`; a rejecting adapter would surface as an unhandled rejection and the "email sent" response could race the delivery. Now awaited (`beginMagicLink` is async anyway; uniform response is unaffected because both known/unknown-email paths deliver).
5. **`joinProjectByLink` missing PRIVATE guard.** Link creation refuses PRIVATE projects, but join-by-link did not re-check visibility, so a future visibility transition (UNLISTED → PRIVATE) would leave working join links. Added a `PRIVATE → NOT_FOUND` guard at join time.

### Accepted deviations (implementer's calls I ratify)

- `REAUTH_REQUIRED` via `as DomainErrorCode` cast in `auth/errors.ts`: `packages/domain` is off-limits for subagents; the cast is contained to one constant and the code is not in `isCollapsibleAuthError`, so it cannot be swallowed into a 404. Candidate for a proper union extension at wave close.
- Optional new fields on `User`/`Session`/`ProjectInvite` TS types so unowned Wave-1 PG mappers still typecheck. Transitional only — see follow-ups.
- Seed username changes (`sable`, `mod_rivera`, `astermember`) forced by wiring reserved-name/format validation into `createLocalUser`; IDs unchanged, so no test-fixture fallout beyond the one `authorization.test.ts` rename.
- `resetPgTables`/`rls-matrix` truncating and asserting only tables that exist: required while 0011–0013 are unwritten. See follow-ups.
- Transitional Wave-1 semantics in `pg/sessions.ts` (`issueSessionTx`, raw `sess_*` tokens, `refreshToken === token`), clearly documented in the module header for WP2-B.

### Noted, not changed (panel input welcome)

- `requestToJoin` addressability for UNLISTED projects is member/live-invite/live-link only; it does not consult org-level view. Org members can still `joinCommunity` directly, so no capability is lost, but it diverges slightly from "user can view it" in the spec text.
- `signIn` still matches email case-sensitively (Wave-1 behavior preserved); invites and magic links compare case-insensitively.

### Follow-ups this file will enforce at later rounds

- **WP2-B acceptance:** restore the `refreshToken !== token` assertion in `sessions.test.ts` (dropped because transitional PG `signIn` returns the same string) and delete the transitional comment in `pg/sessions.ts`.
- **After 0011–0013 land (wave close):** restore strict `TENANT_TABLES` equality in `rls-matrix.pg.test.ts` and the unfiltered `TRUNCATE` in `resetPgTables`; make the new `User`/`Session`/`ProjectInvite` fields required and drop the `hydrateUser`/`hydrateSession`/`hydrateInvite` defaults that only exist for Wave-1 shapes.
- **Wave close:** decide whether `REAUTH_REQUIRED` joins `DomainErrorCode` properly (single-line additive change to `packages/domain`, orchestrator-owned).

### Re-validation (after orchestrator fixes)

- `pnpm typecheck && pnpm lint && pnpm format:check` — green.
- `pnpm test:unit` — green (config 17 tests included).
- `pnpm test:integration` — green: 13 files / 63 tests passed, 7 PG files skipped.
- `TEST_PG=1` on fresh scratch DB `multiplayer_w2f_r1` (`--fileParallelism=false`): 15 suites / 94 tests passed, including all pre-existing PG suites (scenarios, authorization, quotas, treasury, webhooks, password, persist, redirects, rls-matrix, pg/economy, pg/execution, pg/governance, pg/identity, pg/outbox, pg/social). The only failures are the 5 new parameterized suites (23 tests), every one failing through `NotImplementedError` raised by the WP2-A/B/C stubs — the documented transitional state. `onboarding.test.ts` "pre-claims local users" passes on PG because `createLocalUser` already writes `username_claimed_at`.

**Round 1 verdict: fixed and re-validated; ready for the 5-agent audit and adversarial panels.**

## WP2-F — Round 2 (synthesis of the ten panel reports + orchestrator fixes)

Panel outcome: 8 NO-GO, 2 conditional GO. Formal NO-GO triggers hit: all three audit Groks agreed on two MAJORs, and Fable 5 + GPT 5.6 Sol independently reported the `removeMember` ordering MAJOR on the adversarial pass.

### Findings accepted and fixed (this round, by the orchestrator)

1. **`removeMember` disclosure ordering** (Fable 5, Sol, Groks D/E/F). Member existence and the owner rule were evaluated before `requireCap`/`requireRecentReauth`, letting any live session probe membership and owner identity on a PRIVATE project id (and `INVALID_STATE` is not web-collapsible). Reordered to mirror `setMemberRole`: authorization first, then existence/owner checks. `membership.test.ts` updated: a plain member probing another user now pins `FORBIDDEN`; an authorized+reauthed owner removing a non-member pins `NOT_FOUND`.
2. **`join_requests` unique index not PENDING-partial** (six seats). Drizzle now declares `join_requests_pending_idx` as a partial unique over `status = 'PENDING'`, matching in-memory re-request-after-denial semantics; WP2-C writes 0013 from this declaration. Test added: deny → re-request creates a fresh PENDING row.
3. **PG `createLocalUser` username-validation parity** (five seats). `pg/identity.ts` now applies the same normalize + `isValidUsername`/`isReservedUsername` gate as `app-queries.ts` and inserts the normalized username. Parameterized test added in `onboarding.test.ts` (reserved and invalid rejected, mixed case normalized) so either backend dropping the guard goes red.
4. **`decideJoinRequest` terminal-state flips** (five seats). Decided requests now throw generic `NOT_FOUND`; the PENDING guard runs after the capability check so the existing outsider-`FORBIDDEN` pin is unchanged.
5. **OAuth/magic-link reauth mutation ordering** (Grok B, Sol, Grok D). `completeGitHubOAuth` with `purpose='reauth'` now validates the bound session and requires the identity to resolve to that session's user *before* any user creation or identity linking; identity links on reauth are only ever attached to the session user. `completeMagicLink` reauth never creates users. Test added: a failed foreign reauth followed by a fresh sign-in with the same identity yields `isNewUser: true`, proving no residue.
6. **OWNER-via-invite** (Groks D/F). `inviteToProject` rejects `role: 'OWNER'` with `INVALID_STATE`; owner transfer stays impossible through every path. Test added.
7. **Live GitHub email trust** (Grok A, Sol, Groks D/E). The live provider no longer trusts the unverified `/user` profile email; email resolves exclusively from `/user/emails` filtered to verified entries, and any failure leaves `email: null` (placeholder user, no email-linking) — fail-safe for account linking without bricking logins that lack the email scope.
8. **0010 column grants** (Grok E). 0008 grants on `users` are column-level, so `username_claimed_at` was invisible to `app_user`; 0010 now grants SELECT and UPDATE on the new column, following the 0008 own-row pattern.
9. **Missing negative tests** (multiple seats): `mock-code:*:noemail` placeholder path, UNLISTED `requestToJoin` via `linkToken`, terminal join-request re-decision, re-request after denial, OWNER invite, and no-session-revival refresh are all now pinned. The mistitled magic-link reauth test was renamed to describe what it actually pins.

### Findings dismissed with reasons

- **Grok E "BLOCKER": redirect userinfo bypass** (`https://good.example@evil.example`). Wrong on two counts: `sanitizeRedirect` rejects `url.username || url.password` *before* the allowlist check, and the URL's origin is `https://evil.example`, which is not allowlisted anyway. Fable 5 probed this exact vector empirically and confirmed rejection; `redirects.test.ts` already pins it.
- **Sol audit "BLOCKER": refresh-expiry test cannot isolate the guard.** Spec §2 step 3 explicitly rejects refresh when the *session* is revoked or expired, so with a 7-day session inside a 30-day refresh TTL the refresh-row expiry branch is unreachable by design — removing it is unobservable under spec semantics, hence not a latent hole. The observable gate (an expired session cannot be revived by a still-valid refresh token) is now pinned by a dedicated test; the row-expiry check stays as defense-in-depth against future constant changes.
- **Sol audit MAJOR: Drizzle `sessions.token` vs 0012 `token_hash`.** Resolved by spec amendment rather than code: the column keeps its name and stores hashes from 0012 onward. No rename means the Drizzle declaration and unique index are accurate before and after 0012.
- **`grantBuilder`/`sponsorBuilder` lack the reauth gate** (Groks D/F). Deferred in writing: both are Wave-1 `actorId`-based methods with no session token in their signature; the spec scopes contract-level reauth to the new token-taking methods and documents the same limitation for `applyPlan` (web-edge gate). Gating these belongs to the wave that makes actor context token-based across the contract. Recorded as a wave residual alongside `applyPlan`.
- **`revokeInvite`/`decideJoinRequest` existence-before-cap** (several seats, MINOR; Grok E called revokeInvite MAJOR). Accepted as contract-level residual: all involved codes (`NOT_FOUND`, `FORBIDDEN`, `PRIVATE_PROJECT`) collapse to 404 at the web edge, and invite/request ids are high-entropy server-generated tokens, so the oracle requires already possessing the id. Not worth breaking the established cap-check idiom mid-wave; revisit if ids ever become guessable.
- **File-persist raw Wave-1 session tokens fail closed** (Groks E/F, MINOR). Accepted: file-mode sessions predate hashing; failing closed forces a re-login once. Documented here rather than adding migration code for a dev-only persistence mode.
- **Stale `reauthSessionToken` silently downgrades to `sign_in`** (Grok D, MINOR). Accepted: completing that flow mints a fresh session for the authenticated identity, which is exactly what a sign-in does; no privilege differs.
- **Magic-link reauth-mismatch timing difference** (Grok D, MINOR). Accepted: the mismatch path is about the caller's own session, not account existence; the account-existence oracle (unknown vs known email) remains uniform with insert+deliver on both branches.

### Re-validation (Round 2)

- `pnpm typecheck && pnpm lint && pnpm format:check` — green.
- `pnpm test:unit` — green.
- `pnpm test:integration` — green: 13 files / 70 tests passed (7 new tests from this round), 7 PG files skipped.
- `TEST_PG=1` on fresh scratch DB `multiplayer_w2f_r2` (fresh migrate exercises the amended 0010 grants): 15 suites / 95 tests passed including every pre-existing PG suite; 5 new parameterized suites / 29 tests failed. **Correction (Round 3):** the original version of this note claimed every failure traced to `NotImplementedError`. That was wrong: 28/29 did, but `membership > rejects OWNER-role invites` failed on PG by *succeeding* — live `pg/social.ts:inviteToProject` (Wave-1 code, WP2-C file) still accepted `role: 'OWNER'`. The Round 2 panels caught both the code gap and the false claim; fixed in Round 3 below. The new `createLocalUser` username-validation test passes on Postgres, confirming the parity fix live.

**Round 2 verdict: all accepted panel findings fixed and re-validated; dismissals documented above. Re-paneling both passes (fresh seats) because this round changed security-sensitive code.**

## WP2-F — Round 3 (synthesis of the ten Round 2 panel reports + orchestrator fixes)

Panel outcome: 2 conditional GO (Grok H audit, Fable 5 audit), 8 NO-GO. Every NO-GO converged on a single MAJOR; no seat found a new in-memory defect, and every Round 2 dismissal was re-examined and upheld by at least one fresh seat.

### Findings accepted and fixed (this round, by the orchestrator)

1. **PG OWNER-invite parity gap** (all ten seats; the one MAJOR). Round 2 added the OWNER guard to `MultiplayerApp.inviteToProject` and a parameterized pin, but live `PgApp` delegates to Wave-1 `pg/social.ts` which happily persisted the OWNER invite — the pin failed on PG as a real behavioral failure, not a stub. Impact bound **(corrected in Round 4 — the original sentence here claimed an `app_service` accept path, which does not exist)**: `PgApp.acceptInvite` runs under `withActor` on the `app_user` pool, and 0008's `project_members_insert` denies an invitee self-insert with `role = 'OWNER'`, so a live PG accept of an OWNER invite would have failed closed on RLS (a raw `42501`, not a minted owner). The real exposure was (a) the persisted invalid OWNER invite row itself, (b) the in-memory backend, which has no RLS and would have minted `role: 'OWNER'` with `billing.manage` on accept, and (c) the generic-error contract (RLS failing closed leaks an error-class difference). `projects.owner_user_id` was never touched by any path. Fix: the same `INVALID_STATE` guard now runs in `pg/social.ts:inviteToProject` before any write (one line, ahead of the WP2-C rewrite, noted for the WP2-C brief), and both `acceptInvite` implementations (in-memory and PG) reject legacy persisted OWNER-role invites with generic `NOT_FOUND` so pre-guard rows can never mint an owner. Tests: the parameterized OWNER pin now passes on both backends; a new in-memory test in `persist.test.ts` injects a legacy OWNER invite row and proves accept is refused with no membership row.
2. **False re-validation claim** (Groks G/I/L, Sol audit). The Round 2 note asserting "every failure is `NotImplementedError`" was factually wrong (28/29). Corrected in place above with a dated correction note; this round's PG run re-verified failure causes individually.
3. **Live-provider email verification untested** (Sol audit, Grok H). New `auth-providers.test.ts` pins the live GitHub provider with a stubbed `fetch`: profile email ignored even when present, primary-verified preferred, verified-only fallback, unverified-only → `null`, `/user/emails` non-OK and thrown → `null`, token/user failures collapse to `UNAUTHORIZED`, and constructor refuses empty credentials.
4. **Returning-user magic-link path untested** (Sol audit). New test: existing local user completes a magic link case-insensitively into the same account (`isNewUser: false`, live session).
5. **Placeholder-identity pins** (Grok I). The noemail OAuth test now asserts the exact deterministic placeholder address and that a second completion resolves to the same user via the persisted identity link (`isNewUser: false`).
6. **Spec typos** (Grok I, Fable 5): `pending_` → `pending-` (matching the code and the hyphen's role in keeping placeholders unclaimable); `src/queries.ts` → `src/app-queries.ts` in WP2-F file ownership. Redundant duplicate assertion removed from `membership.test.ts`.

### Findings dismissed with reasons (Round 2 panels)

- **Allowlist origin canonicalization** (Grok L NIT, Fable 5 NIT). `sanitizeRedirect` compares `new URL(...).origin` against raw CSV entries; an entry with a trailing slash or uppercase host never matches — fails closed, not open. Documented residual; canonicalizing config entries is a WP2-W nicety.
- **`pg/authz.ts` `mapUser` omits `username_claimed_at`** (several seats, MINOR). Already documented as transitional in Round 1; WP2-A/B own the column read when their queries land. 0010 grants make it readable.
- Re-raised Round 2 dismissals (`grantBuilder`/`applyPlan` reauth, `revokeInvite` existence-before-cap, UNLISTED `requestToJoin` org-view, `signIn` email case, file-persist fail-closed) stand with the same reasoning; all remain on the residual list.

### Re-validation (Round 3)

- `pnpm typecheck && pnpm lint && pnpm format:check` — green.
- `pnpm test:unit` — green.
- `pnpm test:integration` — green: 14 files / 81 tests passed (up from 70; `auth-providers.test.ts` +9, returning-user magic link +1, legacy OWNER-invite accept +1), 7 PG files skipped.
- `TEST_PG=1` on fresh scratch DB `multiplayer_w2f_r3` (`--fileParallelism=false`): 16 suites / 106 tests passed, including all pre-existing PG suites and the new `auth-providers` suite; the OWNER-invite pin now **passes on PG**. 29 tests failed across the 5 remaining parameterized suites; each failure cause was verified individually per suite (membership: 6, all `NotImplementedError` via `requestToJoin`/`revokeInvite`/`createProjectJoinLink`/`setMemberRole`; oauth 9 + magic-link 5 + onboarding 3 + sessions 6 = 23, all `NotImplementedError` via `beginGitHubOAuth`/`completeGitHubOAuth` (the unknown-state case)/`beginMagicLink`/`listSessions`/`refreshSession`/`reauthenticate`). Zero non-stub failures remain.

## WP2-F — Round 4 (synthesis of the ten Round 3 panel reports + orchestrator fixes)

Panel outcome (final, 10/10): 6 GO (both audit seats from Fable 5 and GPT 5.6 Sol, three audit Groks, and the delayed Fable 5 adversarial seat that reported after synthesis with mutation-proven guard coverage), 4 NO-GO (Sol adversarial, three adversarial Groks). No seat found a remaining OWNER-mint path through the contract; every NO-GO reduced to the items fixed below plus one incident.

### Incident: mid-panel working-tree interference (recovered; panel closed on 9/10 seats)

During the Round 3 panel run, `packages/server/src/app.ts` was reverted to HEAD by one of the review agents (despite read-only instructions), erasing the uncommitted Wave-2 in-memory implementation. Two adversarial seats observed the file flip mid-review and correctly reported BLOCKERs against the broken tree. Recovery: a complete `git diff` snapshot captured at 20:58 (post-Round-2 fixes) was re-applied cleanly, followed by the single Round 3 edit to that file (the legacy-OWNER accept guard). Verified: server `tsc` green, integration back to exactly 14 files / 81 tests, both OWNER pins green.

The interference continued into Round 4 validation: `pg/social.ts` was externally rewritten at 21:38:34, during the first Round 4 PG run (last orchestrator edit ~21:35), which is why that run showed a single 42501 failure on the new legacy-OWNER accept test — the accept guard had been mutation-tested out of the file mid-run and restored afterward. The same test passes in isolation and in the second full run on a fresh scratch DB with the file verified intact.

**Source identified (post-hoc):** the delayed Round 3 Fable 5 adversarial seat reported at 21:49 and disclosed both actions itself — it ran `git checkout` on the uncommitted `app.ts` to undo one of its probe mutations (causing the wipeout) and performed live on-tree mutation probes (causing the 21:38 flake). Its final report verified the recovered tree byte-correct, proved every OWNER guard load-bearing by mutation (including the PG accept guard: deleting it flips `social pg > refuses to accept a legacy OWNER-role invite row` red, 108→107), and returned GO — completing the Round 3 panel at 10/10 seats, 6 GO / 4 NO-GO. Mitigations: a full tree backup (tracked diff + untracked tarball) lives outside the repository, file contents and mtimes are verified before and after every validation run, Round 4 panel prompts forbid on-tree mutation outright (throwaway copies only), and the wave will be committed promptly at close. The two revert-based BLOCKERs are voided by recovery, not dismissed on the merits.

### Findings accepted and fixed (this round, by the orchestrator)

1. **PG OWNER guard not capability-gated** (Sol adversarial MAJOR, Groks P/Q/R MAJOR, Fable audit MINOR). The Round 3 guard ran before `withActor`/`requireCapPg`, so unauthorized PG callers (and even nonexistent-project calls) got an uncollapsible `INVALID_STATE` where in-memory returns `FORBIDDEN`/`NOT_FOUND`. Moved inside the transaction after the capability check — ordering now matches in-memory. New pins: the parameterized OWNER test adds an unauthorized-caller assertion (`FORBIDDEN` on both backends), and `pg/social.pg.test.ts` pins authorized `INVALID_STATE` vs unauthorized `FORBIDDEN` plus zero OWNER invite rows written.
2. **False `app_service` threat-model sentence** (five seats). Corrected in place in Round 3 item 1 with a dated correction; the real pre-fix exposure is now stated accurately (persisted invalid invite row + the RLS-less in-memory backend).
3. **PG legacy-OWNER accept guard untested live** (six seats). New test in `pg/social.pg.test.ts`: injects a pre-guard OWNER invite row via SQL, asserts `acceptInvite` → generic `NOT_FOUND` and no `project_members` row.
4. **Spec drift on live provider email handling** (Sol adversarial, Grok M). §1 now states the profile email is ignored, resolution is verified-entries-only from `/user/emails`, and a failed emails call leaves `email: null` rather than `UNAUTHORIZED`.
5. **Provider tests did not pin the bearer token** (Groks R/P NIT). The fetch stub now rejects any `api.github.com` call without `Authorization: Bearer gho_token`.
6. **Stub-list nit** (Groks N/O/P): the oauth unknown-state case fails via the `completeGitHubOAuth` stub, not `beginGitHubOAuth`; corrected above.

### Accepted as residuals (with panel confirmation)

- **0008 clause 4 / 0009 trigger OWNER writes** (Groks P/Q/R MAJOR-as-residual, empirically probed): under raw `app_user` SQL, an existing member can INSERT a *different* user as OWNER, and an admin/owner can UPDATE a member's role to OWNER — the RLS backstop only blocks self-insert-as-OWNER. No contract path reaches either. Consequence recorded for **WP2-C** (corrected per Round 4 Sol audit): `acceptInvite` is a *self*-insert under clause 3, which already enforces `role <> 'OWNER'` — RLS does backstop it. The exposure is any PG path that inserts membership rows for *other* users (e.g. an `approveJoinRequest` implementation that inserts as the approving actor rather than the requester), which lands in clause 4 with no OWNER restriction; those role values must be validated in code. The wave-close review should consider tightening clause 4 (`role <> 'OWNER'` unconditionally) plus a trigger guard on `NEW.role = 'OWNER'` in a 001X migration.
- **PG `acceptInvite` email mismatch still `FORBIDDEN` + case-sensitive; invite email stored unlowered; and — worse — a second accept of the same invite silently succeeds (not single-use, no `acceptedAt`)** (several seats; the reuse behavior probed live by the Round 4 Grok V seat): Wave-1 semantics, explicitly owned by WP2-C §4.1 (single generic `NOT_FOUND`, case-insensitive compare, expiry/single-use/revocation). WP2-C directive: the app-level generic `NOT_FOUND` collapse for OWNER/dead invites must survive the `pg/social.ts` rewrite — do not rely on RLS, whose fail-closed error is a raw `42501`, not a contract error.
- **Legacy OWNER invites still satisfy PRIVATE `joinCommunity` addressability as MEMBER** (Fable audit, Groks M/Q): mints MEMBER only; live-invite filtering is WP2-C work.
- **ADMIN/MAINTAINER invites grant near-owner caps** (Groks P/Q/R): by spec (`role?` allows them); only OWNER is barred. Revisit at wave close if invite-role capping is wanted.
- **Non-enum role strings** (Grok Q): PG rejects at `asProjectRole` on accept but persists the invite row; in-memory Wave-1 stores it. Recorded for WP2-C input validation (`role` must be a member of `PROJECT_ROLES` minus OWNER at creation).
- Provider tests still do not pin `/user` non-OK / thrown fetch (the code path collapses to `UNAUTHORIZED`), `authorizeUrl` contents, or request bodies; `/user/emails` is unpaginated. NITs for WP2-W or wave close.

### Mid-panel doc corrections (Round 4, orchestrator's own edits — not interference)

While the Round 4 panel ran, two early seat reports (Sol audit, Grok U) flagged that this file's clause-4 residual sentence wrongly grouped `acceptInvite` (a clause-3 self-insert that RLS does backstop) with other-user inserts, and that the new PG test title said "same errors" while asserting different ones. Both were corrected immediately (21:51–21:53): the residual sentence above was rewritten and the test renamed (title only, assertions byte-identical). Several concurrent seats observed these hash changes and correctly reported them; they are orchestrator fixes applied in response to panel findings, not a recurrence of the earlier reviewer interference.

### Re-validation (Round 4)

- `pnpm typecheck && pnpm lint && pnpm format:check` — green (18/18, Prettier clean).
- `pnpm test:unit` — green (54 tests, config 17 included).
- `pnpm test:integration` — green: 14 files / 81 tests passed, 7 PG files skipped (the two new PG-only tests in `pg/social.pg.test.ts` skip without `TEST_PG`).
- `TEST_PG=1` on fresh scratch DB `multiplayer_w2f_r4b` (`--fileParallelism=false`, file contents verified intact before and after): 16 suites / **108** tests passed — the prior 106 plus the two new OWNER pins in `pg/social.pg.test.ts` (legacy-OWNER accept → generic `NOT_FOUND`, zero membership rows; authorized `INVALID_STATE` vs unauthorized `FORBIDDEN`, zero OWNER invite rows). 29 failures, all the documented WP2-A/B/C stubs (unchanged split: membership 6, oauth 9, magic-link 5, onboarding 3, sessions 6). The first Round 4 run's single 42501 on the accept pin was caused by the mid-run external mutation documented in the incident above, not by the code. Confirmed again on fresh `multiplayer_w2f_r4c` with checksum verification (108/29, identical split).

## WP2-F — Round 4 panel synthesis and package verdict

Panel outcome (10/10 fresh seats, both passes): **8 GO, 2 NO-GO**. Zero code findings at any severity above NIT across all ten seats — the first round with no accepted code defect. Both NO-GO seats (Sol audit, Grok V adversarial) explicitly endorsed the Round 4 code ("the implementation and validation gates themselves pass"; "I would GO that diff in isolation") and objected only to (a) the clause-4/`acceptInvite` residual sentence in this file — corrected in place within minutes of the first report and independently verified accurate by five later seats, one of which (Grok U) confirmed it would have escalated the uncorrected sentence — and (b) the mid-panel edits themselves, now documented in the corrections section above.

Independent verification highlights: three adversarial seats mutation-tested `/tmp` copies and killed every mutant — accept guard deleted (test fails on 42501 vs `NOT_FOUND`), create guard deleted (OWNER row persists, pins fail), guard moved back to the Round 3 position (unauthorized FORBIDDEN pins fail), bearer header dropped (5/9 provider tests fail). Two seats probed full caller-class matrices (up to nine classes, including PRIVATE/UNLISTED/missing-project) with identical error codes on both backends. Four seats re-probed the 0008/0009 RLS residuals live and matched the corrected wording. Every seat reproduced 18/18 gates, 54 unit, 14/81 integration, and 16/108/29 PG on its own fresh scratch DB.

Wave-close test-tightening list (NITs, no fix round warranted): pin missing-project + OWNER and PRIVATE-outsider `PRIVATE_PROJECT` on the invite path; assert non-persistence in the parameterized OWNER pin; de-circularize the bearer pin (assert the token from the exchange response, not a literal); make the header check `Headers`-tolerant; pin `/user` non-OK/thrown; tee full PG run logs to files before summarizing.

**Synthesized verdict: GO. WP2-F is closed** — orchestrator sign-off (four review-and-fix rounds), both panel passes converged, gates green, two checksum-verified clean PG runs. Committed immediately after the closing gates below; WP2-A/B/C launch next.

---

# WP2-A/B/C — parallel PG ports

Committed baseline for all three packages: `d9299a9` (WP2-F close). Implementers ran in parallel on disjoint file sets with an explicit prohibition on git operations. Panels for these packages run only once all three implementations have landed and the tree is quiescent — a process change forced by the Round 3/4 interference incidents.

## WP2-B (pg/sessions) — orchestrator review, Round 1

Implementer delivered `pg/sessions.ts` (full rewrite, hashed tokens + refresh rotation + reauth gate), `0012_wave2_sessions.sql`, the restored `refreshToken !== token` assertion plus three new in-memory pins in `sessions.test.ts`, and a new `tests/pg/sessions.pg.test.ts` (hash-at-rest, legacy-raw-row fail-closed, cross-user RLS + anonymous denial).

What I verified line-by-line against `auth/app-methods.ts`:
- Reuse detection commits the family revocation before throwing `UNAUTHORIZED` (returns from `withActor`, then throws) — throwing inside the transaction would roll back the revoke. Correct and matches the in-memory pin.
- Expired/revoked refresh or session paths throw inside the transaction, so the token is NOT consumed on a failed refresh — matches in-memory, which returns before `row.consumedAt = at`.
- Rotation updates only `token`/`expires_at` (preserves `reauthenticatedAt`), `touch_session` throttles at the same 60 s as in-memory, `revokeSession` uses the same NOT_FOUND-then-reauth ordering and predicate (id + userId, revoked-only check), `listSessions` ordering matches.
- 0012 keeps `sessions.token` by name storing SHA-256 (per the spec amendment), no data rewrite — legacy raw rows fail closed, pinned by a live test. `refresh_tokens` gets FORCE RLS with session-ownership policies; the four helper functions are DEFINER with REVOKE/GRANT hygiene; `consume_refresh_token` locks both rows `FOR UPDATE` and leaves reuse/expiry decisions in app code so the outward error stays one generic `UNAUTHORIZED`.

**Fix 1 (parity defect, orchestrator-applied): access-token prefix.** In-memory mints `tok_`-prefixed access tokens (spec §2); the PG port minted `sess_` because the Wave-1 pin in `identity.pg.test.ts:50` asserts `startsWith('sess_')` — the implementer bent the implementation to fit a stale test. Backends must not diverge on what `signIn` returns. Changed both `randomToken('sess')` call sites in `pg/sessions.ts` to `'tok'` and updated the stale prefix pin in `identity.pg.test.ts` (with a comment citing 0012) plus the new pin in `sessions.pg.test.ts`. This is a spec-alignment of an outdated Wave-1 assertion, not a weakening; session row ids remain `sess_*` and are independent of the token.

Re-validated on fresh scratch `multiplayer_w2b_orch`: `sessions.test.ts` (9), `password.test.ts` (4), `pg/sessions.pg.test.ts` (3), `pg/identity.pg.test.ts` (5) — 21/21 green, DB dropped after.

Accepted deviations: `sess_` id prefix for session rows (ids ≠ tokens, in-memory identical); `pgcrypto` extension for in-SQL hashing (needed so DEFINER lookups take the raw cookie). Deferred to package close (tree still moving): full gate + full PG run, panel passes.

## WP2-C (pg/membership + pg/social + 0013) — orchestrator review, Round 1

Implementer delivered `pg/membership.ts` (full contract), the `pg/social.ts` invite/join rewrite, `0013_wave2_membership.sql`, and `tests/pg/membership.pg.test.ts`. Parity verified line-by-line against `auth/app-methods.ts`/`app.ts`: join-link lifecycle (incl. the archived/PRIVATE transition guards), `requestToJoin` addressability + idempotent pending, `listJoinRequests` sort, `decideJoinRequest` ordering (existence → project → cap → terminal) and notification wording, `setMemberRole` ordering incl. the BUILDER quota condition, `removeMember` authorization-before-existence, atomic single-use `acceptInvite` (consume re-checks liveness in the UPDATE; a lost race rolls back the membership insert), lowercased invite emails, non-enum role rejection, both OWNER guards preserved in position. The 0013 rewrite of `can_view_project`/`projects_select` is a faithful copy of 0008 plus the live-invite filter and `lower()` email joins. All WP2-C directives from the Round 4 residual list were satisfied. Independently, this implementer's full-PG run caught the WP2-B `sess_`/`tok_` prefix drift (fixed in the WP2-B round above) before seeing my fix — cross-confirmation.

**Orchestrator fixes applied (5):**
1. **RLS self-escalation via invite UPDATE (0013).** The new `invites_update_invitee` policy (email-match USING/WITH CHECK) combined with 0002's blanket `GRANT UPDATE ON ALL TABLES` let an invitee rewrite `role`/`email`/`expires_at` on their live invite pre-accept (RLS cannot compare OLD vs NEW), then accept an escalated grant; the Wave-1 member policy had the same exposure. Fixed with a column-level grant in 0013: `REVOKE UPDATE ON invites FROM app_user; GRANT UPDATE (accepted_at, accepted_by_user_id, revoked_at)`. Only two code paths update invites (consume, revoke) — both covered. Pinned by a new PG test driving all three mutations to `permission denied` while consumption still works.
2. **Spent-invite self-insert (0013).** `has_matching_project_invite` kept an acceptor exception (`accepted_at IS NULL OR accepted_by_user_id = current_app_user()`), letting a removed ex-member re-insert their own membership through a consumed invite via RLS clause 2. Dropped the exception; `acceptInvite` inserts membership before consuming, so the app flow is unaffected.
3. **Raw-token arm in bespoke reauth SQL (`pg/membership.ts`).** `requireRecentReauthPg` matched `token = hash OR token = raw`, partially resurrecting the legacy raw-row acceptance 0012 deliberately fail-closed (unreachable on current call paths only by accident of `lookupSessionUser` running first). Now hash-only.
4. **App-layer dead-invite addressability (`pg/authz.ts`, WP2-F-owned).** `projectAccessFor` counted every invite (dead included) and mapped invite emails to users case-sensitively, while in-memory `access()` filters `isLiveInviteForAccess` and compares lowercased — the residual the implementer correctly flagged as unowned. Now live-filtered (unrevoked, unconsumed, non-OWNER, unexpired) with `lower()` joins, matching in-memory and the 0013 RLS layer.
5. **In-memory OWNER-invite addressability (`auth/app-methods.ts`).** `isLiveInviteForAccess` did not exclude legacy OWNER-role invites, so in-memory PRIVATE/UNLISTED views and joins accepted them while every PG path refused — backends disagreed on spec §4. Now `role !== 'OWNER' && isLiveInvite(...)`.

With fix 4 in place, reverted the UNLISTED `joinCommunityTx` branch to `requireViewPg` (the implementer had inlined an equivalent check precisely because `projectAccessFor` was unfixed); both backends now run the identical domain `assertCanViewProject` on identically constructed inputs. Added a parameterized pin (expired invite → no UNLISTED join; revoked invite → no PRIVATE join; live invite still joins) alongside the PG column-grant pin.

Re-validated on fresh scratch `multiplayer_w2c_orch`: first pass 7 suites / 55 tests green (membership, social.pg, membership.pg, sessions.pg, scenarios, rls-matrix, authorization); after the new pins, membership 8 + membership.pg 7 + social.pg 6 = 21/21 green on a second fresh DB. Prettier/eslint/typecheck clean; in-memory integration 85 passed (see the count correction at the end of this file — this sentence originally read 84, which was the pre-pin count and wrong next to "after the new pins").

Accepted residuals (implementer-flagged, agreed): 0008 clause 4 still allows a member to INSERT a different user as OWNER (documented Wave-1 residual; approval path hardcodes MEMBER); org owners holding `project.manage_roles` without `is_project_admin` may pass the app cap yet fail RLS on `join_requests` UPDATE (fails closed, untested).

## WP2-A (pg/auth + 0011) — orchestrator review, Round 1

Implementer delivered `pg/auth.ts` (OAuth begin/complete, magic-link begin/complete, `claimUsername`), `0011_wave2_auth.sql`, and `tests/pg/auth.pg.test.ts`. Verified line-by-line against `auth/app-methods.ts`: state/token consumed in its own committed transaction before the provider exchange (bad code still burns the state; replay → generic `NOT_FOUND`); identity resolution order (existing identity → verified-email link only when non-null → placeholder `gh-<providerUserId>@placeholder.invalid` unclaimed user); reauth validates the bound live session and identity-belongs-to-session-user *before* any write, returns `{ token: '', refreshToken: '' }`, never creates a user (the foreign-reauth residue pin passes on PG); `beginMagicLink` always `{ requested: true }`, reauth email-mismatch mints no token and sends no mail; `claimUsername` normalize-first with `lower(username)` unique → `CONFLICT`. The two-transaction grant (`withActor` insert user, then `withService insertGrantsFromPlan`) is the exact established Wave-1 `createLocalUser` pattern, not a divergence. The 0011 migration is well-built: deny-all `oauth_states`/`magic_link_tokens` (no policies, writes revoked from `app_user`, DEFINER-gated), own-row identity SELECT, single-statement `consume_*`, and `oauth_link_identity` gated on a state consumed within 60s as proof-of-completion. `lookup_live_session_by_id` plans the `revoked_at` filter at runtime so 0011 stays valid regardless of 0012 ordering.

My Round 1 read of 0011 was wrong on one point, corrected in Round 2 below: I described `oauth_link_identity`'s consumed-state check as adequate "proof-of-completion". It is not — `app_user` can mint and consume states itself, so the proof is self-issuable. See the Round 2 section for the reproduction and fix. `lookup_auth_user_by_email_ci` (case-insensitive, DEFINER, `app_user`-executable) is the same oracle class as Wave-1's `lookup_user_by_email` (`SETOF users`, DEFINER, granted to `app_user`, exact-match); it widens the match to case-insensitive for in-memory `emailsEqual` parity. Accepted as the documented Wave-1 threat-model residual (requires raw `app_user` credentials). The implementer's own "stable" `join_project_by_link` full-PG failure was diagnosed as a stale-migration artifact: its scratch DB was migrated while WP2-C's 0013 still had the ambiguous-column bug, and migrations run once per DB, so the fixed SQL never reached it — not a real defect (confirmed below).

## WP2-A/B/C — combined-tree validation (all three ports + orchestrator fixes)

With WP2-A/B/C landed and my fixes applied, ran the full gate on the quiescent tree: typecheck 18/18, lint 18/18, format:check clean, in-memory integration 85 passed (originally recorded as 84 — corrected, see the end of this file). Two full `TEST_PG=1` runs on independent fresh scratch DBs (`multiplayer_w2_all1`, `multiplayer_w2_all2`, `--fileParallelism=false`, teed to `/tmp/w2-full-pg-all{1,2}.log`): **24 files / 157 tests passed, zero failures on both**. This is the first Wave-2 PG run with no stub failures — every `NotImplementedError` is now replaced. WP2-A's reported `join_project_by_link` failure did not reproduce on either fresh DB, confirming the stale-migration diagnosis. Scratch DBs dropped.

Panels for WP2-A, WP2-B, and WP2-C run next on this quiescent, twice-green tree (5+5 per package, fresh seats, git-operation prohibition reaffirmed after the Round 3/4 incidents).

## WP2-A — orchestrator fix round 2 (account takeover via forgeable link proof)

The first WP2-A audit seat reported a MAJOR against `oauth_link_identity` in 0011. I did not take it on authority — I reproduced it end-to-end as `app_user` on a fresh DB before touching code, and the exploit worked exactly as described:

```
app_user=> SELECT insert_oauth_state('ost_forged','forged_hash','github','sign_in',NULL,'/app','v',1000,9999999999999);
app_user=> SELECT * FROM consume_oauth_state('forged_hash',2000);   -- self-issued proof
app_user=> SELECT oauth_link_identity('usr_victim1','github','attacker-gh-1',...,'forged_hash',2000);
app_user=> SELECT oauth_link_identity('usr_victim2','evil-provider','attacker-id-2',...,'forged_hash',2000);
-- both rows written:
 usr_victim1 | github        | attacker-gh-1
 usr_victim2 | evil-provider | attacker-id-2
```

Why my Round 1 assessment was wrong: I reasoned about the check as if consumed states were produced only by a genuine provider round-trip. They are not. `insert_oauth_state` and `consume_oauth_state` are both granted to `app_user` by design (the sign-in flow is anonymous and must run on the app pool), so the "proof" is self-issuable. Worse, the proof is unbound in three ways — it does not tie the state to the target `p_user_id`, is not single-use for linking (one consumed state links unlimited identities inside the 60 s window), and did not constrain `p_provider` at all. The consequence is full account takeover: bind an attacker-controlled GitHub identity to any victim `user_id`, then sign in through the normal flow, which resolves identity-first and never re-checks email. Severity confirmed MAJOR; this is squarely in the project's threat model, which already treats `app_user` credential compromise as the boundary that RLS and DEFINER hygiene exist to hold.

**Fix (orchestrator-applied), defense in depth at three layers:**
1. **Authorization (0011).** `oauth_link_identity` execute is now granted to `app_service`, not `app_user`, plus an in-function `session_user <> 'app_service'` guard raising `42501` so the function fails closed even if a future migration re-grants it carelessly.
2. **Provider allowlist (0011).** The function now rejects any `p_provider` other than `github` and requires the consumed state to match `p_provider`, closing the arbitrary-provider variant.
3. **Caller (`pg/auth.ts`).** Identity linking moved off the actor pool onto `withService(ctx.servicePool, ...)`. This required restructuring both link sites: the sign-in path now collects a `needsIdentityLink` flag inside the actor transaction and links after it commits, and the reauth path splits into validate-then-link-then-finish. Ordering is preserved — validation still precedes every write, so a failed foreign reauth still leaves no residue (that pin passes on PG).

`app_service` is the correct home: it is the established trusted-write role (Wave-1 uses it for entitlement grants and notification drains), it is `NOBYPASSRLS`, and the link is a server-side decision the end user must not be able to direct.

**Verification, not assertion.** Re-ran the exploit verbatim against the fixed migration on a fresh DB: `ERROR: permission denied for function oauth_link_identity`, with `0` forged rows for the victim. The genuine flows still work — 25/25 across `auth-oauth`, `auth-magic-link`, `onboarding`, and `auth.pg` on PG, which is the check that matters, since moving the write to another pool could easily have broken real linking. Rewrote the now-obsolete "refuses without a recently consumed state" pin into a sharper one that supplies a genuinely consumed state, asserts `app_user` is still denied, then asserts `app_service` succeeds and writes exactly the expected row — the negative alone would have passed even if linking were entirely broken. Also added an in-memory pin that a provider-exchange failure burns the one-time state (retry → generic `Not found`), a property I relied on while reasoning about replay but which nothing asserted.

Full gate re-run on the fixed tree: typecheck/lint/format:check clean, in-memory integration 85 passed, and two full `TEST_PG=1` runs on independent fresh DBs (`multiplayer_self_full1`, `multiplayer_self_full2`) at **24 files / 157 tests, zero failures**.

**Process note.** The two audit seats holding this diff were reviewing bytes I was about to change, so I stopped them rather than collect verdicts on a superseded tree; fresh seats review the corrected tree. Per the standing panel-composition rule I would seat Fable here, but on the operator's explicit instruction Fable is excluded from this workstream entirely and receives no security-related task or mention; the seat is replaced by an additional independent Grok 4.6 reviewer so cross-model coverage of the fix is not reduced.

### Salvage from the three stopped seats

All three declined a verdict on evidence grounds, which is the correct call — one labelled its NO-GO explicitly procedural ("not because I found a proven WP2-A defect"). I am recording it as **not auditable**, not as a code NO-GO. Their partial output was still worth three corrections, all applied:

1. **Count correction (accepted).** Two seats independently ran `pnpm test:integration` and got **85**, against the **84** in my WP2-C and combined-tree sentences. I re-ran and confirmed 85. Both sentences are now corrected in place. The 84 was the pre-pin number: adding the parameterized dead-invite pin in the WP2-C round took it to 85, and I wrote 84 next to the words "after the new pins" — so the claim was self-inconsistent, exactly the class of inaccurate-status sentence that drew NO-GOs in earlier rounds. Correcting it, not arguing it.
2. **Spec/tree filename drift (accepted).** Spec §migrations and the WP2-A/B/C ownership tables named `0011_auth_identities.sql`, `0012_sessions_reauth.sql`, `0013_membership_invites.sql`; the tree shipped `0011_wave2_auth.sql`, `0012_wave2_sessions.sql`, `0013_wave2_membership.sql`. Harmless to `migrate` (glob-ordered by prefix) but the spec is meant to be the source of truth for later waves. Renamed all six references in the spec to match the tree.
3. **Unasserted spec §9.2 email-row persistence (accepted, new pin).** Both `persistEmail` (in-memory) and `persistEmailRow` (PG) write an `emails` row, but after `snapshot()` was removed nothing asserted it — the suites only inspected the adapter body. Added a PG pin that begins magic links for a known and an unknown address and asserts: both `emails` rows exist with lowercased `to_address`; both `magic_link_tokens` rows exist with the unknown address carrying a null `user_id` (so the two cases stay indistinguishable); and the stored `token_hash` equals `hashToken(raw-token-from-the-email-body)` while the raw token matches nothing at rest. The hash equality is the load-bearing half — a negative-only "raw not found" assertion would pass even if magic links were completely broken.

Two other NITs those seats raised (bad-code-burns-the-state replay, and a successful link-with-proof positive) had already been closed by the fix round above before they reported — independent cross-confirmation that both were worth pinning.

Gates after these three changes: typecheck/lint/format:check clean, full `TEST_PG=1` on fresh `multiplayer_self_full3` at **24 files / 158 tests, zero failures** (157 + the new pin). Scratch DBs dropped, including the six the stopped seats left behind (`multiplayer_r1_aaud_g2_*`, `multiplayer_r1_aaud_g3_*`).

Worth recording for the wave retro: two of the three stopped seats read `oauth_link_identity` and rated the unbound consumed-state proof a **NIT/observation**, explicitly deferring to the spec's wording that it was adequate proof-of-completion. That is the same mistake I made in Round 1. The takeover was real and reproducible, so this is evidence that "it matches the spec text" is a weak review heuristic when the spec itself is the thing that is wrong — and an argument for keeping at least one seat whose remit is to attack the spec's assumptions rather than check conformance to them.

## WP2-A panel round 2 (four fresh Grok 4.6 seats) — NO-GO, and my own fix caused three of the findings

Verdicts: **1 GO / 3 NO-GO**. Synthesis is NO-GO. The lone GO reached it by arguing `insert_magic_link_token` was "spec-faithful and not a new defect class" — the same conformance-over-consequence heuristic that produced the wrong Round-1 call on `oauth_link_identity`, so I weight it accordingly rather than counting seats.

The most useful result is uncomfortable: **three of the findings were introduced by my previous fix.** Moving identity linking onto the service pool closed the takeover but split one transaction into two, and the seam is fail-unsafe. One seat proved it properly, by revoking `EXECUTE` mid-flow rather than arguing hypothetically:

```
FIRST  42501 permission denied for function oauth_link_identity
STATE  users:[gh-gh-mock-ghosty@placeholder.invalid] identities:0 sessions:1
RETRY  23505 duplicate key value violates unique constraint "users_email_idx"
```

A user and a session committed, no identity, and every retry thereafter dead on the email index — a permanent lockout of that GitHub account, on the exact path the spec specifies for providers that expose no verified email. I asked the panel to attack that seam; it did, and it was right. Recording it plainly because "the fix introduced this" is the part that would be easiest to leave out.

### What I verified myself before fixing anything

Five exploits reproduced verbatim on fresh scratch DBs, each re-run against the fixed tree afterwards:

| # | Defect | Before | After |
|---|---|---|---|
| 1 | `insert_magic_link_token` mint with caller-chosen hash → redeem as victim | row written, `completeMagicLink` returned victim's session | `permission denied for function` |
| 2 | Raw magic-link token readable from `emails.body` (`emails_all USING (true)`) | full plaintext readable | `permission denied for table emails` |
| 3 | `insert_oauth_state` forgeable (PKCE verifier + reauth binding) | row written | `permission denied for function` |
| 4 | Self-stamp `sessions.reauthenticated_at` → skip the step-up gate | `UPDATE` succeeded | `permission denied for table sessions` |
| 5 | Case-variant duplicate accounts on one mailbox | both rows inserted | `duplicate key ... users_email_lower_idx` |

**On the "app_user already owns everything" argument.** I had reasoned that findings 1–4 grant no new capability, since `app_user` can already mint a session for any user via the `app.user_id` GUC (verified in the previous round). One seat pushed back on the framing and is right to: the routes are not interchangeable. Each is an independent way to reach the same outcome, so closing one while leaving the others means the boundary still holds nothing. The GUC route is a Wave-1 architectural residual and closing it is a session-write refactor beyond this package; the four Wave-2-introduced routes are cheap to close and are now closed. **Escalating the GUC/`sessions`-INSERT residual to the wave-level decision rather than absorbing it here** — the threat model claims a containment boundary that does not currently exist, and that claim needs either an implementation or an honest amendment.

### Fixes applied (`0014_wave2_auth_hardening.sql` + callers)

1. **Secret minting is a trusted write.** `insert_magic_link_token` and `insert_oauth_state` are `app_service`-only with in-function `session_user` guards. Callers (`beginMagicLink`, `beginGitHubOAuth`) moved to the service pool.
2. **`emails` stops being a second inbox.** Dropped the `USING (true)` policy, revoked `app_user` outright, service-only writes. 0002 created that policy when the table held notification copy; Wave 2 put a bearer credential in `body`, and a hashed token table is pointless with the plaintext one `SELECT` away.
3. **Step-up flag is not self-writable.** Narrowed `sessions` UPDATE to `(token, expires_at, revoked_at, last_used_at)` for `app_user` — the same column-grant technique 0013 used for `invites`. `reauthenticated_at` is service-only, so the password-reauth and OAuth/magic-link reauth stamps moved to the service pool.
4. **Case-insensitive identity made consistent.** `UNIQUE (lower(email))` plus lowercase-on-write in all four creation paths. CI matching was load-bearing in Wave 2 against a case-*sensitive* index, so two accounts could share a mailbox and `ORDER BY id LIMIT 1` picked between them — register `alice@`, wait for the victim to register `Alice@`, and their OAuth signs them into your account.
5. **Synthetic provider addresses are reserved.** `gh-<id>@placeholder.invalid` is derived from a public id and was registrable, so an attacker could squat it and wedge (PG: `23505`) or split (in-memory: duplicate user) the victim's provider sign-in. Now refused by `createLocalUser` and `beginMagicLink`, with a uniform response so it is not an enumeration signal.
6. **The two-transaction seam made recoverable rather than atomic.** Full atomicity would mean granting `app_service` write access to `users` and `sessions`, widening the trusted role to fix a narrow failure window; recoverability is the better trade. The no-email path now resolves the deterministic placeholder address *before* inserting, so a half-completed attempt is picked up by the retry; identity linking is idempotent (a unique violation is fine when the row already points at the same user, generic error otherwise); a concurrent-signup race retries once instead of surfacing a driver error naming the index; and `grantPersonalFree` is keyed on "holds no personal grant" rather than "was created by this request", which is what allowed a retry to look like a returning user and never receive entitlements.
7. **Reauth ordering corrected.** Was validate → link → stamp, which left a persisted identity when the session was revoked in between. Now validate → stamp → link: a failed stamp writes nothing, and a failed link after a successful stamp leaves a legitimate reauth that re-links on the next sign-in.

### Pins

New `tests/auth-hardening.test.ts` — 7 cases, both backends, all reachable with no credentials: placeholder squat refused; no-email sign-in reachable *and* stable across repeats; case-variant emails are one account through both `createLocalUser` and magic link; `usernameClaimedAt` observable through `sessionUser` before and after claiming; personal grant present after first OAuth sign-in; hostile stored redirect sanitized on read; provider failure burns the one-time state.

Three new PG pins, two of them written specifically because a seat proved my previous pin could not tell a grant from a guard: re-granting `EXECUTE` to `app_user` must still hit the in-function guard (my earlier pin passed against a guard-less function — that criticism was correct); `app_user` denied both minting functions and `emails` reads while the app still writes them; and `app_user` denied self-stamping `reauthenticated_at` while rotation and revocation still work, which is the check that the narrowed grant did not break legitimate session writes.

`usernameClaimedAt` deserves its own line: it was missing from the Postgres session read path, so every Postgres user appeared unclaimed and the onboarding gate would loop forever. No credentials, no race — the wave's headline feature was broken end to end on the production backend, and it survived the previous panel because nothing asserted the field through `sessionUser()`.

### Gates

Two independent full `TEST_PG=1` runs on fresh DBs (`multiplayer_fix3_final1`, `multiplayer_fix3_final2`): **25 files / 168 tests, zero failures**, twice. Non-PG gate: typecheck, lint, `format:check` clean; in-memory integration **92 passed / 76 skipped**. Migration authoring note: adding a column to a `RETURNS TABLE` needs `DROP FUNCTION` first (`cannot change return type of existing function`), and moving work to the service pool required granting `app_service` the read helpers and `current_app_user()` it had never needed — both caught by the suite, which is the argument for running the full matrix after a role change rather than only the touched suites. All scratch DBs dropped.

## WP2-A re-panel, seat 1 of 4 — NO-GO, and the worst defect of the wave

One seat has reported so far. Three findings, all reproduced by me before accepting them. Two defeat closures I claimed in the previous section, which is worth stating plainly: I narrowed the write surface and then verified the narrowing against the route I had just closed, not against every route to the same column.

### Verified finding 1 — the step-up flag is INSERT-writable (MAJOR)

I narrowed `UPDATE` on `sessions` and left `INSERT` untouched. `sessions_insert` (0002) only checks `user_id = current_app_user()`, so an actor can insert a *live, already-stamped* session for itself with a token it knows:

```
UPDATE sessions SET reauthenticated_at = 1 WHERE user_id='usr_owner';  -- permission denied
INSERT INTO sessions (..., reauthenticated_at) VALUES ('sess_ps','usr_owner','deadbeef',1000,9e12,1000);
sess_ps|1000  -- INSERT 0 1
```

The seat carried it through the contract: `setMemberRole(..., 'ADMIN')` refused with `REAUTH_REQUIRED` on a normal session and succeeded on the pre-stamped one. This is **not** the GUC impersonation residual — the actor sets its own id and skips *its own* reauth, which is precisely the property the step-up gate exists to provide. My pin only exercised `UPDATE`, so the suite stayed 10/10 green next to a working exploit. That is the same guard-vs-grant blind spot I was criticised for last round, in a new place: I tested the mechanism I fixed instead of the property I claimed.

### Verified finding 2 — the placeholder reservation is app-layer only (MAJOR)

`gh-<id>@placeholder.invalid` is refused by `createLocalUser` and `beginMagicLink`, but there is no `CHECK` or trigger, so a direct insert works:

```
INSERT INTO users (...) VALUES ('usr_phish','gh-gh-mock-ghosty@placeholder.invalid',...);
usr_phish|gh-gh-mock-ghosty@placeholder.invalid  -- INSERT 0 1
```

And my own fix made the consequence worse. The previous behaviour was a wedge (`23505` on the email index). I added "resolve the deterministic placeholder before inserting" to make that wedge recoverable, which converted a denial-of-service into an **account takeover**: the squatted row is now found and signed into, with the victim's GitHub identity linked to it. A fix that improves recoverability on a guessable address is only safe if the address is unforgeable, and I did not close the loop.

### Verified finding 3 — pre-registration captures a victim's GitHub sign-in (BLOCKER)

This one needs **no credentials and no SQL** — only the public contract, and it reproduces on **both backends**:

```
createLocalUser({ email: 'alice@users.github.mock.invalid', ... })   // attacker, ordinary signup
completeGitHubOAuth({ code: 'mock-code:alice' })                      // victim, real GitHub identity
{"attackerId":"usr_6196…","signedInAs":"usr_6196…","isNewUser":false,"takeover":true}   in-memory
{"attackerId":"usr_2e9a…","signedInAs":"usr_2e9a…","isNewUser":false,"takeover":true}   postgres
```

Root cause is a category error introduced by Wave 2: `completeGitHubOAuth` treats "this address matches an existing account" as proof that the caller owns that account, while `createLocalUser` accepts any address with **no verification whatsoever**. So the first writer of an address captures every future OAuth sign-in for it. Register a target's GitHub address, wait, and their sign-in lands in your session.

I had reserved `@placeholder.invalid` against exactly this squat class and stopped there — treating the guessable synthetic address as the risk, when the general case is worse: real addresses are not guessable, they are *known*.

This is the wave goal failing at its centre. Wave 2 is "real, productive identity", and identity currently rests on an unverified string.

### Fix design

Findings 1 and 2 are narrow and get DB-level answers, in the same style as the 0013 invite grant: column-level `INSERT` on `sessions` excluding `reauthenticated_at` (omitted columns default to NULL), and a `CHECK` on `users.email` rejecting the reserved domain so the reservation holds regardless of which layer writes. Both then get pins that attack the *property* (can this actor obtain a stamp / hold this address by any route) rather than the mechanism I happened to change.

Finding 3 needs an ownership claim, not a patch. Introducing `users.email_verified_at`: null for `createLocalUser`, set by magic-link completion and by an OAuth identity whose provider-verified address matches. The email-link arm in `completeGitHubOAuth` then fires only against a **verified** row; an unverified match is refused generically.

That leaves one honest gap I am not going to paper over: refusing an unverified match means a squatter who holds an address can block the rightful owner's GitHub sign-in — takeover becomes denial of service. Eliminating the DoS too requires deciding that a provider-verified identity outranks an unverified local claim and reassigning the address away from the squatter. That is a product decision with real blast radius, so it goes to the wave-level call rather than being smuggled into a fix round. Trading takeover for DoS is a clear net improvement and is safe to ship now; silently reassigning accounts is not something I will decide unilaterally at 3am in a fix round.

### Process

Three seats are still mid-review on this tree, so I am touching nothing but this file until they report; source, migrations and tests are unchanged since they started. Reproductions ran against a throwaway database and a scratch test file outside the repo, both since removed. Fix round 4 will be applied as one batch, and the eight surviving mutants the seat catalogued (placeholder redemption on magic-link completion, `grantPersonalFree` keyed on `isNewUser`, OAuth-create lowercasing, complete-time redirect sanitize, the `lower(email)` index itself, and the un-regranted mint guards) are folded into the same round, since each one is a pin that would not have caught a regression.

## Fix round 4 — applied (WP2-A re-panel: 4/4 NO-GO)

All four seats reported before I touched code. The verdict was unanimous, and the
overlap is the useful signal: **three seats independently found the same
regression I had introduced in round 3.**

| Finding | Seats | Class |
| --- | --- | --- |
| Password `signIn` case-sensitive after lowercase-on-write | 3 | regression I caused |
| `usernameClaimedAt` still null on `signIn().user` (PG) | 2 | my round-3 fix was half-applied |
| `sessions` INSERT/DELETE bypasses the step-up flag | 2 | my round-3 fix hardened only UPDATE |
| Pre-registration captures a provider sign-in | 1 proved, 2 flagged | design defect at the wave's centre |
| `beginMagicLink` leaks raw driver error (NUL → `22021`) | 1 | anti-oracle break |
| Parallel `refreshSession` signs the winner out | 1 | availability |

Two of those are cases where I reported a defect closed and it was not. `0014`
rebuilt `lookup_session_user` and I claimed the onboarding field was restored —
but `lookup_user_by_email` feeds `signIn()`, the most-used auth read path, and I
never touched it. Likewise I narrowed `UPDATE ON sessions` and called the reauth
gate closed, when `INSERT` alone reproduces the bypass. The lesson is the one the
seats keep pointing at: I fixed the mechanism I had just been shown instead of
the property, so the next route in was still open. The pins added this round
attack the property — "can this actor obtain a stamp by *any* route" — which is
why they immediately found that `DELETE` was also open.

### What changed

Migration `0015_wave2_auth_claims.sql`, plus both backends:

1. **Verified claims.** `users.email_verified_at`, writable only through a
   trusted-role DEFINER and defended by a trigger (rather than an enumerated
   column grant, which would drift as columns are added). Set by magic-link
   completion and by provider-verified OAuth. The email-link arm now fires only
   against a proven address; recovery of our own synthetic address stays exempt
   because it receives no mail and no user-facing path can create one.
2. **Reads match storage.** `lookup_user_by_email` and
   `lookup_password_hash_for_login` compare `lower(email)` (also letting them use
   `users_email_lower_idx`); `signIn` normalizes its argument on both backends.
   The three near-copies of `emailsEqual`, none of which trimmed, are now one
   `normalizeEmail`/`emailsEqual` pair.
3. **All four session-shaped lookups** return `username_claimed_at` and
   `email_verified_at`, so no auth path reports a claimed user as unclaimed.
4. **Session creation is a DEFINER.** `issue_session` hard-wires the trusted
   columns and keeps the own-row rule; `INSERT`/`DELETE ON sessions` revoked from
   `app_user`.
5. **Uniform failure on unstorable addresses.** Control characters and
   over-length addresses are refused before any SQL, so a NUL returns
   `{ requested: true }` rather than a Postgres encoding error. CR/LF is refused
   at the same gate, pre-empting header injection when live mail is wired in.
6. **Refresh grace window.** A duplicate presentation inside
   `REFRESH_REUSE_GRACE_MS` is denied without revoking the family; outside it,
   the family still dies. This is a deliberate semantic change, so the existing
   reuse test was rewritten to pin *both* halves rather than relaxed, and a
   parallel-refresh test asserts the winner's session survives.
7. **Grant hygiene.** `app_service` trimmed to its own call graph — it had
   `SELECT` on `emails`, recreating one role over the readable-mailbox problem
   `0014` had just closed for `app_user`.
8. **Parity.** Provider-supplied addresses in the synthetic namespace are
   refused on both backends; in-memory reauth now stamps before linking, matching
   Postgres. `users_email_lower_idx` and `email_verified_at` declared in Drizzle
   so a schema-first migration cannot drop them.

### Dismissed, with evidence

- **"`0014` is not re-runnable."** True, and not a defect: the runner is
  once-only with a `_migrations` ledger, and `0001`, `0002`, `0003`, `0010`,
  `0011` and `0013` all fail a second application too. Applying every migration
  twice by hand confirms `0012`, `0014` and `0015` are in fact the *most*
  idempotent files in the tree. I kept the `DROP POLICY IF EXISTS` anyway since
  it costs nothing.
- **In-memory `grantPersonalFree` "does not heal."** There is no two-transaction
  seam in-memory, so there is nothing to heal; the healing exists on Postgres
  because that is where the seam is.

### Residual, escalated to the wave call

Refusing an unverified match converts takeover into denial of service: a
squatter holding an address can block the rightful owner's GitHub sign-in.
Closing that too means deciding a provider-verified identity outranks an
unverified local claim and reassigning the address. That is a product decision
with real blast radius, so it goes to the wave-level call. Trading takeover for
DoS is a clear net improvement and safe to ship now.

The `app_user`-with-credentials threat model is unchanged and still the documented
Wave-1 residual: an actor holding those credentials can set `app.user_id` freely.
`0015` does not widen it, and `issue_session` preserves the own-row rule inside it.

### Re-validation

- Two independent clean-database full Postgres runs: **179/179**, 25 files, twice.
- Non-PG gate: typecheck, lint, `format:check` clean; 54 unit; 98 integration;
  web 24; edge 45; web build succeeds.
- Every seat exploit re-run from a scratch file on both backends and now refused
  (takeover → `NOT_FOUND`, stamp routes → `permission denied`, NUL → uniform,
  mixed-case sign-in works, claim field non-null, refresh race keeps the winner).
  Scratch file removed.
- The five previously-surviving mutants now have pins that fail against the
  mutated tree, including the two the seats built to defeat a deny-only test
  (re-grant `EXECUTE` and assert the in-function guard still refuses).

## Fix round 5 — applied (WP2-A re-panel seat 1 of 4: NO-GO)

The first seat of the fifth panel proved that round 4 closed the route it was
shown and left two others onto the same property. I reproduced both on both
backends before touching anything:

| Route | Round 4 | Reality |
| --- | --- | --- |
| OAuth sign-in email-link | fixed | holds (`NOT_FOUND`) |
| **Magic-link completion** | untouched | signs the mailbox owner into an unproven squat, then marks the squat proven |
| **OAuth reauth email-match** | untouched | binds the provider identity to the squat, after which the owner's sign-in resolves into it |

So the sentence in the round-4 section — "the email-link arm now fires only
against a proven address" — was false. It described one of three arms. My own
notes for that round say the lesson was to fix the property rather than the
route, and I then fixed a route.

### What changed

The three arms no longer each decide what an address means. One helper does
(`resolveByEmail` in-memory, the same rule inline on Postgres), and every arm
calls it: OAuth sign-in, OAuth reauth, magic-link sign-in, magic-link reauth.
Adding a fourth arm later means calling it too.

The magic-link arm needed a policy, not a refusal. The clicker has proven control
of the mailbox, and refusing would make verification unreachable — nothing else
proves an address, so every account would stay unprovable forever. So proof now
**transfers the claim**: the prover is signed in, and the credentials established
without proof are neutralized in one trusted statement (`claim_unverified_account`
in `0016`) — sessions revoked, password retired, proof stamped. Previously both
parties ended up inside one account, which is the takeover merely shared.

Round 4 also left two more routes to the step-up flag, both found by attacking
the property instead of the mechanism: `revoked_at` was writable in both
directions, so a stamped-then-revoked session could be resurrected with its stamp
intact; and the INSERT defence was a missing grant with nothing behind it, so
re-granting INSERT restored the original bypass. `0016` replaces both with a
trigger, which covers routes nobody has thought of yet and cannot be undone by a
`GRANT`. Pinned by handing the grants back and asserting the invariant holds.

The synthetic recovery address is now an HMAC under the server secret rather than
`gh-<providerUserId>@…`. This is a **retraction**: round 4 promised a `CHECK`
constraint for it and never shipped one, and a `CHECK` could not have worked —
the OAuth flow legitimately inserts those rows as `app_user`, so a blanket
constraint would break the feature it was protecting. Recovery needs the address
to be deterministic; it never needed it to be predictable. Made unguessable, the
squat is not reachable by anyone, with or without database credentials. Secret
rotation orphans old synthetic addresses; ordinary sign-in is unaffected because
it keys on `oauth_identities`, and the rare mid-seam retry degrades to creating a
fresh account.

### My own pin was toothless, and mutation testing caught it

The new "OAuth stamps the proof" pin used `expect(...).not.toBeNull()` on an
optional field. `expect(undefined).not.toBeNull()` passes, so the mutant that
removed the stamp survived my own brand-new test. Rewritten to assert the type.
Strengthening it then immediately exposed a real Postgres parity bug:
`completeGitHubOAuth().user.emailVerifiedAt` was null on Postgres and a number
in-memory, because the row is read before the trusted stamp commits — the same
shape divergence the panel found for `usernameClaimedAt`. Fixed.

Six mutants run against the new pins, all killed: reauth accepting an unproven
address, magic-link not transferring the claim, guessable synthetic address,
OAuth stamp removed, resolver accepting anything, and the sessions trigger
dropped.

### Process failure: I edited the tree mid-panel

Three seats were still reviewing when I started this round, and last round I
explicitly held off doing exactly that. Their findings therefore describe the
round-4 tree, and any test run they made near the end may have mixed the two
states. That is my error, not theirs. I will treat every remaining finding as
against round 4 and re-verify it against the current tree before acting, rather
than dismissing anything on the grounds that the code has moved.

### Residuals

- **Pre-seeded content survives a transfer.** The prover receives an account the
  previous holder may have attached data to. Locking the previous holder out is
  the part that matters; separating their content is not something a fix round
  should decide unilaterally.
- **Password sign-in for a transferred account** needs the reset flow, which is
  not in this wave. Magic link still works for that account.
- **Step-up by magic link now requires a proven address.** Otherwise an actor
  holding somebody else's address could sit on a session and use the real owner's
  inbox as the oracle that steps it up. Password reauth is unaffected.
- The `app_user`-with-credentials GUC residual is unchanged and still documented.

### Re-validation

- Two clean-database full Postgres runs: **183/183**, 25 files, twice.
- Non-PG gate clean: typecheck, lint, `format:check`, 54 unit, 100 integration,
  web 24, edge 45, web build.
- Both reproductions re-run on both backends: OAuth reauth refuses outright, and
  after a magic-link transfer the previous holder's password fails and their
  session is dead.

## WP2-A fix round 6 (orchestrator, after the four late round-4 seats)

All four remaining WP2-A seats landed NO-GO against the **round-4** tree, which
I had already edited underneath them (my process failure, recorded above). Round
5 had independently closed their three shared blockers: magic-link legitimising a
squat, reauth linking on an unverified match, and the guessable placeholder. I
re-verified each of those against the round-5 tree rather than taking my own word
for it, then worked the residue. Six findings survived, and three of them were
defects in tests I wrote.

### Findings that survived round 5, and what I did

1. **The email path made a failed link a permanent lockout** (three seats). Order
   was: insert user + session, link identity, then stamp verification. A failure
   at the link left an unverified address match, which the round-4 guard correctly
   refuses — so that GitHub account could never sign in again. Round 5 made this
   worse, not better, by tightening the guard. **Fixed by inverting the order**:
   proof is recorded before the link, so the leftover row is resolvable and the
   retry finishes the job. A squat is still refused, because a squat is never
   verified. I resisted the "detect my own orphan row" variant: it needs a second
   notion of ownership, and this needs none.
2. **My "no-email recovery" pin tested the wrong path** (three seats, and a
   surviving mutant). The mock grammar is `mock-code:<login>:noemail`; I wrote
   `mock-code:noemail`, which is login `noemail` *with* an address. The test
   healed through the verified-email arm and never touched the synthetic-address
   lookup it was named for. Fixed, and the lookup mutant now dies.
3. **`claimUsername` dropped `emailVerifiedAt` on Postgres** (two seats).
   `AUTH_USER_COLUMNS` omitted the column, so `mapUser` read null even when the
   row was stamped. Same parity class as the `usernameClaimedAt` bug from round 4.
4. **Proof was stamped without checking the address matched.** A synthetic-address
   account whose provider later reports an email was marked "mailbox proven" for a
   mailbox it does not hold — and the email-link arm trusts that flag. Both
   backends now require `emailsEqual(identity.email, user.email)`.
5. **`beginMagicLink` leaked transport failures.** An escaping adapter error is an
   oracle, and a different shape for a known address is a worse one. Delivery
   failure is now swallowed on both backends; the token row is already committed,
   so a retry mints a fresh one.
6. **Inert grants removed** (`0017`). 0011 granted `app_user` SELECT on
   `oauth_states` and `magic_link_tokens`; FORCE RLS with no policy made it a
   no-op. Inert is not harmless — it becomes a raw-token read the day somebody
   adds a policy for an unrelated reason. Also dropped the redundant `mapAuthUser`
   and moved a JSDoc block that had drifted onto the wrong function.

### One finding I am closing without code

**Magic-link reauth does not record proof** (two seats). Round 5 made magic-link
step-up *require* an already-proven address, so the unverified state the finding
depends on can no longer reach that path: proof now arrives via magic-link
sign-in, which transfers the claim. Stamping in reauth would be dead code. The
notes sentence they quoted was written before round 5 and is corrected above.

### Mutation results (all six killed)

| Mutant | Pin |
| --- | --- |
| Link before stamp (restore old order) | `auth.pg` seam recovery |
| Stamp without address match | `auth-hardening` synthetic-then-email |
| `grantPersonalFree` only when `isNewUser` | `auth.pg` seam recovery (grant half) |
| `isRecovery = false` (no synthetic-address lookup) | `auth.pg` no-email recovery |
| Drop `email_verified_at` from `AUTH_USER_COLUMNS` | `auth-hardening` proof-on-every-result |
| Drop the OAuth return patch | `auth-hardening` proof-on-every-result |

The seam pin fails the link for real, by revoking `EXECUTE` on
`oauth_link_identity` mid-test. My first two attempts were worthless and I am
recording why: pre-occupying the provider identity is resolved identity-first as a
different account, and hand-writing the leftover state pins whichever order I
simulated instead of the order the code uses.

### Re-validation

- Two clean-database full Postgres runs: **187/187**, 25 files, twice.
- Non-PG gate clean: typecheck, lint, `format:check`, 54 unit, 103 integration
  (84 PG files skipped), web 24, edge 45, web build.
- All scratch databases dropped.

### Corrections to earlier claims in this document

- "The two-transaction seam is recoverable" was true only for the no-email path.
  Now true for both, and pinned for both.
- "All lookups return the claim fields" excluded `AUTH_USER_COLUMNS`. Fixed.
- The round-5 sentence about magic-link completion setting proof still did not
  say that step-up is now gated on prior proof. Said above.

## WP2-A audit panel, round 6 tree: 2 GO / 3 NO-GO

Seats: GPT 5.6 Sol plus four fresh Grok 4.6. GO from seats 2 and 5; NO-GO from
seats 1, 3 and 4. All five confirmed the gates (187/187 on a clean database,
18/18 typecheck and lint, format clean, 54 unit, 103 integration) and all five
independently re-proved the properties from rounds 4–6: pre-registration capture
refused, claim transfer retiring the squat's password and sessions, reauth arms
refusing an unproven address, HMAC placeholders, the sessions trigger surviving a
re-grant. The gates were never the argument.

## WP2-A fix round 7

### The seam, properly this time (4 of 5 seats, MAJOR)

Round 6 recorded mailbox proof before the identity link and I wrote that the
two-transaction seam was recoverable. It was not. The proof was still a *second*
write after the account and session had committed, so revoking `EXECUTE` on
`mark_email_verified` left an unverified address match — precisely the shape the
verified-claim guard refuses — and that GitHub account could never sign in again.
Round 6 moved the fatal cut from the link to the stamp and I called it closed.

`0018` adds `insert_unclaimed_user`, a DEFINER that writes the account row and its
mailbox proof in one statement. `app_service`-only. Both OAuth and magic-link
account creation now go through it, so a new account is never briefly unproven.

I rejected gating that function on a recently consumed OAuth state, which would
have let the actor pool call it and kept everything in one transaction. Any holder
of `app_user` credentials can consume a state from a flow of their own and would
then have minted a *proven* row at any address they chose — the pre-registration
takeover, rebuilt. Session issuance stays a separate transaction because
`app_service` holds no grant on `refresh_tokens`, and widening that to buy
atomicity is the worse trade: a crash there leaves a row that is already proven,
so the retry resolves it by address and finishes.

### Three toothless pins, all mine

- **The `0017` pin passed for the wrong reason** (4 seats). FORCE RLS with no
  policy returns an empty set whether or not `app_user` holds `SELECT`, so
  "expect no rows" stayed green when a seat granted the privilege back — the one
  accident `0017` exists to prevent. Now asserts `has_table_privilege` directly.
- **The seam pin could poison the database** (2 seats). Its `REVOKE` had no
  `finally`, so one failed assertion took out every later test on that database
  behind a wall of permission errors, hiding the real failure.
- **The proof pin skipped two results** (2 seats). It covered OAuth completion,
  `claimUsername`, `sessionUser` and `refreshSession`, but not `completeMagicLink`
  or `signIn` — and `signIn` reads through a different column list on Postgres,
  which is why dropping the column there was invisible. `AUTH_USER_COLUMNS` is
  gone; there is now one list.

### Provider addresses were not canonicalized (seat 5)

Storage called `.toLowerCase()` while comparisons used `emailsEqual`, which also
trims. A provider that padded the address therefore resolved to the proven account
in memory and minted a *second* account on Postgres, and a control character
reached the driver as a raw encoding error instead of a collapsed domain error.
Both backends now refuse unsafe addresses and normalize once, before lookup and
before insert.

### Step-up links that could only ever fail (seats 3 and 4)

`beginMagicLink` minted and delivered a reauth token for an unproven address, and
completion then refused it by design. A real link to a real inbox that 404s. No
token is minted now; the response is still the uniform `{ requested: true }`.

### The tradeoff I am not fixing, and why it is now pinned

Seat 3 called it a wave-exit violation: a legitimate local account loses its
password the first time its owner uses a magic link. My own new pin reproduced it
before I read that far. Exit criterion 8 says local password sign-in keeps
working, and it does — the feature is intact and every existing test is green — so
I do not read this as a literal breach. But the seat's reasoning is right and the
consequence is real.

Nothing at completion time distinguishes an account's own holder from somebody who
pre-registered the address. Leaving the password live leaves a squatter signed in
alongside the mailbox owner; refusing instead is a permanent lockout for the
victim. Retiring the credential is the least-bad of the three, and the cost lands
on legitimate accounts only because Wave 0/1 never verified signup addresses.

The real fix is signup email verification, which makes "unproven" mean something
and immunises real users. That is new wave surface, so it is escalated, not
smuggled into a fix round. Pinned in `auth-hardening` so it cannot change
silently, and paired with password reset in the residual list.

### Corrections to earlier claims in this document

- "The two-transaction seam is recoverable, now true for both paths" was false for
  a failed stamp. True now, and pinned by revoking `mark_email_verified`.
- "No user-facing path can create a placeholder row, with or without database
  credentials" was **false** and seat 3 proved it: `app_user` plus the server
  secret (the default is a literal in `packages/config`) recomputes the HMAC and
  pre-creates the recovery row. The public path is closed; the containment
  sentence was wrong. Same `app_user`-credentials class as the GUC residual.
- "Magic-link reauth is unreachable for an unproven address" was half-true:
  completion refused, begin still sent the mail. Now true at both ends.
- Gate wording: 84 skipped **tests** across 10 files, not 84 files.

### Re-validation

- Two clean-database full Postgres runs: **193/193**, 25 files, twice.
- Non-PG gate clean: typecheck, lint, `format:check`, 54 unit, 107 integration
  (86 skipped tests in 10 PG files), web 24, edge 45, web build.
- Round-7 mutants, all killed on both backends where the path exists: two-write
  account creation, re-granted `0017` SELECT, dropped provider-address
  canonicalization, step-up mint for an unproven address.
- One mutation run of mine was worthless and is recorded so the numbers are not
  read as stronger than they are: I mutated the in-memory backend and ran the
  suite under `TEST_PG=1`, so the mutant was never loaded. Re-run on both.

### Residuals unchanged, and now stated precisely

- Signup addresses are never verified, so every Wave 0/1 account is unproven and
  loses its password to the first magic-link proof. Needs signup verification and
  password reset. **Escalated to the wave call.**
- An unproven squat still DoSes GitHub sign-in for that address until a magic-link
  transfer.
- `app_user` credentials plus the server secret can pre-create a synthetic
  recovery row; `app_user` credentials plus the GUC can impersonate. Both are the
  same "raw database credentials" class inherited from Wave 1.
- Content attached by a previous holder survives a transfer.

## Round 8: signup email verification (wave scope, decided by the user)

Round 7 escalated the tradeoff and the call was to build it now rather than defer.
This is what makes "unproven" mean something: a legitimate account can prove its
own address and becomes immune to the transfer that would otherwise retire its
password.

`requestEmailVerification(sessionToken)` and
`completeEmailVerification({ token, sessionToken })`, on both backends. Requesting
is session-gated, not address-gated: an address parameter would let anyone mail
anyone and would answer whether an address is registered.

### The design question that matters

Verification cannot be "prove the mailbox, get the stamp". An attacker who
registers somebody else's address would then need exactly one click from that
person, and the squat becomes a proven account able to capture their provider
sign-in — a takeover bought with a single phished click. Completion therefore
requires mailbox proof *and* a live session for the account the link was minted
for. One party demonstrated both, which is precisely the claim recorded, and
unlike magic-link proof there is nothing to transfer, so the password survives.

I first bound the token to the originating session id. Mutation testing showed
that mutant surviving, and it was right to: session identity buys nothing here,
because anyone holding any session for the account has already won. It only
refuses the ordinary case of opening the link on a second signed-in device. The
check is on the account; the pin now covers the second-device path.

### A divergence the mutants caught

On Postgres the token was consumed before the binding was checked, so a link
opened from the wrong account was burned; in memory it stayed live. That also made
one of my assertions pass for the wrong reason — the follow-up
`completeMagicLink` rejection was rejecting a *spent* token, not a wrong-purpose
one. Both fixed: consume and validate share a transaction so a refusal rolls back,
and the purpose assertion uses a fresh token. Sign-in and reauth deliberately keep
consume-then-validate, where burning a token on a failed attempt is the safer half
of the trade.

A verify token also cannot redeem at `completeMagicLink`, which would transfer the
claim and defeat the whole feature.

### Re-validation

- Full Postgres suite on two fresh databases: **195/195**, 25 files, twice.
- Non-PG gate clean: typecheck, lint, format, 54 unit, 109 integration, web 24,
  edge 45.
- Mutants killed on both backends: dropped account-holder check, verify token
  redeemed as sign-in, re-mint for an already-proven address, consume-on-refusal.
- Not pinned, and stated rather than papered over: the `emailsEqual(user.email,
  row.email)` check in completion is unreachable defence in depth, since both
  values come from the same minted row and no feature changes an address. Its
  mutant survives and I am not writing a test that pretends otherwise.

### Residual now closed, and what remains

Closed: a legitimate account can prove its address and keep its password. The
transfer is now reserved for accounts that never proved anything.

Still open: password reset, so an account whose password *was* retired by a
transfer can set a new one. Nothing in Wave 2 offers that; magic-link sign-in is
the only way back in.

## WP2-A adversarial panel (round-8 tree) — 5 seats, 5 NO-GO

Five independent seats, all NO-GO. Two blockers, and — more usefully — a pattern:
three of the five reported that pins I had written and mutation-tested in earlier
rounds pass for the wrong reason. That is the finding I take most seriously,
because a toothless pin is worse than a missing one: it retires the property from
attention.

Seats: [GPT 5.6 Sol](c248ed04-8a4e-4dbc-a31d-c5a7062e2e89),
[seat 2](63bbc544-83a8-477b-bc9a-cd870c55efd0),
[seat 3](dfaf564c-5b8a-4c45-aabb-d87baf0a81ce),
[seat 4](b78aaf64-f506-4d6e-a812-d32107664f10),
[seat 5](978a4f75-a3e5-4372-9c66-496fccf28760).

### Convergence worth recording

Seats 2 and 5 reached the *same* defect from opposite directions, neither having
seen the other's report:

- Seat 5: a squatter looping `signIn` during a transfer keeps a live, refreshable
  session on the now-proven account (8/8 runs). Since the account ends up proven,
  no later magic link can transfer it again — the two parties share it forever.
- Seat 2: a magic-link completion overlapping a verification retires a password
  that was *already* proven, breaking the guarantee round 8 was written to add.

Both are one bug: `claim_unverified_account` read "is this account verified?" in
one statement and wrote in another, and the login path read the password hash in a
different transaction from the one that inserted the session. Reordering the
application calls fixes neither, which is why I did not try that first.

## Fix round 9

Migration `0019_wave2_claim_locking.sql` plus the application changes below.

**Blocker 1 — the transfer race (seats 2, 5).** The login lookup now takes
`FOR UPDATE` on the user row, so the transaction that reads the hash is the one
that inserts the session, and the claim takes the same lock. The claim's decision
moved into its `UPDATE ... WHERE email_verified_at IS NULL RETURNING`, so a proven
account keeps its password no matter what an earlier read saw. Returning false
instead of raising matters: two honest completions racing is not an error, the
loser just signs in — which also closes seat 5's "parallel completions revoke each
other". `completeMagicLink` now transfers *before* issuing its session, so the
revoke needs no exemption; the `p_keep_session_token_hash` parameter is gone
rather than left as a way to exempt an arbitrary session.

**Blocker 2 — mock identity provider in production.** Found while verifying seat
3's oracle finding, not reported by any seat. `assertProductionConfig` validated
live GitHub credentials only once live was already selected, and nothing required
it — so a production deployment on the default `AUTH_GITHUB_MODE=mock` accepted
`mock-code:<any login>` as proof of identity. That is an authentication bypass, not
a configuration smell. Production now refuses it.

Mock *email* is a warning, not a wall, and this is a deliberate split: it forges
nothing (tokens only reach a table no application role can read), and refusing it
would make production unbootable while `AUTH_EMAIL_MODE=live` is unimplemented.

**Privilege-flag mass assignment (seat 4).** `createLocalUser` — public,
unauthenticated — took `isPlatformAdmin` on its input, so one careless
`{ ...requestBody }` in a future route mints a platform administrator for a
stranger. Fixed at both layers: the field is off `CreateLocalUserInput` entirely
(seeding moved to `createSeedUser`, which no HTTP route exposes), and the 0019
trigger strips both privilege flags from anything `app_user` writes, INSERT or
UPDATE, so the grant drifting back does not restore the hole.

**Verification mail was a sign-in mail (seats 2, 3, 4, 5 — four independent
reports).** `requestEmailVerification` delivered the sign-in subject and the
`/auth/magic-link/verify` URL, and that route calls `completeMagicLink`, which
refuses verify tokens by design. Every verification mail would have 404'd. My pins
missed it because they read the token out of the mail body and called the method
directly — they never looked at where the mail pointed. There is now one renderer
for both kinds, and a pin that asserts the subject and URL rather than the token.

**Username inherited by the transferee (seat 5).** The mailbox owner received the
squatter's handle and could not change it, because `claimUsername` refuses once
`usernameClaimedAt` is set. The transfer now releases the claim, so the recovery
this wave advertises actually completes.

**Verification was not atomic (seats 1, 2, 5).** Consume committed under
`app_user`, then the proof was stamped in a second transaction: a failed stamp
burned the link. Now one trusted transaction. This also fixed the wrong-account
case, where a stranger's click consumed a token they could not use — free denial of
service, one click per attempt.

**Pins that passed for the wrong reason.** Repaired: `insert_unclaimed_user` and
`claim_unverified_account` now re-grant `EXECUTE` and assert the in-function guard
refuses (four seats reported the deny-only version stays green if the guard is
deleted); the `oauth_identities` INSERT pin asserts `has_table_privilege` is false
rather than relying on FORCE RLS to refuse; the verification pin retries the *same*
token instead of minting a fresh one; arm 3 of "refuses every route" asserted
inside `if (reauthToken)`, which is now always undefined, so it silently tested
nothing — it asserts the mint-side refusal instead. One test title was wrong
("outside the session that asked for it" — completion matches on the account, on
purpose) and is renamed.

**Transport safety on the step-up arm (seat 2).** Postgres refused control
characters on sign-in but not on reauth, where `emailsEqual` trims and would have
matched a padded address. Hoisted above both arms.

`app_service` also lost table-level `UPDATE` on `sessions` (seat 4): it could
un-revoke and stamp a session, since the 0016 trigger only tests `app_user`. It
now holds `UPDATE (reauthenticated_at)` only. Unused `DELETE` grants on `users` and
`refresh_tokens` are revoked (seat 1). `emailVerifiedAt` is explicitly `null` on
both backends rather than `undefined` on one (seat 5).

### Dismissed, with reasons

- **`0014` is not re-runnable (seat 4).** Empirically true — and equally true of
  0010–0013 and of 0001–0009. The migrator keeps a ledger and skips applied files,
  so re-running never happens; the whole corpus is written this way. Patching one
  file would create the inconsistency rather than remove it.
- **`issue_session` is `app_user`-executable (seat 1).** Correct, and it is the
  documented GUC residual, not a new defect: the function refuses a foreign
  `p_user_id` (seat 2 re-probed this and agreed). Closing it means moving session
  issuance off the actor pool, which is a Wave-3 change to every sign-in path.
- **`claim_unverified_account` takes a caller-supplied dead hash (seat 4).** The
  caller is `app_service`. Generating it in SQL would mean reimplementing the
  password hash in plpgsql, which is worse. The function does enforce the invariant
  that matters (unproven only), as the seat confirmed.
- **`createLocalUser` is an address oracle (seat 3).** True and inherited from Wave
  0. It is a web-layer fix (uniform "check your inbox"), and WP2-W is where the
  response shape is decided. Recorded for Wave 3 rather than half-fixed here.
- **`completeGitHubOAuth` is a three-way registry oracle (seat 3).** Same call:
  collapsing "new" and "unproven squat" changes what the onboarding UI can say, so
  it belongs with the web work, not ahead of it.
- **Anonymous DEFINER lookups enumerate emails and identities (seats 1, 3).**
  Already a recorded Wave-1 credentials-tier residual. Reachable only with database
  credentials, which is a different threat model than the one this wave closes.
- **Noemail OAuth then magic-link on a later provider address splits identity
  (seat 5).** Real, and it creates two accounts for one person rather than letting
  anyone into either. Merging accounts is a feature, not a hardening fix.

### Re-validation

- Full Postgres suite on two fresh databases: **203/203**, 25 files, twice.
- Non-PG gate clean: typecheck 18/18, lint 18/18, format, 56 unit, 115 integration,
  web 24, edge 45, web build.
- Six mutants, all killed, each on both backends: login lookup without
  `FOR UPDATE` (survived the contract-level race pin — which is why that pin was
  replaced with a deterministic one that widens the window inside the function,
  restoring it in `finally`); claim without its unproven guard; trigger not
  stripping privilege flags; production accepting the mock provider; verification
  mail reverting to the sign-in template; transfer keeping the username claim.
- The first race pin I wrote survived its own mutant. Twelve concurrent sign-ins
  reproduce nothing reliably, so it was asserting a property it could not observe —
  the same defect I was criticising the panel's targets for. Replaced, not kept
  alongside.

## Fix round 10 — [seat 1](bcea994e-4c38-43a5-9480-88734fdeb2fe) on the round-9 tree

NO-GO, and the blocker is a fair hit on round 9's own wording.

**BLOCKER accepted — privileged seeding was still on the public surface.** Round 9
took `isPlatformAdmin` off `createLocalUser` and moved seeding to `createSeedUser`,
which I documented as "no HTTP route may expose this". That is a convention, not an
enforcement: `createSeedUser` sat on `AppContract`, and every route handler is given
an `AppContract`. The seat minted a platform administrator in one call and then
confirmed it through `viewer()`. The door moved; it did not close.

`createSeedUser` is now on a separate `TrustedSeeding` interface that `AppContract`
does not extend. Both app classes implement it, `seedApp` and the test fixture type
ask for `AppContract & TrustedSeeding`, and code holding an `AppContract` cannot
reach it — the compiler refuses. This is the right shape for the reason the seat
gave: the previous version relied on nobody making a mistake that the type system
was perfectly capable of preventing. The pin asserts both the runtime presence on
the concrete app and the absence from the contract surface, because a type-only
guarantee evaporates the moment somebody casts.

**MINOR accepted — and a round-9 claim of mine was simply false.** The notes said
`emailVerifiedAt` is explicitly null on both backends. I normalised two of the three
construction sites and missed `pg/identity.ts`, so Postgres signup returned an
absent field where in-memory returned null. Fixed, pinned, and the pin dies when the
field is removed again.

**MINOR accepted — the contract comment described a binding the code never had.**
`completeEmailVerification`'s doc said it "requires the same session that requested
it"; it has always matched on the account, deliberately, so a second signed-in
device works. I renamed the misleading *test* title in round 9 and left the JSDoc
saying the wrong thing. Corrected, with the reason stated.

**NIT accepted.** A scripted edit in round 9 duplicated a comment block verbatim in
`app-methods.ts`. Removed.

### Overclaims in my round-9 notes, corrected

- "Six mutants, all killed, each on both backends" was wrong as written. Three of
  the six are SQL-only (the login lock, the claim guard, the privilege trigger) and
  cannot load in the in-memory backend at all; the seat was right to flag the
  phrasing. Accurately: three SQL mutants killed on Postgres, three application
  mutants killed on both backends, and the in-memory concurrency property is
  synchronous rather than defended — which is worth saying plainly, because it means
  in-memory gives no evidence about locking either way.
- The two 203/203 runs did happen (databases `multiplayer_r9final1` and
  `multiplayer_r9final2`), but a reviewer cannot reproduce a run that already
  finished, so I am recording the database names from now on rather than asking to be
  taken at my word.

### Re-validation

- Full Postgres suite on two fresh databases: **204/204**, 25 files
  (`multiplayer_r10final1`, `multiplayer_r10final2`).
- Non-PG gate clean: typecheck 18/18, lint 18/18, format, 56 unit, 116 integration,
  web 24, edge 45, web build.
- New mutant: Postgres signup omitting `emailVerifiedAt` — KILLED by the parity pin.

### Incident — I moved the tree under a running panel

Seat 1 returned early and I applied round 10 immediately, while the other four
seats were still reading the same working tree. They were each told the tree would
show 40 changed entries at start and end; it now shows 41, and their reports will be
against a mix of round-9 and round-10 states.

This is the same class of interference I criticised a reviewer for in round 3, so it
is worth recording plainly rather than quietly: acting on the first report of a
parallel panel spends the independence the panel exists to buy. The round-10 changes
are small and additive (the capability split, one null field, two comments, two
pins), and none touch the concurrency, privilege, or flow logic the remaining seats
are attacking — but "probably harmless" is a judgement I made after the fact, not a
plan.

Correction, applied for the rest of this wave: no edits between launching a panel
and the last seat reporting. When the remaining four land, each finding is
reconciled against the current tree before it is accepted or dismissed, and any
finding that the round-10 diff already closed is recorded as such rather than
counted twice.

## Round 11 — the WP2-A round-9 panel, all five seats

Verdicts: **1 GO** (privileges), **4 NO-GO** (correctness, concurrency, flows, test
integrity). The GO is the first this wave. Two seats independently found the same
blocker class, and the test-integrity seat found that my own round-9 notes closed a
pin that is still in the tree.

Findings I accepted and closed in this round:

**BLOCKER — the recovery I shipped was not exclusive to the person recovering.**
Round 9 released the username claim on transfer so the mailbox owner could rename.
`claimUsername` took a bare `userId`, and after a transfer the party who was just
signed out is precisely the one who knows it — so they could take the handle back,
and the owner got `CONFLICT` on the account they had just proven. The fix that was
supposed to make recovery possible handed the recovery to the wrong party. It now
takes a session token on both backends, and the pin asserts the previous holder is
refused before the owner succeeds.

**MAJOR — my round-9 lock was in the wrong place.** Putting `FOR UPDATE` in
`lookup_password_hash_for_login` did serialize the transfer, by holding the user row
across `scryptSync`. A seat pointed out what that buys an attacker: sign-in attempts
now stall the transfer instead of racing it. I replaced takeover with denial of
service and called it fixed. 0020 splits it — read unlocked, verify with no lock and
no connection held, then lock, re-read, and refuse if the hash moved under us. Both
mutants (no lock, no re-read) go red.

**MAJOR — session inserts outside the login path never took the user row.** Same
seat: OAuth and magic-link completion issue in their own transaction. The lock now
lives inside `issue_session`, so every route serializes through one door, with lock
order `users -> sessions` matching `claim_unverified_account`. The 0015 own-row guard
is preserved verbatim; I drafted a version that exempted anonymous callers to make
the lock convenient and reverted it, because a seat had probed that strictness.

**MAJOR — the identity split, which I dismissed twice.** A GitHub-first user with a
private provider email gets an unroutable synthetic address, and their later
magic-link sign-in built a second account with no way to attach GitHub or prove the
first. I had recorded this as "merge is a feature". Two seats reported it as a person
who cannot be made whole, and they were right that I had conflated two orderings.
The one where the provider later exposes an address is cheap: `adopt_user_email`
moves the account off the placeholder and re-establishes proof. The other ordering
still needs a real merge, which is now written down as such rather than dismissed.

That function needed two UPDATEs, not one. `users_guard_trusted_columns` clears
`email_verified_at` on any address change, for every role — correctly, since proof is
a claim about one specific mailbox. My single-statement version committed the address
with the proof stripped, so the account moved to an address it could not prove and
the returned object disagreed with the row. Caught by the parameterized suite, on
Postgres only.

**MAJOR — pins that named properties they could not see.** Repaired:

- `sessions.pg` foreign-INSERT now asserts `has_table_privilege`, not only refusal.
  The INSERT targeted another user's row, so RLS refused on its own and restoring
  `GRANT INSERT` left the pin green — the same defect I had already fixed once for
  `oauth_states` and did not look for elsewhere.
- The returning-user magic-link pin asserted only the account id, so both "keep the
  username" and "skip the transfer entirely" survived it. A pin named for returning
  users could not distinguish one from a stranger who had proven the address.
- `set_user_platform_flags` was deny-only; it now re-grants EXECUTE and asserts the
  in-function guard, matching its siblings.
- The `if (raced)` arm in the lock pin: both outcomes are correct now (refused under
  the lock, or issued and revoked), so a conditional assertion silently skips
  whichever branch is taken. Restated as a count of live sessions.

**MAJOR — three comments documented a binding the code does not enforce.** Verify
tokens store `sessionId`, but completion matches on the account so a second signed-in
device can redeem. Round 9 renamed the test for this and left the comments, which is
worse than leaving both: the next reader "restores" session matching and breaks the
path the renamed pin exists to protect. All three now say the stored id is unused.

Titles corrected where the test cannot observe what it claimed: the redirect pin
proves at least one sanitize layer exists (deleting either alone survives), the
refresh-expiry pin cannot isolate the row check from the session check, the
proof-reporting pin expects the password arm to fail after a transfer, and the
verification-mail pin checks the rendered address, not that the URL resolves.

Parity: `isJamHost` is now present and false on in-memory OAuth/magic-link accounts.
Mock grammar gained `mock-code:<login>:as:<email>`, because the address was derived
from the login and "the provider now reports something else" — the case adoption must
refuse — was untestable rather than passing.

### Corrections to my own round-9 notes

- "The first race pin was replaced, not kept alongside" was **false**. It is still in
  `auth-hardening.test.ts`. It is now retitled to what it observes, with the lock
  pinned deterministically in `auth.pg.test.ts` and a comment saying so. A seat had
  to mutation-test the suite to find that I had written down a deletion I never made.
- "Six mutants killed, each on both backends" was **overclaimed**: the login lock,
  the privilege trigger, and the production mock refusal are single-backend by
  nature. Corrected.
- Round 10's web build was listed as run; a seat could not verify it. It is verified
  in this round.

### Residuals, stated rather than closed

- **Magic-link consume and claim are separate transactions.** A failure between them
  burns the token and leaves the account untransferred. Recoverable — the next link
  works — so it is annoyance, not lockout, and unlike the verification path it is not
  worth widening `app_service`'s grants to fix.
- **In-memory transfer is read-then-write with no lock.** Safe only because there is
  no `await` on that path; correctness rests on the event loop, not on the code.
- **`createLocalUser` and `completeGitHubOAuth` remain oracles** at the contract
  level (address-taken, and unregistered vs unproven vs proven). Collapsing them is a
  web-layer change and belongs with the routes.
- **Verification mail has no HTTP route yet.** The mail addresses `/auth/email/verify`
  and nothing serves it, so the flow is contract-complete and product-incomplete.
- **Anonymous DEFINER lookups** still enumerate addresses, proof state, and identity
  ownership for anyone holding `app_user` credentials.
- **The second identity-split ordering** (magic-link account created before the
  provider ever exposes the address) needs account merging.

### Re-validation

- Full Postgres suite on two fresh databases: **206/206**, 25 files.
- Non-PG gate clean: typecheck 18/18, lint 18/18, format, 56 unit, 118 integration,
  web 24, edge 45, web build.
- Mutants killed this round: login lock removed; post-lock hash re-read removed;
  transfer skipped on magic-link; `GRANT INSERT ON sessions TO app_user`;
  `set_user_platform_flags` guard deleted with EXECUTE restored; adoption over a
  taken address.

## Round 12 — the round-11 panel (1 GO, 4 NO-GO)

Five fresh seats on the round-11 tree. Flows returned GO with no MAJOR; correctness,
concurrency, privileges, and test integrity returned NO-GO. Every finding below is in
code this wave wrote, and four of the repairs are corrections to fixes I made in rounds
10 and 11 — the pattern this round is that a fix which closes the reported symptom can
open a smaller door next to it.

### Fixed

- **A transfer left the previous holder's provider identity attached.** The transfer
  retires the password and revokes the sessions; an OAuth identity is a credential too,
  and identity resolution runs before any address check, so the party who was just
  removed signed straight back in. Deleted in `claim_unverified_account` (0021) and in
  the in-memory twin. Reported from the other end by the correctness seat as a stale
  authorization issuing a session after the revoke; both halves are closed, the second
  by `issue_session` refusing a decision older than `users.transferred_at`.

  I could not reach either state through the public contract — an account holding an
  identity is always proven, and a proven account is never transferred — so I
  reclassified the reported BLOCKER as defence in depth. That invariant was itself
  unpinned, and is now asserted directly: no row may hold an identity with
  `email_verified_at IS NULL` after every linking flow has run.

- **The login lock handed out password hashes and could pin a row indefinitely.**
  0020's `lock_user_password_hash` returned the hash, was granted to `app_user`, and its
  guard was `current_app_user() IS NULL` — so the unauthenticated path was the *allowed*
  one. Any credential holder could read an arbitrary account's hash by id and hold its
  row for as long as the transaction stayed open. Replaced by `lock_user_login`, which
  compares under the lock and returns a boolean.

- **Refresh consumption was reversible and the token hash was writable.** Session
  revocation became one-way in 0016; `refresh_tokens` stayed a plain grant. I reproduced
  the reported result: `consumed_at` back to NULL, then `token_hash` overwritten with a
  chosen value — a known token parked beside a live session, which is exactly the reuse
  the family revocation exists to detect. A trigger now pins both, keeping the forward
  `consumed_at` write the honest rotation needs.

- **Adoption stamped proof on a synthetic address.** Adopting the account's own
  placeholder passed both of 0020's guards (it *is* a placeholder; no *other* account
  holds it), so the address never changed, the trigger never cleared proof, and the
  second UPDATE stamped it. I found this while checking a neighbouring report. Now
  refused, at SQL level and in the in-memory twin.

- **Adoption raced account creation on the same address.** `EXISTS` is not a lock: a
  magic-link click during a slow provider exchange inserted a rival account, adoption
  then found the address taken, and the account was stranded on its placeholder
  permanently — the exact split adoption was written to close. Adoption and
  `insert_unclaimed_user` now take an advisory lock on the address, and adoption runs
  before the session is issued rather than after.

- **Step-up did not adopt.** Only sign-in did, so a user already on a placeholder who
  exposed an address on GitHub stayed synthetic and their next magic-link click built
  the rival account. The flows seat found this made the accepted split wider than I had
  written it down.

- **The transfer freed the handle it released.** Round 11 released the username claim
  *and* renamed the row to `pending-*`. Clearing `username_claimed_at` is what lets the
  mailbox owner rename — the rename was the part that caused harm, because it put the
  old handle back in the pool and the party who had just been signed out could register
  it on a fresh account before the owner chose. The handle now stays parked on the
  account that owns it.

- **Lock waits were bounded on our pool, not on the role.** Round 11 set `lock_timeout`
  and `idle_in_transaction_session_timeout` as connection options in `pool.ts`, and I
  then claimed a stuck holder could no longer cause an outage. Wrong: options bind our
  own client, so the bound wait applied to exactly the party that was not the threat.
  Set with `ALTER ROLE`. The timeout also escaped as a raw `55P03` driver error on a
  legitimate sign-in; contention is now a domain error, alongside 40001 and 40P01.

- **Magic-link consume and claim were two transactions**, so a failed or timed-out
  claim burned the link and left the account untransferred. Now one transaction on the
  trusted pool. `reauthenticate` also still derived the key inside a transaction — the
  split `signIn` received in round 11, applied to the caller I missed — and its step-up
  stamp now requires the session to still be live.

- **`claimUsername` answered `NOT_FOUND` for a dead session**, where every other
  session-gated method answers `UNAUTHORIZED`; a 404 sends the web layer to a
  not-found page instead of the sign-in flow.

### Corrections to my own pins and notes

- **`expect('createSeedUser' in ({} as AppContract)).toBe(false)`** — my round-10 pin —
  tested an empty object literal at runtime and was false regardless of what the
  interface declared. It would have passed with the method still on `AppContract`,
  which is the entire thing it claimed to prevent. Replaced with a type-level assertion
  that fails to compile if the method returns.
- **"Adoption over a taken address" was reported as a dual-backend kill.** On Postgres
  the `EXISTS` check is not load-bearing — the unique index and the exception handler
  refuse regardless. The in-memory kill is real. Corrected.
- **The dual-backend "never adopts a synthetic address" pin observes an upstream rule**
  (provider addresses in our namespace are nulled before adoption runs), not the
  adoption guard. Retitled for what it observes; the guard itself is pinned at SQL level.
- **The redirect pin was titled "whichever layer refuses it"** and one call through the
  pair cannot distinguish the two layers. Retitled.
- **`issue_session`'s `FOR UPDATE` is still not pinned in isolation.** What is pinned is
  the revalidation against `transferred_at`, which is the property that matters; the
  lock orders the insert and I am not claiming a test observes it.
- **The `users` SELECT exposure is an authenticated-actor fact, not a DEFINER one.** Any
  `app_user` connection reads every row's address and platform flags. It is
  credentials-tier: `MemberSummary` carries no address, so nothing leaks through the
  contract. Wording corrected.
- **`project_members` INSERT was suggested for a `has_table_privilege` assertion.** It
  does not apply — `app_user` legitimately holds INSERT there, so RLS is the correct and
  only guard. Verified in the catalog and left as is.

### Not fixed, deliberately

- **Account merging** for the remaining split (a magic-link account exists before the
  provider ever exposes the address). Both doors work; the accounts cannot be joined.
- **Password reset** and the **verification HTTP route** remain Wave 3.
- **`createLocalUser` and `completeGitHubOAuth` remain contract-level oracles**;
  collapsing them belongs with the routes.
- **Anonymous DEFINER lookups** still enumerate addresses, proof state, and identity
  ownership for a credential holder.
- **`isNewUser` is false after a transfer that re-opens onboarding.** The real gate is
  `usernameClaimedAt`; recorded in the spec for the web layer rather than changed here.
- **Three round-12 fixes are structural and not pinned by a test**: the atomic
  consume+claim, the `reauthenticate` split, and adopting before issuing. Each closes a
  window that needs a crash or an interleaving to observe. I am flagging them rather
  than implying the suite covers them.

### Re-validation

- Full Postgres suite on two fresh databases: **216/216**, 25 files (206 → 216: ten new
  pins).
- Non-PG gate clean: typecheck 18/18 and lint 18/18 with the cache forced (round 11's
  18/18 was a cache hit), format, 56 unit, 121 integration, web 24, edge 45, web build.
  `git diff --check` added to the gate list — it was failing on a trailing blank line
  that round 11 claimed to have fixed and had not.
- Mutation probes: nine, eight killed. Stale authorization accepted; identity kept on
  transfer; refresh consumption reversible; login-only guard removed; handle freed
  again; step-up adoption removed; contention mapping removed; role timeouts unset;
  synthetic adoption target allowed (killed on Postgres — the in-memory arm is
  unreachable through the flow, as noted above).

## Round 13 — the round-12 panel (2 GO, 3 NO-GO)

Five fresh seats on the round-12 tree. Privileges and flows returned GO; correctness,
concurrency, and test integrity returned NO-GO. The concurrency seat's report is the one
that mattered: four separate findings, one cause. Every auth completion decided, then
transferred, then issued its session in a *second* transaction, and each seam had its own
consequence — a burned token with no account, an account transferred with nobody signed
in, an honest second tab refused by the transfer fence after spending its own link, and a
raw SQLSTATE escaping to a caller who had done nothing wrong. I had written that round
12's atomic consume+claim closed that class. It closed one seam of three.

What had kept issuance out of that transaction was a grant: `app_service` holds INSERT on
neither `sessions` nor `refresh_tokens`, and a comment of mine treated that restriction as
a constraint to design around. The restriction is right; the design around it was wrong.
`issue_session` now writes the refresh row too, so the whole completion is one
transaction and no role gained anything.

### Fixed

- **The completion is atomic.** Consume, transfer, create, and issue share one
  transaction (0022 for the DEFINER, `pg/auth.ts` for the flow). This is the fix for four
  reported findings at once.

- **The transfer fence asked the wrong question.** It compared `users.transferred_at`
  against the caller's decision time with strictly-greater, which was only correct because
  the transfer and the issue were different transactions sharing one `Date.now()`. Two
  completions starting in the same millisecond both passed, and once the completion became
  atomic a `>=` comparison would have refused the very transaction that had just earned
  the account. 0023 records `transferred_xid` and exempts the transaction that performed
  the transfer, so the comparison is `>=` and the exemption is a fact rather than a clock
  reading. `p_decided_at IS NULL` is refused outright — `v_transferred_at > NULL` is NULL,
  so a caller that omitted the argument walked straight past the fence. The raise moved
  from 42501 to 40001 so contention maps to a domain `CONFLICT` instead of escaping.

- **Password login is trusted now.** `lock_user_login`'s login-only guard treats an unset
  GUC as the *allowed* path, so with `app_user` credentials it was a lock-any-row-by-id
  primitive held for as long as the caller kept its transaction open. Round 12 stopped it
  returning the hash and left that standing. 0023 revokes EXECUTE on it and on
  `lookup_password_hash_for_login` from `app_user`, adds in-function `session_user` guards,
  and `signIn`/`reauthenticate` read on the service pool. `signIn` also passes its real
  pre-KDF decision time to the fence.

- **Signup queues on the address key.** `adopt_user_email` and `insert_unclaimed_user`
  take an advisory lock on the address; `createLocalUser` did not, so signup was the one
  writer that could interleave with an adoption instead of waiting for it — the
  interleaving the concurrency seat described, where adoption reads "still a placeholder",
  signup commits the address, and the account is stranded on its synthetic address for
  good. The key derivation moved into `lock_email_key` so there is one formula rather than
  three copies.

- **The transfer left the previous holder's profile text in place.** `displayName` and
  `bio` are served verbatim by `getPublicProfile` and this wave ships no way to edit
  either, so the mailbox owner inherited whatever the previous holder had written under
  their address, durably. Both are now derived from the handle (public field, so not from
  the address). Fixed on both backends.

- **Postgres step-up returned the pre-adoption row.** Round 12 added adoption to the
  step-up arm and passed the row read *before* it straight to `finishReauth`, so a
  successful step-up answered with the synthetic address and a null proof while the
  database held the real one. The sign-in arm had the same bug in round 11 and I patched
  only that copy.

- **`reauthenticate` ignored `rowCount`** when stamping the step-up, so a revoke landing
  during key derivation was reported as a successful step-up on a session that no longer
  existed.

- **`transferred_xid` is named in the guard trigger** at the same time as the column,
  rather than a round later. Table-level INSERT reaches columns added afterwards — the
  lesson `revoked_at` taught in 0016 and `transferred_at` had to teach again in 0022.

### Corrections to my own pins and notes

- **The ninth mutation kill from round 12 is retracted.** I removed the namespace guard
  and the self-equality guard in `adopt_user_email` in one edit, so the failure proved
  only that one of them was load-bearing — and the self case is caught by either. The pin
  now also adopts a *different* synthetic address, which is the case only the namespace
  guard refuses.
- **"Refuses to mint or redeem a magic link for a synthetic address" never redeemed
  anything.** Minting requires `app_service`, so the redeem guard is now observed by a
  Postgres pin that mints the token directly and then calls `completeMagicLink`.
- **The in-memory identity retirement was unpinned** — deleting the line left all 49 auth
  tests green, because no contract sequence can attach a provider identity to an unproven
  account. Pinned white-box in `tests/auth-memory-internals.test.ts`, which seeds the
  unreachable state directly and says why.
- **My round-12 invariant pin swallowed its own setup with `.catch(() => null)`.**
  Asserting the rejection code exposed that the mock code I used reports an address derived
  from the login, so the call created a fresh account and resolved — the pin had been
  exercising the wrong flow, not merely an unasserted one. It now uses `:as:` to report the
  local account's address and asserts `NOT_FOUND`.
- **Two membership pins and one RLS-matrix pin accepted the wrong layer.**
  `/join user mismatch|42501/` passes if EXECUTE is revoked; `/row-level security|42501/`
  passes if the table grant is gone. Both narrowed to the message.
- **The RLS-matrix entitlement arms were vacuous and are deleted.** They asserted that
  `app_user` cannot call `insert_entitlement_grant` or `expire_entitlement_grants` and
  accepted "does not exist" — and neither function has ever existed in this schema. The
  parts of that pin which observe something (policy refuses a direct INSERT, the DEFINER
  loader returns nothing for another subject) stay.
- **The refresh-window pin cannot isolate what it claims** at the contract level: moving
  the clock past the 30-day refresh window also passes the 7-day session window. Retitled,
  and the refresh expiry alone is now pinned in Postgres by inserting a second, expired
  refresh row on a still-live session. My first attempt aged the live row with an UPDATE,
  which 0021's immutability trigger silently discarded — the pin reported `rowCount` 1 and
  changed nothing.
- **"Does not retire a password that was proven concurrently" was measuring the
  scheduler.** Both tokens prove the same mailbox, so which one lands is arrival order,
  not a property; the atomic completion changed the order and the assertion flipped. It now
  pins what must hold either way — the account ends up proven, and with exactly one of the
  two credentials, never neither.
- **The `issue_session` stale-authorization refusal is Postgres-only**, not a dual-backend
  property. The in-memory twin has no `transferred_at` and no transaction to fence.

### Not fixed, deliberately

- **A concurrent verification and magic-link click can retire the password** of an account
  that becomes proven in the same instant. Both parties proved the mailbox, so neither
  outcome is wrong, but with no password reset this wave the account is reachable by magic
  link only until Wave 3 ships one.
- **OAuth resolution and adoption are still two transactions.** With signup and
  `insert_unclaimed_user` both queueing on the address key, the outcome is now one of two
  clean ones (adoption wins, or the address genuinely belongs to another account and the
  provider account stays synthetic) rather than a torn read. Merging is still the gap.
- **`passwordHash` is still on the contract `User`** and `signIn` returns it. Nothing
  serializes a `User` directly today; the fix is a response DTO at the route layer, in
  Wave 3 with the routes.
- **The role-level timeouts are not a ceiling on a hostile client**, and I should not have
  written that they were. A client holding credentials can `SET lock_timeout = 0` for
  itself, and `statement_timeout = 0` means an active holder is never idle. They bound our
  own waits, which is worth having and is all they do. For the same reason the advisory
  mutex is not "private to `app_service`": `hashtext` is executable by anyone, so any
  credential holder can grab the same key.
- **Account merging, password reset, and the verification HTTP route** remain Wave 3.

### Re-validation

- Full Postgres suite on two fresh databases: **222/222**, 26 files (216 → 222: six new
  pins, one new file).
- Non-PG gate clean: typecheck, lint, format, unit, integration, web test, web build, edge
  test, `git diff --check`.
- Mutation probes: seven, seven killed. Strict `>` on the fence (tie admitted); no
  same-transaction exemption (the transferring completion refused); profile text kept on
  transfer; EXECUTE on `lock_user_login` restored to `app_user`; the address key dropped
  from `createLocalUser`; and in memory, the identity retirement and the profile scrub.

## Round 14 — parity of the ordinary path, and the seam the comment lied about

Seat 1 of the round-13 panel (correctness and contract parity) returned NO-GO on a finding
that is uncomfortable in the right way: every exotic path was correct and the plainest one
was not. My round-13 profile scrub was aimed at a transfer, but in memory the *first-ever*
magic-link signup went through the same helper — creating the account and then immediately
"transferring" it to itself — so a new user's display name and bio were reset to the
generated handle, while Postgres, which has no transfer on that path, kept the local part
of the address. Two backends, two different profiles, on the most common signup in the
product, durable because nothing this wave rewrites either field.

Twelve rounds of pins never saw it: the parameterized magic-link test asserted the email,
the claim state, and the session, which is exactly the set of things that agreed.

### Fixed

- **A new account is created proven, not transferred to itself.** In memory the transfer
  helper now runs only for an account that already existed; a fresh one has
  `emailVerifiedAt` stamped directly and keeps its initial profile. Pinned
  parameterized, on the returned object *and* on the stored row read back through
  `getPublicProfile` — a returned-value assertion alone would not have seen a stored
  divergence.
- **Legacy file-backed rows hydrate the Wave-2 fields.** `hydrateUser` defaulted
  `usernameClaimedAt` and not `emailVerifiedAt` or `isJamHost`, so a pre-wave database
  answered `undefined` for a field the auth model branches on, where Postgres answers
  null and false. Absent is a third value in a JSON body and in an `in` check, so this now
  hydrates to null and false: a pre-wave row is unproven, which is what it is.
- **OAuth completion is one transaction, which makes the comment true.** The comment there
  claimed the split was forced because `app_service` holds no grant on `refresh_tokens` —
  true when written, false since 0022 moved the refresh insert inside `issue_session`.
  Rather than correct prose to describe a seam I no longer needed, creation and issuance
  now share one service transaction (the pattern round 13 proved for magic links), and
  the resolve-by-address retry stays as the heal for rows the old flow left behind.
- **The connection queue is bounded.** Chasing an intermittent 15s stall in the parallel
  suite, the sampling was the useful part: `lock_timeout` caps a lock wait at three
  seconds, so a longer stall cannot be a row — it is the pool's own queue, which was the
  one unbounded wait left. Ten seconds now turns the next occurrence into an error that
  names itself instead of a test timeout that does not.

### Corrected in my own record

- I expected a first signup to be named for the address *as typed*. It is named for the
  canonical lowercased form, on both backends, because addresses are canonicalized before
  the local part is taken. The pin now asserts our actual rule and says that I had it
  wrong.

### Not fixed, deliberately

- **The parallel PG suite flaked once before this round and I cannot attribute it.** One
  full run and one of three scenario runs timed out at 15s; five subsequent full runs on
  fresh databases were green. The samples show the ingredients — a session idle in
  transaction, and the harness `TRUNCATE`ing shared tables while another file's
  transaction is open — which is harness contention over one shared database, not a
  product path. Per-file isolation is the fix and it is not this wave's.

### Re-validation

- Full Postgres suite on two fresh databases: **223/223**, 26 files, plus a third green
  run under lock sampling.
- Non-PG gate clean end to end, including `git diff --check`.
- Mutation probes: two, both killed. Restoring the self-transfer on the new-account path
  fails the parity pin; dropping the two hydration defaults fails the legacy pin.

## Round 15 — four seats, and the flake I had written off

The round-13 panel closed 1 GO / 4 NO-GO. The flow seat walked every identity and
membership path on both backends and signed it off; the other three each found something
the previous twelve rounds had not, and one of them found it by reading the live catalog
instead of the migrations.

### Fixed

- **The guard trigger was demoting people.** `users_guard_trusted_columns` restored
  `transferred_at` and `transferred_xid` from OLD on UPDATE and then assigned
  `is_platform_admin` and `is_jam_host` false below the INSERT/UPDATE split — so every
  `app_user` UPDATE cleared both. 0019 had this right; 0022 broke it while adding the
  transfer columns, and no test looked. The hostile reading (list the admins, forge a GUC,
  demote them all) is dominated by the recorded `issue_session` GUC residual, which is
  strictly worse. The ordinary reading is the one that matters: `claimUsername` is the only
  `app_user` UPDATE on `users`, so an operator who grants jam-host to someone who has not
  finished onboarding loses the flag the moment they claim a handle. 0024 preserves OLD, and
  the pin covers all three arms — preserved on update, refused on escalation, false on
  insert.
- **Two first-time clicks on one address could return a raw `23505`.** Both tabs consumed
  their own token, both asked whether the address was free, and both decided to create the
  account; `insert_unclaimed_user` serialized the *writes* on the address key, but the
  *decision* was made before that key was held, so the loser surfaced a unique violation
  with their own address in the DETAIL line. The key is now taken before the lookup, and
  the second tab reads the account the first one committed and signs in as a returning
  user. The pin reproduces it the way the reviewer did — hold the key, redeem two links —
  and asserts specifically that no rejection is a raw `23505`.
- **A step-up spent the link when the stamp could not be written.** Sign-in became one
  transaction in round 13 and reauth did not: the consume committed, the stamp timed out,
  and the user was left signed in, not stepped up, holding a spent link. Both now share the
  transaction, so contention leaves the link usable.
- **A failed free grant no longer costs the caller their session.** It runs after the
  completion commits, so letting it throw meant the account, the proof and the session were
  all durable while the caller got an error and a burned link. It is idempotent and every
  sign-in re-runs it, so it heals on the next visit. Applied to both completion paths.
- **One formula for the address key, as I had already claimed.** 0023 added
  `lock_email_key` and pointed `createLocalUser` at it, and I wrote that the derivation
  lived in one place instead of three. Two SQL bodies still carried the literal expression.
  0024 makes the claim true and a catalog pin holds it.
- **A grant nothing uses, and a credential nobody retired.** `app_user` held table DELETE on
  `join_requests` and `project_join_links` with no DELETE policy on either — inert, and the
  0017 shape of inert. And the transfer now consumes the refresh rows it orphans: they were
  already unusable, but the table said "live credential" about a credential that was not.
- **Six weak pins tightened** (~~seven~~ — I wrote a number one larger than the list that
  follows it, which a later seat counted), all named by the test-integrity seat: the address-key wait
  asserts contention rather than any rejection at all; the login-lock guard is observed with
  EXECUTE restored, not merely inferred from a missing grant; the synthetic-redeem pin
  asserts no account or session was created; the returning-user proof is read back from the
  store; a title that promised "redeem" now says what it observes; and one flag assertion
  that would have passed on `undefined` is strict.
- **The concurrent verification pin stopped claiming an XOR it never saw.** A reviewer
  instrumented thirty runs: verification won every time, the else branch never executed, and
  `.catch(() => null)` meant a magic link broken in any way would still have passed. Both
  calls are settled explicitly now, unexpected rejections fail, and the comment says which
  arm is observed and which is merely asserted.
- **The NULL `p_decided_at` refusal is pinned.** It was described in three places and
  observed nowhere; a reviewer deleted the clause and the fence pin stayed green.

### The flake, finally attributed

> **Retracted in round 16, and again by a round-15 seat that reached the same conclusion
> independently.** The paragraph below is wrong about the mechanism. `fileParallelism: !pg`
> has been in `vitest.config.ts` since Wave 1, so a `TEST_PG=1` run executes one file at a
> time and files cannot exhaust connections between them. The real cause is in the round-16
> section: the slowest acceptance scenarios cost about five seconds each and several review
> seats run full suites against the one shared container, which pushed them past a 15s
> ceiling. Capping the pools was harmless hygiene, not a fix, and "about a third faster" has
> no before-number behind it — a sequential suite does not gain 30% from a smaller pool.
> Left in place, struck, because the reasoning is what a later reader needs to distrust.

~~I recorded "the parallel suite flaked twice and I cannot attribute it" in round 14. I can
now. `max_connections` is 100; every test file opens three pools of ten and the suite runs
files in parallel, so the ceiling is only ever reached when something makes a statement
*wait* — which is why it stayed hidden behind fast queries and surfaced as an unrelated
file timing out.~~ My own first attempt at the two new pins made it florid by taking
`ACCESS EXCLUSIVE` on `sessions`: unrelated files then failed on connections rather than on
anything they were testing — that part is real, and it is why the step-up pin locks one row
by id instead. ~~The test pools are capped at four, which is well above what a file needs
and well below the ceiling. Two consecutive full runs are green and the suite got about a
third faster.~~

Two honest notes on how I got there. The connection-timeout ceiling I added in round 14 is
what made this diagnosable — a hang became an error that named itself. And the run that
first showed the storm is not evidence for any of it: Docker had died underneath it, which I
only found when psql refused to connect at all. I restarted the runtime and re-measured on a
clean environment rather than reasoning from a contaminated log.

### Corrected in my own record

- **"One formula rather than three copies" was false when I wrote it** (round 13). Two
  bodies still inlined the expression. Now true, and pinned.
- **"The whole completion is one transaction" was true only of magic-link sign-in.** Reauth
  was two until this round. OAuth's consume is necessarily its own, because a provider
  round-trip cannot happen inside a transaction.
- **I asserted two grants were absent because a reviewer suggested it, and both were
  present.** `entitlement_grants` INSERT is Wave 1 blanket DML, so the policy is the whole
  defence there; `refresh_tokens` INSERT is granted on purpose, because rotation writes the
  replacement row as `app_user`. Both pins now assert what is true and say where the defence
  actually lives — asserting `false` would have been a wish.
- **One of my own mutation probes did not apply**, and I nearly recorded the NULL-decision
  pin as toothless on the strength of it. The edit silently matched nothing because the
  clause spans two lines. Every mutation in this round asserts that it changed the file
  before the suite runs; that is the attribution error this panel exists to catch, and I
  made it on myself.

### Not fixed, deliberately

- **The free-grant fix is not pinned.** Forcing that failure needs a table-level lock on
  `entitlement_grants`, which is exactly the thing that destabilises a suite sharing one
  database. The change is a two-line try/catch on a path whose work is already committed,
  and I would rather leave it unpinned and say so than buy a pin with a flaky suite.
  Per-file database isolation would make it pinnable, and that remains the Wave 3 cleanup.
- **`issue_session` remains executable by `app_user`** and its guard trusts the GUC, so a
  holder of those credentials can still mint a session for any id. Recorded in Wave 1, and
  it dominates several findings this round.
- **The anonymous DEFINER lookups still enumerate addresses, proof state and identity
  ownership**, and an authenticated `app_user` can read every row's address and flags.
  Recorded; unchanged.
- **A project member can read an invite token and rewrite a join link's token hash.** Wave 1
  member-level grants with the cap enforced app-side, per spec §6.
- **PRIVATE project existence is distinguishable on cap-gated methods** for a caller who
  already knows a high-entropy id. Same class as the recorded residuals; the web layer
  collapses both to 404.
- **In-memory returns live object references** where Postgres returns snapshots, so a handle
  held across a transfer or a decision mutates underneath the holder. Not a product
  divergence — every contract call re-reads — but a trap for future pins, and worth writing
  down because a reviewer lost time to it.

### Re-validation

- Full Postgres suite on two fresh databases: **228/228**, 26 files.
- Non-PG gate clean end to end, including `git diff --check`.
- Mutation probes: ~~eight, eight killed~~ **seven killed of eight applied.** Flags cleared
  on update; the address key back inside the insert (dies on the raw `23505`); the step-up
  stamp back in a second transaction (dies on the spent token); the fence's NULL clause
  removed; the transfer leaving refresh rows live; the key formula re-inlined; the DELETE
  grant restored.

  **Correction (round 17).** The eighth — making the free grant fatal again — does **not**
  die, and I recorded it as a kill in the same round in which I wrote, four paragraphs
  above, that the grant fix is deliberately unpinned. Those two statements cannot both be
  true, and a test-integrity seat applied that mutant alone and watched 88 auth tests stay
  green. There is no pin to kill it, by my own decision: forcing the failure needs a
  table-level lock on `entitlement_grants`. The count is seven.

## Round 16 — the field I had already agreed to leave alone

The round-15 panel returned 1 GO / 4 NO-GO, but three of those four had been overtaken:
the concurrency and privileges seats read a tree that predates the round-15 commits (the
raw `23505`, the two-transaction step-up and the flag-stripping trigger were all fixed and
pinned before their reports landed), and the test-integrity seat's two items were the ones
round 15 closed. The correctness seat is the round: it confirmed all seven round-15 claims
and then found four parity breaks and a red gate that the previous fifteen rounds, and I,
had walked past.

The headline is a field I had personally triaged as a Wave 3 residual, twice. `passwordHash`
sat on the contract `User` and the note said the fix was a response DTO at the route layer,
since nothing serializes a `User` yet. The seat did not argue with that. It called
`sessionUser` on both backends and printed the results: memory returned the live scrypt
hash, Postgres returned an empty string, because its read helper cannot select the column
and `mapUser` invented a value to satisfy a required field. So it was never only a
"tighten it later" leak — it was a hard backend divergence in the shape of the most-called
object in the system, and this wave's exit criterion is that the two backends are the same
product. My triage was reasonable about the leak and wrong about the parity, and it took an
outside seat to notice the difference.

### Fixed

- **The contract no longer carries a credential, and the two backends stopped disagreeing
  about which one.** `User` lost `passwordHash`. `StoredUser` has it and never leaves the
  store; `publicUser()` strips it. `mapUser` no longer invents an empty string, `signIn` on
  Postgres no longer re-attaches the hash it looked up for verification, and both Postgres
  completion paths and `createLocalUser` return stripped copies. The new pin walks
  `createLocalUser`, `signIn` and `sessionUser` on whichever backend the run uses and
  asserts the field is absent, not empty — and it earned its keep on the spot: it went red
  on Postgres after the in-memory fix, because `createLocalUser` and both completion paths
  there were still handing the builder's row straight back. I had not spotted those three.
- **`publicUser()` returns a copy, which closes a divergence I had recorded and shelved.**
  In-memory handed out live rows, so an object a caller was holding changed underneath them
  while Postgres returned a snapshot. It was in "Not fixed, deliberately" as a trap for
  future pins. Stripping the hash meant building a new object anyway, so the trap went with
  it, ~~and it is now pinned: a user read before a `claimUsername` still reads as the old
  handle on both backends.~~ **Retracted in round 17.** The pin compared the held object's
  handle to the sign-in result's handle — two references that, if both were live, move
  together and satisfy the equality. A test-integrity seat walked a facade that stripped the
  hash but forwarded `username` to the store row, and both pins stayed green. The property is
  now pinned against a string captured before the rename, which a rename cannot revise.
- **`snapshot()` is off `AppContract`.** The interface said every backend can dump the whole
  store; Postgres answered by throwing `UnsupportedError`, and there was a pin asserting it
  throws — a pin on the interface lying rather than on a backend refusing. Dumping is an
  in-memory affordance, so it moved to `MemorySnapshot`, which `MultiplayerApp` implements
  and `PgApp` does not. The pin now asserts the method is absent there.
- **Revoking a join link twice records one death.** Memory overwrote `revokedAt` on every
  call, Postgres updates only while it is null, so the same two calls left the backends
  disagreeing about when the link stopped working. Memory now writes it once.
- **A transfer retires the refresh rows it orphans on both backends.** Postgres has stamped
  `consumed_at` since round 15; memory only revoked the parent session, so both refused the
  old token but only one could say afterwards when it stopped counting. The in-memory
  transfer now goes through `revokeSessionFamily`, which is the function that already knew
  this rule.
- **The three Wave-2 fields on `User` are required.** They were optional because rows
  written before this wave lack them — a fact about persisted input, not about what a reader
  may assume. `PersistedUser` and `PersistedDatabase` now carry that fact at the file
  boundary, where `hydrateUser` closes it.

### The red gate, and why the fix is a number

The seat's full Postgres run failed on one acceptance scenario timing out at 15 seconds,
and passed that file in isolation — the third independent sighting of this, and I had
attributed it in round 15 to connection pressure and capped the pools. That attribution was
incomplete. Postgres runs set `fileParallelism: false`, so the files do not compete with
each other at all. Measured on an idle container just now, the two slowest scenarios cost
4.6s and 5.0s of real work. What pushes them past 15s is that panel seats run full suites
concurrently against the one shared container, which is a property of how I run reviews, not
of the code under review.

So the ceiling moved to 45s, and the per-file hook to 60s. This does not hide a hang: a hang
is caught by `lock_timeout` at 3s and by the pool's `connectionTimeoutMillis` at 10s, both
of which fail fast with a named error far below either number. The test timeout was never
the detector; at 15s it was just a load gauge reporting red.

### Corrected in my own record

- The spec's "Known gaps" entry for `passwordHash` is struck through and marked closed in
  this round, with the reason it was wrong to defer: it was a parity break, not only a leak.
- The "in-memory returns live object references" entry leaves "Not fixed, deliberately".
- Round 15's attribution of the suite flake to connection pressure is superseded above.
  Capping the pools was harmless and probably still right; it was not the cause.

### Re-validation

- Full Postgres suite on two fresh databases (`mp_r16c`, `mp_r16d`): **231/231**, 26 files,
  82s and 83s. No timeouts.
- In-memory: 126 passed, 105 PG-only skipped. `test:unit`, web tests, web build, edge tests,
  `typecheck`, `lint`, `format:check` and `git diff --check` all clean.
- Mutation probes: three, three killed — the strip reverted to returning the row, the join
  link's `??=` back to `=`, the transfer back to revoking the session without its refresh
  rows. ~~A fourth kill was not a probe: the strip pin caught the three live Postgres leaks
  before I had fixed them.~~ **Retracted in round 17.** A test-integrity seat put the leaks
  back on the two Postgres completion sites and ran the strip pin, the copy pin, the whole
  OAuth file and the magic-link cases: 18 passed, 0 failed. The pin never walked completion,
  so it cannot have caught anything there. What it does catch is `signIn` re-attaching the
  hash, which the seat confirmed separately. The three leaks were real and are fixed; the
  credit for finding them belongs to reading the code, not to the pin.

## Round 17 — opened, not finished

**Round-16 panel, complete: 2 GO / 3 NO-GO.** Concurrency and privileges passed; correctness,
flows and test integrity refused. The three refusals are two defects — `refreshSession`
returning the stored row, and the two round-16 pins not holding the properties they named —
and both are the same shape: a fix applied by pattern, then defended by a pin written to match
the fix instead of the claim. Correctness and flows found the first independently, by reading
and by walking the flows. Test integrity found the second the only way it could be found, by
breaking the code and watching the suite stay green.

The remaining four round-15 seats delivered in full after round 16 shipped: three GO, and
between them a set of findings round 16 did not touch. Two are errors in this document,
already struck above. The rest are code, and this section records the scope before the work,
because the toolchain that runs the suite stopped responding mid-round and I will not land
transaction-shaped changes I cannot execute.

### Corrected in my own record (done)

- **"Eight mutants, eight killed" was seven.** Struck in the round-15 re-validation above,
  with the reasoning about why the eighth cannot die.
- **"Seven weak pins tightened" listed six.** Struck.
- **The round-15 flake attribution is wrong about the mechanism**, and the comments in
  `harness.ts`, `pool.ts`, `auth.pg.test.ts` and the spec residual repeated it as fact.
  `fileParallelism: !pg` has been set since Wave 1, so a Postgres run is sequential and
  files cannot exhaust connections between them. All four now say what is true. I reached
  this in round 16 by measuring; a test-integrity seat reached it independently by reading
  the config. That it took two of us to catch a sentence I wrote twice is the point.

### Applied, not yet re-run (round-16 panel, correctness seat)

The first seat on the round-16 tree came back NO-GO on a defect round 16 introduced and
round 16's own pin missed.

- **BLOCKER: `refreshSession` returned the in-memory `StoredUser`.** Round 16 took
  `passwordHash` off the contract `User` and routed every return through `publicUser`, which
  strips the field and copies the row. Every return except this one: refresh handed back the
  live stored row, so the in-memory backend published a scrypt hash in an authentication
  response and let a caller's already-returned user change its username underneath them,
  while Postgres did neither. Both round-16 claims were therefore false, and false in the
  one direction that matters — the leak was on the side I had asserted was clean. Fixed at
  `app-methods.ts:817`.

  Worth naming how it survived: I applied round 16 with a string replacement matching the
  `{ token, refreshToken, user, isNewUser }` shape the completions return, and refresh
  returns a three-field object on one line. The pin I wrote to defend the general claim
  checked three methods. A pin that samples cannot catch the case its author forgot; both
  pins now enumerate every path that hands back a user — signup, sign-in, sessionUser,
  refresh, provider completion, magic-link completion and the username claim — and the
  copy pin rotates first so refresh's object has to age like the rest.

### Both round-16 pins were toothless, and the test-integrity seat proved it by mutation

The two pins above are the ones round 16 offered as evidence for its two headline claims, and
neither held the property it named. This is the same failure as the `refreshSession` miss, one
level up: I wrote the fix, then wrote a pin shaped like the fix rather than shaped like the
claim.

- **The copy pin compared two live references.** `held.username` against
  `signedIn.user.username`: if both are live rows they move together and the equality passes.
  The seat built a facade that stripped `passwordHash` but forwarded `username` to the store
  through a getter — a value that is not a copy by any reading — and both pins stayed green.
  Fixed by capturing the handle as a string before the rename and asserting every
  previously-returned object still reads it, and that none of them reads the new one.
- **Neither pin walked a first-time completion.** The seat reverted both Postgres completion
  sites to spreading the created row with its hash and ran the strip pin, the copy pin, the
  OAuth file and the magic-link cases: 18 green. Since the copy pin already signs a first-time
  magic-link user in, the completion result is now checked there, where the account is born.
- On Postgres the copy pin was doubly inert: `mapUser` and `sessionUser` build a fresh object
  per query, so a held handle cannot change there whatever `publicUser` does. The pin only
  ever had teeth against the in-memory backend, which is the one that had the defect — worth
  knowing when reading it as a parity pin.

Also from that seat, and fixed: `hydrateUser`'s third default was unpinned, and it is the one
that goes the other way. A pre-wave row has a chosen handle, so `usernameClaimedAt` defaults to
`createdAt`; defaulting it to null would push every existing account back through onboarding.
`persist.test.ts` now observes it. And `settles a concurrent verification and magic-link click
on one whole outcome` was renamed: `expect(verification.status).toBe('fulfilled')` makes the
transfer-first arm unreachable, so the title promised a race covered in both directions when
the test checks one ordering thoroughly.
- **MINOR, same seat: the timeout rationale claimed coverage those settings do not give.**
  `lock_timeout` bounds a blocked statement and `connectionTimeoutMillis` bounds a pool
  checkout; neither bounds slow non-locking SQL or a promise that never settles, so calling
  them "what detects a hang" was wrong. The comment in `vitest.config.ts` now says what each
  one bounds and admits the rest surfaces only as a long test.

Neither has been through a suite run. The one-line strip is the same call the seven sibling
returns already make; the pin extensions use call shapes already exercised in this file. That
is an argument for low risk, not evidence, and the round-17 validation below covers both.

The flows seat found the same refresh defect independently, by walking signup and rotation on
both backends rather than by reading the diff, and its table of the divergence matches the
correctness seat's line for line. Two seats reaching one defect by different routes is the
panel working; my missing it twice — once writing the fix, once writing the pin that was
supposed to prove the fix general — is the part worth keeping in the record.

### Queued (not applied — needs a working test run)

- **MAJOR, from the concurrency seat: OAuth links the provider identity after its
  transaction commits.** Revoking EXECUTE on `oauth_link_identity` leaves the state spent,
  the account created, a live session issued, no identity row, and a raw driver `42501`
  reaching the caller with no tokens. For an account on a synthetic placeholder address that
  is the unrecoverable identity split this wave exists to prevent. `markEmailVerified` sits
  on the same post-commit path. Fix: both move inside the create/issue transaction, with the
  link's unique-violation heal wrapped in a savepoint so it can still read after the
  violation. Rolling back to a spent state costs one more click on GitHub.
- **MINOR, same seat: `createLocalUser` grants after its insert commits.** Lock
  `entitlement_grants` and signup returns `CONFLICT` with the account already created — the
  caller retries and is told the address is taken. Nothing heals it, because password
  sign-in never re-grants. Fix: non-fatal like the completions, plus the same idempotent
  heal on sign-in so it converges. (A flows seat noted the free tier's quota default hides
  the missing grant today, which is luck, not a design.)
- **NIT, same seat: `issueSessionTx` defaults `decidedAt` to the issue clock.** Every current
  caller passes a start-of-request timestamp, so the transfer fence holds; a future caller
  that omits it would walk past the fence with a post-wait clock. Make the parameter
  required.
- **MINOR: contention mapping covers `55P03`/`40001`/`40P01` only.** `25P03` (an
  idle-in-transaction kill) is the same retryable class and escapes as a raw code. `42501`
  should stay loud, and with the link moved inside the transaction it no longer reaches a
  caller who is nonetheless signed in.
- **NIT, from the privileges seat: `audit_log` carries UPDATE and DELETE grants for
  `app_user` with no policy for either.** Migration `0025` revokes them, written but not yet
  run. Same inert shape 0024 removed from the two membership tables.
- **MINOR, round-16 privileges seat: `invites` still carries the shape 0024 removed
  elsewhere.** A MEMBER can `DELETE` another member's invite, reproduced. Revoking needs a
  check that revocation is an UPDATE of `revoked_at` everywhere, so it is queued rather than
  folded into 0025 blind.
- **MINOR, same seat: a join link's `token_hash` is member-writable.** `project_join_links`
  grants table-level INSERT/UPDATE to `app_user` behind an `is_project_member` policy, so any
  member can mint a link with a hash they chose or rewrite an existing one. `join_project_by_link`
  still refuses PRIVATE, and the invite cap is app-side, so this is not an access hole today —
  it is a capability secret a member can choose. Treating it like `invites` (DEFINER mints,
  `GRANT UPDATE (revoked_at)` only) is the fix.
- **MINOR, same seat: `issue_session` EXECUTE for `app_user` is unused.** Every caller is on
  the service pool; refresh rotation writes its rows directly. Revoking is right, and it
  costs five pins: all of them call the function through `withActor(harness.app.pool, …)` to
  observe the actor rule, the transfer fence, the NULL `decided_at` refusal and the
  hard-wired trusted columns. Those move to the service pool in the same change, which is
  why it is not in 0025.
- **MINOR, same seat: the trigger stopped clearing proof on a non-`app_user` address
  change, and `adopt_user_email`'s comment still says it clears "for every role,
  deliberately."** 0019 cleared for every role; 0022/0024 folded the clear into the
  `app_user` branch. So the comment is false, and adopt's two-statement dance is now cargo.
  Restoring the all-role clear makes the comment true and keeps a future edit-address DEFINER
  from carrying proof across mailboxes; adopt already writes address and proof separately, so
  it survives the restore.

- **MINOR, round-16 concurrency seat: `join_project_by_link` reads the link without locking
  it, so a revoke can lose to an in-flight join.** The seat added a sleep to a local copy of
  the function between the live read and the insert, started a join, revoked the link, and got
  both a membership row and a `revoked_at`. `acceptInvite` already does this correctly —
  membership insert and a conditional update in one transaction, loser rolls back — so the fix
  is to match it: `SELECT … FOR UPDATE` on the link, re-check `revoked_at`, then insert.
- **NIT, from the test-integrity seat: the transfer race pin still swallows.** `signIn`'s
  `.catch(() => null)` with `if (!attempt) continue` means a `signIn` failing for entirely the
  wrong reason leaves the pin green. The Postgres twin is strict about it, so the contract-level
  version should at least assert the rejection code it tolerates.

- **MINOR, round-16 flows seat: `joinCommunity` on a private project is an existence
  oracle.** An outsider gets `FORBIDDEN` / "Private projects require an invitation" for a
  real private id and `NOT_FOUND` for a missing one, while `requestToJoin` answers `NOT_FOUND`
  to both. The web layer collapses all three codes to a 404, so this only bites if that
  mapping is missed — but the sibling call already gets it right at the contract.
- **NIT, same seat: a recovered owner wears the parked handle in public.** Transfer scrubs
  `displayName` / `bio` to the squatted handle, and `claimUsername` writes only the handle and
  its timestamp, so after recovery the profile still reads `desirable` with no profile editor
  in this wave.
- **From the test-integrity seat: the two-tabs pin goes mute if anyone maps `23505` to
  `CONFLICT`**, because "not a raw unique violation" is the whole assertion. It should also
  assert the loser is a returning user. And `leaves no live credential behind after a
  transfer` overclaims: the refresh call it makes dies on the revoked parent session, so
  only the `consumed_at` assertion is load-bearing. Retitle to what it observes.

### Reversed: `lookup_join_request_by_id` is guarded after all

I declined this last round, and the decline was wrong. My reasoning was that guarding the
DEFINER with `is_project_admin` would lock out `ORG_ADMIN` and `ORG_OWNER`, who hold
`project.manage_roles` through org roles without being project members. The premise about
the roles is true — `is_project_admin` reads `project_members` only — but it was reasoning
about the wrong statement. `join_requests_update` already carries the same predicate, so an
org admin who is not a project member cannot decide a request today: the UPDATE matches zero
rows and `decideJoinRequest` raises `NOT_FOUND`. The guard cannot cost anyone an outcome
they can currently reach.

Two seats had to point at this before I checked, and what settled it was reading
`join_requests_update` — four lines below the SELECT policy I had already read. I declined
on a recollection of the role model and never asked what the write path did with it. The
guard is in migration `0025`, unrun, using the SELECT policy's own predicate plus an
`app_service` arm.

What remains true from the original note is smaller and separate: the app authorizes an org
admin that RLS then refuses. Capability and policy disagree, silently, in the direction of
denial. That belongs to Wave 3's authorization cleanup, and it is now recorded as a
disagreement rather than as a reason to leave a DEFINER open.

### Round-17 recovery validation — automated-green, findings still open

Validation resumed on 2026-08-23 without changing the Wave-2 source candidate. The primary
repository remained on `main` at HEAD `d9299a946ec243cf2de1f1c2c103e05a2f72ab40`, with the
same tracked dirty diff and untracked inventory before and after the run.

- The focused in-memory Round-17 gate passed **41/41**.
- The full in-memory server gate passed **126**, with **105** Postgres-only tests skipped.
- A focused fresh-Postgres run migrated through `0025` and passed **78/78**.
- Two separate fresh-Postgres full runs migrated through `0025` and each passed **26 files /
  231 tests**, in **92.34s** and **92.35s**.
- Unit packages, lint, format, web tests **24/24**, the web production build, edge tests
  **45/45**, and the final sequential typecheck **18/18** all passed. An initial root
  typecheck overlapped the following build and transiently lost `.next/types`; the sequential
  rerun passed, so that red result is a harness-concurrency artifact, not a source failure.

This evidence validates the applied refresh/public-copy/hydration/completion corrections and
the current migration sequence. It does **not** close Round 17. Source inspection reconfirmed
that the queued OAuth transaction atomicity, local entitlement healing, `25P03` mapping,
grants/DEFINER hardening, proof-clearing, join-link revoke race, private-project existence
oracle, and test-integrity findings above remain unapplied. Wave 2 remains incomplete.
