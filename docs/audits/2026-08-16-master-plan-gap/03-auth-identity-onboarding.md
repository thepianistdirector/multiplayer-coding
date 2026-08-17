# Auditor 03 — Auth / identity / onboarding / profiles

**Area:** Auth / identity / onboarding / profiles  
**Overall:** Local email/password sign-in for seeded demo users works and the session cookie survives refresh, but GitHub OAuth, magic link, onboarding, session revoke, reauth, deletion/export, and editable profiles are stubs or absent. `packages/auth` is not an auth package.

## VERIFIED_DONE

- Local demo password login for seeded users: `packages/server/src/app.ts` `signIn`, `apps/web/app/auth/sign-in/page.tsx`, `apps/web/app/api/v1/auth/sign-in/route.ts`
- HttpOnly `mp_session` cookie + lookup on later requests: `apps/web/lib/session.ts`
- Session row persisted in the file-backed DB after sign-in
- Seeded demo roster: founder / maintainer / reviewer / builder / sponsor / observer / private member / platform admin
- Shared demo password documented in UI (`password123`)
- Case-insensitive unique username constraint exists in SQL only: `supabase/migrations/0001_init.sql`
- Reserved-name helper exists (unused by any caller): `packages/domain/src/reserved-usernames.ts`
- GitHub package is App/webhook/PR mock, not a user-OAuth token store

## PARTIAL

- `AUTH_MODE` parsed as `local | supabase` but never read by sign-in, `packages/auth`, or the web app. Login is always in-memory password check.
- AUTH-05 persist: refresh works via cookie + `sessions[]`. Missing device metadata, list API, revoke, and sign-out. Cookie has no `maxAge`, `secure`, or signature. `LOCAL_SESSION_SECRET` is unused.
- AUTH-08: no open-redirect today because sign-in hardcodes `/app`. Callback does not validate `next` / `redirect`.
- PROF-01 data: `User` has `bio` and `locale` only. No avatar, skills, links, timezone, or appearance. No update API.
- Public profile is read-only name/username/owned public projects.
- SQL `profiles` is a thin identity row and has **no RLS**.
- Docs claim Phase 1 auth/profiles done.

## STUB_OR_FAKE

- `packages/auth` re-exports domain capabilities only; tests are `echo ok`
- OAuth callback placeholder: `apps/web/app/auth/callback/page.tsx`
- Onboarding is static welcome copy, no username form
- Settings pages claim persistence and do not load or mutate user data (profile, account, sessions, appearance)
- Password “hash” is `local:${password}`
- Settings copy references a “notification preferences store” that does not exist

## MISSING

- AUTH-01 GitHub OAuth adapter, routes, buttons, account linking
- AUTH-02 email magic-link adapter — `RESEND_API_KEY` unused
- AUTH-04 enforcement: reserved/valid/normalize username have zero call sites outside the domain file
- AUTH-05 device/session list + revocation + sign-out
- AUTH-06 reauthentication for sensitive ops
- AUTH-07 deleted-account workflow + export-request scaffolding
- AUTH-08 callback redirect allowlist
- PROF-01 maintain avatar, skills, links, appearance/timezone
- Auth adapter interface (`AuthAdapter` / `createAuth`)
- CSRF token on the sign-in form
- Auth tests (no `signIn` / `sessionUser` coverage in server tests)
- Route middleware / `requireUser` that actually redirects (`currentUser` returns `null`)
- Drizzle / Postgres persistence for profiles

## UNVERIFIED

- Live Supabase Auth provider config beyond `supabase/config.toml` (`[auth] enabled = true`)
- Production cookie/`secure` behavior
- Whether a future GitHub OAuth user token could leak into the App adapter — currently no OAuth token exists to misuse

## Flow gaps

- **Sign-in:** A seeded demo user can POST email/password, get `mp_session`, and see `/app`. A new user cannot register. GitHub and magic-link do not exist. `AUTH_MODE=supabase` does not change behavior. Email match is case-sensitive. No sign-out.
- **Onboarding:** Cannot complete. `/onboarding` is copy-only. Username uniqueness and reserved-name checks never run. Seed would collide if they did: username `moderator` is reserved; `private-member` fails `isValidUsername` (hyphen).
- **Session revoke:** Cannot complete. `/app/settings/sessions` does not list sessions. No revoke/sign-out API. Multiple `signIn` calls accumulate sessions.
- **Profile edit:** Cannot complete. No `updateProfile`. Public `/u/[username]` does not show or edit avatar, skills, links, timezone, or appearance.

## Gaps for plan

| Pri | Gap | Acceptance | Phase |
| --- | --- | --- | --- |
| P0 | `AUTH_MODE` is dead; no auth adapter | Local demo + supabase/OAuth/magic-link selectable | 1 / 01-02 |
| P0 | GitHub OAuth missing | User completes GitHub OAuth; user token never passed to App/runner | AUTH-01, AUTH-08 |
| P0 | Magic-link missing | Link (or local fixture) yields a real session | AUTH-02 |
| P0 | Onboarding username not implemented | Unique + reserved rejected; seed usernames valid | AUTH-04 |
| P0 | Session list + revoke + sign-out missing | Settings shows devices; revoke fails `sessionUser` | AUTH-05 |
| P0 | Callback placeholder; no redirect allowlist | Only same-origin relative paths | AUTH-08 |
| P0 | `packages/auth` is a capabilities re-export | Package owns session issue/verify, adapters, tests | 01-02 |
| P1 | No reauthentication | Delete/revoke-all/billing/export require a fresh factor | AUTH-06 |
| P1 | No delete/export scaffolding | Request export and deletion; rows/jobs exist | AUTH-07 |
| P1 | Profile fields and edit path missing | Avatar, bio, skills, links, appearance, timezone persist | PROF-01 |
| P1 | Local credentials are not real secrets | Real password hash; signed session; cookie `maxAge` | AUTH-03, AUTH-05 |
| P2 | Seed vs reserved rules | Rename seed `moderator`; replace `private-member` | §40.1 |
| P2 | No auth tests | Reserved names, unique username, expiry, revoke, rejected redirects | 1 |
