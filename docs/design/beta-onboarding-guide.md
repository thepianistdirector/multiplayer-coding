# Beta onboarding: auth screens and public guide (handoff)

Author: Fable 5.1 High (auth UI, onboarding and public guide owner). Date: 2026-09-05. Status: source frozen; NOT built, typechecked, linted, tested or rendered by the author. Root integrates, runs the checks below and arranges the independent review. No backend, auth logic, dependency, shared style, landing or workspace file was changed.

Authority: the Tanduna Fable design skill (High), `.codex/workflow/tanduna-visual-reset/DESIGN-REFERENCE-PACK.md` (Linear), `docs/product/2026-09-05-public-crowdfunding-direction.md`, `docs/product/task-work-brief.md`, `docs/product/2026-09-04-capacity-direction.md` (poll weights), the confirmed voting decision (maintainer-confirmed contributions may add weight under published weights and caps; pledges never do), and the auth seam supplied by root for the Supabase backend owner.

## Files

| Path | Kind | What it is |
| --- | --- | --- |
| `apps/web/app/auth/sign-in/page.tsx` | route, replaced | Mode-aware sign-in. Reads `AUTH_MODE`; passes seeded review accounts to the form only in local mode. Signed-in visitors see a "Signed in as" panel instead of the form. |
| `apps/web/app/auth/sign-up/page.tsx` | new route | Account creation in `supabase` mode; an explanatory panel (no form) in local mode. |
| `apps/web/app/auth/recover/page.tsx` | new route | Password recovery request in `supabase` mode; explanatory panel in local mode. |
| `apps/web/app/auth/callback/page.tsx` | new route | Landing for the GitHub provider and email confirmation/recovery links. `robots: noindex`. |
| `apps/web/app/auth/onboarding/page.tsx` | new route | First steps after sign-in (the seam's 303 target). Reads `currentActor` and `listActorProjects`; writes nothing. Signed-out visitors get a sign-in prompt. |
| `apps/web/components/tanduna/AuthContract.tsx` | new | Endpoint constants, outcome vocabulary, `readAuthResponse`, `postAuth`, `readCallbackParams`, light client checks, error wording. |
| `apps/web/components/tanduna/AuthShell.tsx` + `AuthShell.module.css` | new | Account-screen chrome (mark, centered 360px column, footer) and `readAuthMode()`. |
| `apps/web/components/tanduna/AuthFields.tsx` + `AuthForms.module.css` | new client | Labelled text/password fields with hint and error wiring, focusable notices, full-width submit with pending announcement, provider anchor, divider, links, outcome panel, retry countdown, focus hook, demo-account styles. |
| `apps/web/components/tanduna/AuthSignInForm.tsx` | new client | Email/password sign-in on the existing endpoint; GitHub entry and create/reset links in `supabase` mode; one-click review accounts in local mode. |
| `apps/web/components/tanduna/AuthSignUpForm.tsx` | new client | Sign-up with confirmation-required state. |
| `apps/web/components/tanduna/AuthRecoverForm.tsx` | new client | Recovery request with neutral accepted state. |
| `apps/web/components/tanduna/AuthCallback.tsx` | new client | Reads the link, clears it from the address bar, posts tokens, shows expired/failed/unsupported/empty states. |
| `apps/web/components/tanduna/AuthOnboarding.tsx` + `AuthOnboarding.module.css` | new | First-steps content: three real starting points, ready-now versus upcoming, way into the workspace. |
| `apps/web/app/guide/page.tsx` | new route | Guide overview. |
| `apps/web/app/guide/[section]/page.tsx` | new route | One of five sections; unknown slugs 404 through `notFound()`. |
| `apps/web/components/tanduna/GuideContent.tsx` | new | All guide copy as data: five sections with needs, steps, actions, limits; glossary; ready/upcoming lists. |
| `apps/web/components/tanduna/GuideLayout.tsx` | new | `GuideFrame`: `SiteFrame` plus a 220px section list (scrolling chips below 1024px) and one reading column. |
| `apps/web/components/tanduna/GuideIndex.tsx` | new | Overview: what Tanduna is, five path cards with first action, what works today, glossary. |
| `apps/web/components/tanduna/GuideSection.tsx` | new | Section renderer: breadcrumb, needs, numbered steps, extras, limits, previous/next. Includes the upcoming creator-plans table. |
| `apps/web/components/tanduna/GuideVotingExample.tsx` | new | Two labelled illustrations of ballot weight (equal, and a published capped policy with the contribution row marked upcoming). |
| `apps/web/components/tanduna/GuideMcpSetup.tsx` | new | "MCP connection setup" block with every value Pending until root verifies. |
| `apps/web/components/tanduna/Guide.module.css` | new | Guide styles. |
| `docs/design/beta-onboarding-guide.md` | this file | |

Read but untouched: `Frame.tsx`, `NavLink.tsx`, `Icon.tsx`, `Mark.tsx`, `Tag.tsx`, `labels.ts`, `globals.css`, `lib/actor.ts`, `lib/session.ts`, `lib/sign-in.ts`, `lib/scoped.ts`, the existing sign-in API route, every page outside `app/auth` and `app/guide`.

## Interaction contracts the screens depend on

Every path lives once, in `AUTH_ENDPOINTS` (`AuthContract.tsx`). Because they are referenced through that constant rather than literal `href`/`action` strings, the route-inventory test does not see them; root must confirm each route exists before the screens go live.

| Screen | Request | Handled answers |
| --- | --- | --- |
| Sign in | `POST /api/v1/auth/sign-in` JSON `{email, password}` (no-JS fallback posts the same fields as a form) | Redirect followed by `fetch` → full navigation to the same-origin final URL (the seam's 303 to `/auth/onboarding` or `/app`); 2xx JSON with `next`/`location`/`redirectTo` → navigate there, else `/app`; 401 or code `UNAUTHORIZED` → wrong credentials; 429 (+`Retry-After`) → countdown, submit disabled until it ends; 403 → refused; 404/405/501 → "not available on this server"; 400/422 → server message if ≤200 chars; 5xx → server error; network failure → transport error. Both fields are kept on every failure. |
| Sign up | `POST /api/v1/auth/sign-up` JSON `{email, password}` | 202 (any body) or 2xx with `status: "confirmation_required"` → "Check your email" panel; 202 with `status: "authenticated"` or redirect/2xx with a next path → navigate; 409 or code `CONFLICT` → account exists with sign-in/reset links; otherwise as sign-in. Password is cleared only after the confirmation panel is shown. |
| Recover | `POST /api/v1/auth/recover` JSON `{email}` | Any 2xx → neutral "Check your email" panel (wording is the same whether or not an account exists); errors as above. |
| GitHub | `GET /api/v1/auth/github` as a plain anchor | The browser leaves the site. Nothing is fetched. |
| Callback | Reads fragment and query: `access_token`, `type`, `error`, `error_code`, `error_description`, `code`. Sign-up confirmation or GitHub: `POST /api/v1/auth/callback` JSON `{accessToken}` at once. `type=recovery`: the new-password form first, then `POST` JSON `{accessToken, newPassword}` on submit only. | `200 {status:'signed_in', redirectTo}` or a redirect → navigate (`redirectTo`, same-origin final URL, or `/app`); error → failure notice with GitHub retry, email sign-in and create-account links (recovery form: keeps both fields, links to a new recovery request on 401/403). `error*` in the link → "expired or already used" (when the text says expired/invalid/used) or a provider-error panel. `code` only → "cannot be completed here yet" panel; nothing is posted. Nothing in the link → "Nothing to complete". Tokens and codes are removed from the URL with `history.replaceState` before any request. |
| Onboarding | `POST /api/v1/auth/onboarding` JSON `{username}` (trimmed, lowercased) | `200 {status:'ready', redirectTo}` → full navigation to `/auth/onboarding`, which now renders the orientation from the saved account; 409 or `CONFLICT` → taken/reserved notice, entry kept; 400/422 → server message or the rule with the example `maria_ortiz`; network failure → unknown-outcome notice with a reload link. |

The forms never claim success: only a followed redirect, an explicit next path or an explicit acceptance status changes the screen, and success always leaves the page through a full navigation so server components read the new session cookie.

## Mode behaviour

`readAuthMode()` mirrors `packages/config`: `AUTH_MODE=supabase` → `supabase`; anything else → `local`.

| Screen | `local` | `supabase` |
| --- | --- | --- |
| Sign in | Email/password on the existing endpoint. A "Local review mode" block lists the seven seeded accounts with roles; picking one fills both fields and moves focus to Continue. The shared password is shown in that block only. No GitHub entry, no create/reset links. | Email/password, "Forgot your password?", "Create an account", divider, "Continue with GitHub", one line saying GitHub sign-in never asks for provider keys or browser cookies. No seeded account, email or password appears anywhere. |
| Sign up, Recover | Explanatory panel only: local server, seeded accounts, no email sent; link back to sign in. | Full form. |
| Callback, Onboarding | Same in both modes. | |

## States implemented

- Field validation before any request: empty or malformed email, empty password; focus moves to the first invalid field; errors clear as the person types.
- Submitting: submit disabled, label changes, `role="status"` announces once, `aria-busy` on the form, an in-flight guard blocks double submission.
- Failure: `role="alert"` notice takes focus; wording per code; entries kept; rate limit shows a live countdown and re-enables the button at zero.
- Accepted: `role="status"` panel takes focus; "Use a different email" returns to the form with the email kept; "Back to sign in".
- Callback: reading → working → navigate, or one of four explained stops with next actions.
- Already signed in: sign-in and sign-up pages show who is signed in and two links rather than a form.
- Onboarding: signed out → sign-in prompt; signed in → welcome with username and project count from real reads.

## Guide

Five sections at `/guide/{slug}`: `support-a-project`, `start-a-project`, `work-with-your-agent`, `how-voting-works`, `connect-through-mcp`. Every action links to an existing route: `/explore`, `/auth/sign-up`, `/app/projects/new`, `/app/runners`, `/guide/...`. Steps that describe planned behaviour carry an Upcoming tag and say what does not work yet: pledging capacity, automatic dispatch, MCP settings, contribution-weighted votes, creator plans.

Voting is described as implemented: base 1, capped role and time additions, total cap, roster frozen at opening, one replaceable ballot, maintainer records the decision. The confirmed decision on contributions is stated as decided-but-not-counted ("Contributed capacity: not counted" today), pledges never count. The two examples use made-up names and a made-up policy, are labelled Illustration on the section and each block, and point to Explore for real polls. No project is shown as the reader's own.

MCP: the section explains what the connection will do (act as you, limited to your roles, read plans and briefs), what you can do now (account, join), and holds a "MCP connection setup" block whose rows (server address, sign-in, tools, Codex, Claude Code) all read Pending with "Last verified: not yet". No command, address or tool name is published. To publish verified settings, set `value` on the rows in `GuideMcpSetup.tsx`; nothing else changes.

## Assumptions and honest gaps for root (round 1, superseded where round 2 says so)

1. **Callback body.** Resolved in round 2: the final contract is `{accessToken, newPassword?}`; `refreshToken` is no longer read or sent. The PKCE `?code=` stop remains, truthfully, because the configured server authorization is the implicit fragment.
2. **Redirect target after success.** Followed redirects are trusted only when same-origin; a JSON `redirectTo` is used when it is a relative path; anything else falls back to `/app`.
3. **Recovery completion.** Resolved in round 2: a recovery link now shows a new-password form before anything is posted.
4. **Resend confirmation.** No resend endpoint exists; the confirmation panel says to check spam or go back and submit again. Whether re-submitting sends a new email is the backend's behaviour.
5. **Error body shape.** `{error: {code, message}}` (the existing sign-in route) and `{code, message}` are both read. Only 400/422 messages ≤200 characters are shown verbatim; other codes use product wording.
6. **Route scanner.** `AUTH_ENDPOINTS` paths are not literal `href`/`action` strings, so `tests/nav-routes.test.ts` does not see them. Root's integrated primary has the routes; this sanitized workspace does not, so the author could not point the scanner at them.
7. **Sign-in page imports `DEMO_PASSWORD`** from `@multiplayer/server` for the local block only; the value is rendered solely when `mode === 'local'`.
8. **No `?next=`** handling: the server decides where a sign-in lands, per the contract.
9. **Onboarding.** Resolved in round 2: a username claim form on the onboarding endpoint, then the orientation.
10. **MCP.** Resolved in round 2: the beta setup is published with the endpoint, helper, commands and tool scope; runtime confirmation of the integrated endpoint stays with root.

## Round 2: final backend contract applied (2026-09-05, Fable 5.1 High)

Changed paths:

| Path | Change |
| --- | --- |
| `components/tanduna/AuthContract.tsx` | Final contract in the header. New endpoint `onboarding`; new flow `onboarding`; new error code `username_taken` (409 or `CONFLICT` on that flow). `readAuthResponse` honours `status: 'signed_in' | 'ready'` with `redirectTo`, `recovery_requested`, `confirmation_required`. `CallbackParams.tokens` no longer carries `refreshToken`. Added `passwordConfirmProblem`, `USERNAME_PATTERN` (mirror of the domain rule `/^[a-z][a-z0-9_]{2,23}$/`), `USERNAME_EXAMPLE` (`maria_ortiz`), `normalizeUsernameInput`, `usernameProblem` with a hyphen-specific message. |
| `components/tanduna/AuthNewPasswordForm.tsx` | New client form for `type=recovery`: new password plus confirmation, client match check, then one `POST callback {accessToken, newPassword}`; entries kept on failure; expired-link hint links to `/auth/recover`. |
| `components/tanduna/AuthCallback.tsx` | Posts `{accessToken}` only, automatically, for GitHub and sign-up confirmation. For `type=recovery` it holds the token in memory and renders the new-password form; nothing is posted until the person submits. Code-exchange stop reworded to say the server uses tokens in the link. |
| `components/tanduna/AuthUsernameForm.tsx` | New client form: username prefilled with the provisional name when it already satisfies the rule, live `tanduna.com/u/{name}` preview, `POST onboarding {username}` with the normalised value; on `ready` a full navigation reloads `/auth/onboarding` so the orientation renders from the saved account; 409 keeps the entry and asks for another; transport failure offers "Reload this page" to check whether it saved. |
| `app/auth/onboarding/page.tsx` | Branches on `user.usernameClaimedAt === null`: username form inside `AuthShell`; otherwise the orientation as before. Signed-out visitors still get the sign-in prompt. |
| `app/auth/sign-in/page.tsx`, `app/auth/sign-up/page.tsx` | The signed-in panels send an account without a claimed username to "Choose a username" instead of the home. |
| `app/auth/callback/page.tsx` | Title "Finishing sign-in"; lede names the three link kinds. |
| `components/tanduna/AuthOnboarding.tsx` + module | Status list now has "Beta and upcoming" with the MCP helper (linked to the guide), the GitHub App installation, and the GitHub identity note. |
| `components/tanduna/AuthForms.module.css` | `.preview` for the username preview. |
| `components/tanduna/GuideContent.tsx` | MCP section rewritten as beta (email/password account, Node and Codex, run the helper, tools as yourself, OAuth login upcoming; limits name the excluded areas). `GITHUB_IDENTITY_NOTE` added to support, agent-work and voting sections; start-a-project gains an upcoming "Connect the repository to Tanduna" step. `PREPARED_PROJECTS` (four real repositories, `AGPL-3.0-only`) as a new `prepared-projects` extra on support-a-project. `GUIDE_STATUS.beta` added; glossary gains "Repository connection" and "MCP". `GuideStep.beta` flag. |
| `components/tanduna/GuideMcpSetup.tsx` | Real values: endpoint `https://tanduna.com/api/mcp`, helper `https://tanduna.com/downloads/tanduna-mcp-codex-login.mjs`, the two commands in a focusable `pre`, what the helper does and never does, the 15 tools in four groups, the seven excluded areas, a status line saying integrated runtime confirmation is pending. Exports the two URLs as constants for root to falsify. |
| `components/tanduna/GuideSection.tsx` | Renders the Beta tag and the prepared-projects block (Tanduna plan link plus external repository link with `rel="noreferrer"`). |
| `components/tanduna/GuideIndex.tsx`, `Guide.module.css` | Three-column status (ready, beta, upcoming) collapsing to two, then one; styles for commands, tool groups, repository rows, sub-headings. |

Decisions to know about:

- **Onboarding destination.** The server answers `redirectTo: '/app'` on `ready`. The form deliberately reloads `/auth/onboarding` instead, so the orientation is shown once from the saved account; its primary action goes to `/app`. If root prefers the server's path literally, change `ORIENTATION_PATH` handling in `AuthUsernameForm.tsx`.
- **Recovery never posts without input.** `newPassword` leaves the browser only from the recovery form's submit. A recovery link that the person abandons posts nothing.
- **MCP claims.** The guide calls the connection beta, states that implementation and tests exist, and that runtime confirmation of the integrated endpoint by the maintainers is pending. It does not say the endpoint is live. Commands and URLs are exactly those supplied; root falsifies the links.
- **Four repositories.** Presented as public `AGPL-3.0-only` repositories holding plan documents, with no product, funding, execution or source code. The guide does not say the platform has recorded the crowdfunding confirmation; it points to each project's Tanduna page for that.

Exact auth states requiring root verification (supabase mode unless noted):

1. **Sign in, JSON path**: valid credentials → `200 {status:'signed_in', redirectTo}` → browser navigates to `redirectTo` (`/auth/onboarding` for a new account, `/app` otherwise). Local mode: form POST without JavaScript still lands on `/app` through the 303.
2. **Sign up**: `202 {status:'confirmation_required'}` → "Check your email" panel focused, email echoed, password cleared. A `signed_in` answer → navigation to its `redirectTo`. 409 → account-exists notice.
3. **Recover**: `202 {status:'recovery_requested'}` → neutral panel.
4. **Callback, sign-up confirmation or GitHub**: `#access_token=…` (no `type=recovery`) → "Completing sign-in…" then one `POST /api/v1/auth/callback {accessToken}` and navigation to `redirectTo`. Fragment removed before the request.
5. **Callback, recovery**: `#access_token=…&type=recovery` → no request; "Choose a new password" form with two fields; mismatch or empty → inline errors and no request; submit → one `POST {accessToken, newPassword}` → navigation; 401/403 → notice with "Request a new one"; other errors keep both fields.
6. **Callback, expired**: `#error=access_denied&error_code=otp_expired&error_description=…` → expired panel, no request. `?code=…` → unsupported panel, no request. Bare URL → "Nothing to complete".
7. **Onboarding, new account** (`usernameClaimedAt` null): username form prefilled only when the provisional name passes the rule; `Maria-Ortiz` → hyphen message; `9abc` → start-with-a-letter; `ab` → at least 3; valid → `POST /api/v1/auth/onboarding {username}` → `200 {status:'ready'}` → reload shows the orientation with `@username` and the project count. 409 → "not available" notice, entry kept, retry works. Reserved names (for example `admin`) surface as the server's conflict or input message, not a client guess.
8. **Onboarding, claimed account**: orientation directly. Signed out → sign-in prompt.
9. **Signed-in visits** to `/auth/sign-in` and `/auth/sign-up` with an unclaimed username → "Choose a username" primary action; with a claimed one → "Open your home".
10. **Guide**: `/guide/connect-through-mcp` shows the Beta tag on the helper step, the setup block with the endpoint, helper URL, the two commands, 15 tools in four groups, the excluded areas and the pending-confirmation status line; no other command or address anywhere. `/guide/support-a-project` lists the four projects with working Tanduna links and GitHub links. `/guide` shows three status columns at 1280, two at 900, one at 390. The word "live" does not appear in the guide.

## Round 3: error-state copy corrections (critic findings)

Changed paths: `components/tanduna/AuthContract.tsx`, `AuthNewPasswordForm.tsx`, `AuthCallback.tsx`, `AuthSignUpForm.tsx`, `AuthUsernameForm.tsx`, `AuthRecoverForm.tsx`, `AuthSignInForm.tsx`, this file. No layout, route, endpoint or request body changed.

What was wrong: every 401 read as "wrong email and password", and lost or internal failures were headed as if nothing had been written ("The password was not changed", "The account was not created", "The username was not saved"). The server saves a new password before it finishes the sign-in, so a lost answer proves nothing about the password; the same holds for account creation and the username claim.

What changed:

- **401 by flow.** `sign_in` → wrong pair. `callback` and the new `recovery` flow → `invalid_link` (expired, used or not issued here). `onboarding` → `session_expired`. Other flows → refused.
- **Uncertain outcomes** (`transport`, `server_error`, `unexpected`, via `isUncertainOutcome`) are headed "did not finish" and their wording names how to find out, per flow: recovery → try signing in with the new password, then request another link; sign-up → check email, then try again and an existing account will be reported; onboarding → reload this page; callback → open your home, else start from sign-in; recover request → wait for the email, then request again.
- **Recovery form** withdraws itself after an uncertain outcome, a rejected link or an unavailable server, so the typed password is never re-sent by habit; it then offers "Sign in with the new password" (uncertain) or "Request another reset link" (rejected link). Definite, correctable failures (rejected password, rate limit, refused) keep the form and both fields. Headings: "The password change did not finish." / "This recovery link is no longer valid." / "That password was not accepted." / "Too many attempts."
- **Callback failure** distinguishes "This sign-in link is no longer valid." (definite: GitHub again, email sign-in, create account again) from "The sign-in did not finish." (uncertain: Open your home first, then email sign-in or GitHub again).
- **Sign-up**: "Account creation did not finish." for uncertain results; "This email already has an account." for 409; "The account was not created." only for definite rejections.
- **Username**: "Saving the username did not finish." with the reload link for uncertain results; "Your sign-in has ended." with a sign-in link for 401; conflict and rule failures unchanged.
- **Recover request**: "The request did not finish." versus "The request was not sent."; email kept in both.
- **Sign-in**: "Those details did not match." for 401; other headings unchanged.

Root checks for this round: force each of 401, 429, 400, 500 and a dropped connection on the recovery submit and confirm the heading, the presence or absence of the form, and that no second POST is made from the withdrawn state; force 401 and a dropped connection on a GitHub callback and confirm the two different headings and first actions; force a dropped connection on sign-up and on the username claim and confirm the "did not finish" headings with entries kept.

## Round 4: final R2 findings (recover page mode, MCP account wording)

Changed paths: `app/auth/recover/page.tsx`, `components/tanduna/GuideContent.tsx`, `GuideSection.tsx`, `Guide.module.css`, `GuideMcpSetup.tsx`, `AuthOnboarding.tsx`, this file. All files are now frozen.

1. **Recover page was prerendered.** It reads only `AUTH_MODE`, so Next emitted it statically and a local-mode build served "recovery is off" while the server ran Supabase mode. `export const dynamic = 'force-dynamic'` (the ordinary segment config) makes it render per request like the other account pages, which are dynamic through the session read. Root check: a build made with `AUTH_MODE=local`, started with `AUTH_MODE=supabase`, serves the recovery form at `/auth/recover`; the reverse serves the local-mode panel.
2. **MCP step 1 implied a GitHub account could gain a password.** No such journey exists. The step now says the beta helper needs an existing confirmed email and password account; existing email users sign in (primary action), new users create an account with email (secondary link), GitHub-only accounts keep using the web workspace (secondary link to `/app`); direct Codex OAuth sign-in is upcoming. The limits list states that the helper does not add a password to, link or upgrade a GitHub account. The same wording is in the section's needs, the setup block's Sign-in row, the guide status list and the onboarding status list. `GuideStep` gained `secondaryActions` (quiet links after the primary action); no other section uses it yet. Root check: `/guide/connect-through-mcp` step 1 shows "Sign in" as a button, then "Create an account with email" and "Web workspace, for GitHub-only accounts" as links, and nowhere suggests adding a credential to an existing account.

## Round 5: two factual corrections (frozen)

Changed paths: `components/tanduna/GuideVotingExample.tsx`, `components/tanduna/GuideContent.tsx`, this file.

1. **Equal weights were labelled as what every poll shows today.** Role and tenure additions with caps are configurable and work now, so that was false. The equal example is now tagged "Example policy" and says some real polls are equal and others weighted, each stating its own rules under "How ballots count". The weighted example gains one sentence: role and time additions are configurable today; the confirmed-contributions row is the decided future rule. The Illustration label and the Explore link are unchanged.
2. **Repository facts were described as not stored.** A task revision does store a repository ID and base commit, and the saved brief reports each repository and scope field as configured or missing. The agent-work section now tells the reader to read the recorded repository and base commit in the brief and to ask a maintainer where they are missing; the start-a-project note tells maintainers to record them on the task and, because GitHub App repository linking is not wired to the beta website, also to say in a channel where the code lives. Wave, required model and required effort remain described as not configurable yet. The GitHub-only MCP limitation and the dynamic recovery page from round 4 are untouched.

Root check: `/guide/how-voting-works` shows "Example policy" on both blocks and no "every poll" claim; `/guide/work-with-your-agent` and `/guide/start-a-project` no longer contain "not stored".

## Points to watch in typecheck and lint

- `exactOptionalPropertyTypes`: `Mark`/`Icon` `className` receive `styles.x ?? fallback`; `Link`/DOM `className` accept `string | undefined` directly. Optional component props are declared `T | undefined` where a possibly-undefined value is passed.
- `RefObject<HTMLDivElement | null>` passed where `RefObject<HTMLElement | null>` is expected (`useFocusWhen`) relies on ordinary property covariance.
- `readAuthMode` uses `NodeJS.ProcessEnv`; `@types/node` is already a dev dependency of the web app.
- `AuthCallback` runs its effect once behind a ref guard; there is no react-hooks lint plugin in the shared config.
- Plain `<a href>` for the GitHub entry and the retry buttons is intentional (the browser must leave the site). The Next html-link rule may warn as it does for the brief download.
- `tests/honesty.test.ts`: no page or lib file added here contains `mp_session` or `app.db`. `tests/server-actions.test.ts`: no `'use server'` was added.

## Root checks

1. **Build and typecheck**: `pnpm --filter @multiplayer/web typecheck`, `lint`, `build`. The author ran none.
2. **Local mode, 1280×720 and 390×844, `/auth/sign-in`**: mark, title, lede, two fields, Continue, then the dashed "Local review mode" block with seven accounts. Pick `bob@local.test`: both fields fill, focus lands on Continue, Enter signs in and lands on `/app` (existing 303). No GitHub button, no create/reset links. `/auth/sign-up` and `/auth/recover` show the explanatory panels.
3. **Local mode failure**: wrong password → red alert takes focus, "That email and password do not match…", both fields kept. Eleven quick wrong attempts → 429 → countdown label "Try again in Ns" with the button disabled, then re-enabled at zero.
4. **Local mode, no JavaScript**: sign-in form posts as a form and the existing route still lands on `/app`.
5. **Supabase mode (when routes exist)**: sign-in shows Forgot/Create links, divider, Continue with GitHub; nothing mentions `local.test` or the shared password (search the HTML). Sign-up 202 → "Check your email" panel focused, email echoed, password cleared; "Use a different email" returns with the email kept. 409 → account-exists notice with both links. Recover → neutral panel. GitHub anchor points at the provider route.
6. **Callback**: open `/auth/callback#access_token=x&refresh_token=y` → "Completing sign-in…" then the POST and navigation, or the failure notice; the fragment is gone from the address bar before the request. `#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired` → expired panel with three actions. `?code=abc` → "cannot be completed here yet" and no network request. `/auth/callback` bare → "Nothing to complete".
7. **Onboarding**: signed in → welcome with `@username` and project count; three cards; ready/upcoming lists; "Go to your home". Signed out → sign-in prompt. At 390: cards stack, status columns stack.
8. **Guide, 1280 and 390 and 320**: `/guide` shows the section list left (chips above content below 1024px), five path cards, ready/upcoming, glossary. Each `/guide/{slug}` renders breadcrumb, needs, numbered steps with Upcoming tags where declared, extras (creator plans table on start-a-project; two illustration tables on how-voting-works with the horizontal scroll at 320; Pending MCP block on connect-through-mcp), limits box, previous/next. `/guide/unknown` → ordinary 404. No horizontal document overflow at 320.
9. **Keyboard**: skip link on every auth screen and guide page; Tab order on sign-in: brand → Explore → email → Show → password → Continue → links → GitHub → demo buttons (local). Alerts and panels receive focus when they appear; every stop shows the mint ring.
10. **Copy scan** of rendered guide and auth HTML: no "live", "open now", "verified", command lines, server addresses or tool names in the MCP section; no seeded email in supabase mode; "Illustration" present on the voting examples; `Upcoming` present on pledge, dispatch, MCP settings and creator plans.
11. **Console and network**: no hydration warnings; on sign-in only the page, static assets and, on submit, one POST.
