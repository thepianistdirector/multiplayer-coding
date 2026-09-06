**QA audit — Workspace navigation and conversations**

Source: `369ccca742fd18600904cc8d40ebc78aee34c754`; detached snapshot, clean before and after review. No implementation, delegation, database changes, or production mutations.

Primary `.planning/STATE.md` at 23:13 UTC identifies R15 (`369ccca`) as the last verified production target; R16 deployment verification is pending. Browser observations below describe the actual target during review, without independently proving its deployed commit.

**Finding — P2: Conversation sign-in loses the destination**

- **Observed production reproduction:** Open `/p/commonwild/channels/chn_concept_commonwild_general` signed out, then click **Sign in** beneath the conversation. It opens `/auth/sign-in` without a return destination. The resulting page contains no Commonwild context or return link.
- **Source evidence:** `apps/web/app/p/[projectSlug]/channels/[channelId]/page.tsx:101` supplies the generic link. `apps/web/app/auth/sign-in/page.tsx:30` handles only a notice parameter; `apps/web/components/tanduna/AuthSignInForm.tsx:71` submits no destination.
- **Impact, inferred:** Someone intending to join this conversation must rediscover it after signing in. Successful production sign-in was **NOT TESTED**.
- **Proposed fix:** Preserve the originating channel through sign-in and subsequent joining.
- **Acceptance:** In an exclusive local fixture, enter through a channel’s sign-in CTA, sign in and join, and return to that same channel with its composer available.

No other concrete findings were established within this scope.

**AUTOMATED PASS — 15 selected tests**

Each command used `pnpm --filter PACKAGE exec vitest run FILE -t 'PATTERN'`:

| Package | File | Pattern | Passed |
|---|---|---|---:|
| `@multiplayer/web` | `tests/nav-routes.test.ts` | `no Link or href\|filesystem still` | 2 |
| `@multiplayer/web` | `tests/account-navigation.test.ts` | `sends workspace brand` | 1 |
| `@multiplayer/web` | `tests/home-history-recovery.test.ts` | `ordinary Home history recovery` | 3 |
| `@multiplayer/web` | `tests/followed-projects-home.test.ts` | `ordinary followed projects home` | 2 |
| `@multiplayer/web` | `tests/conversation-form.test.ts` | `blank detection\|body is read\|authoritative save\|CRLF\|lost connection\|successful results` | 6 |
| `@multiplayer/server` | `tests/message-time.test.ts` | `returns the saved message time to a channel reader` | 1 |

These cover route existence, rendered brand destinations, Home history logic, followed-project empty states, draft preservation helpers, and saved message timestamps—not full browser conversation submission.

**RUNTIME VERIFIED — bounded, read-only**

Used inline Node/Playwright scripts with a fresh anonymous Chromium context against `https://tanduna.com`.

- Landing and Explore returned 200 and displayed links to all four campaigns.
- Signed-out Home, Commonwild overview, general channel, releases, and public project page returned 200 at 1440, 390, and 320px; no document-width overflow.
- Workspace brand clicks reached `/` at all three widths.
- At 390/320px, menus opened, Escape closed them and restored focus, and switching to Motion Foundry closed the menu.
- Empty conversation/release states rendered; the 320px conversation screenshot was visually inspected.
- The viewport/navigation pass recorded no page errors or HTTP responses ≥400.

**Gaps / NOT TESTED**

Signed-in Home runtime, actual posting/retry persistence, incoming-message updates, long conversations, full keyboard/accessibility coverage, and post-login return behavior. No build, broad Auth/RLS/runner tests, provider invocation, or production record verification was performed. Owner and campaigns were untouched.