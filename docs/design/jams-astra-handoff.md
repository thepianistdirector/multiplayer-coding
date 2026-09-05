# Build jams UI: Astra implementation and Fable handoff

Date: 2026-09-04

Status: implemented in the isolated `jams-ui` checkout and production-built locally. This is an Astra-authored working interface while Fable is unavailable. Fable may rebuild or improve the presentation later, but must preserve the behavior and data boundaries below.

## Files

| Path | Responsibility |
| --- | --- |
| `apps/web/app/jams/page.tsx` | Public build jam index with real status, UTC schedule, host creation link and empty state. |
| `apps/web/app/jams/[jamSlug]/page.tsx` | Build jam overview, tabs, tracks, schedule, project registration and persistence-backed success feedback. |
| `apps/web/app/jams/[jamSlug]/submissions/page.tsx` | Submission gallery with real saved scores and validated HTTP or HTTPS demo links. |
| `apps/web/app/app/jams/new/page.tsx` | Host creation route, validation, server rejection handling, persistence and redirect. |
| `apps/web/components/tanduna/JamCreateForm.tsx` | Controlled creation form with field errors and connection-failure recovery. |
| `apps/web/components/tanduna/JamRegisterForm.tsx` | Controlled project registration form with saved confirmation, error recovery and project links. |
| `apps/web/lib/jam-form.ts` | Pure form parsing, validation, slug derivation, status and UTC date formatting. |
| `apps/web/lib/scoped.ts` | Backend-neutral wrapper for the signed-in actor's saved Jam registrations. |
| `apps/web/tests/jam-form.test.ts` | Focused tests for form values, validation, status boundaries and UTC formatting. |
| `packages/server/src/{contract,app,app-queries}.ts` | Idempotent file-backed team registration and the signed-in actor's saved Jam registrations. |
| `packages/server/src/pg/{app,economy}.ts` | PostgreSQL registration parity with transaction serialization for the exact Jam, project and team identity. |
| `packages/server/tests/jam-registration-idempotency.test.ts` | File persistence, retry identity and multiple-team/project behavior. |
| `packages/server/tests/pg/jam-registration-idempotency.pg.test.ts` | Concurrent PostgreSQL retry and saved registration projection. |

## Preserved product contracts

- Routes and dynamic `jamSlug` parameters are unchanged.
- Creation still calls `createJam` with `name`, `slug`, `description`, `startsAt` and `endsAt`, saves the app, then redirects to `/jams/{slug}`.
- The existing schedule remains unchanged: creation time through exactly 14 days later.
- Registration still posts `jamId` and `projectId`, derives the team name from `{username}-team`, calls `registerJamTeam` and saves the app.
- Repeating that same `{jam, project, username-team}` registration returns the saved team. Different team names on one project and the same user's teams on other projects remain supported, while one active Jam contributes one `project_boost` grant set to a project regardless of how many of its teams register.
- Public listing and detail pages still use `listPublicJams` and `getJamBySlug`; signed-in registration still uses `listActorProjects`.
- The gallery does not infer winners or invent project links that the current `JamGalleryItem` projection does not expose.
- No new endpoint, capability, dependency, provider call or shared style was introduced.

## Interface decisions

- The implementation uses the existing Tanduna Linear foundation: `SiteFrame` or `AppFrame`, `Bar`, `ContentTitle`, `Group`, `Empty`, `Tag`, `Icon`, compact rows, shared controls and the existing app navigation.
- Overview and submissions are a two-item tab set with the active location exposed through `aria-current`.
- Event status is derived from the saved `startsAt` and `endsAt` values. Start and end moments render with machine-readable `dateTime` values and an explicit UTC label.
- Creation keeps the short original path: name, address and description. The address follows the name until edited. The schedule is explained without adding date controls or changing event behavior.
- Team registration keeps the original project selector. It adds a real project link and reports success only after `saveApp` completes.
- The selected project is checked against the signed-in actor's saved registrations. Registered projects show their persisted state after reload and do not render another registration action; selecting an unregistered project keeps the action available.
- The project selector remains controlled after successful, rejected and transport-failed actions. Each action response increments the form key so React replaces the form before its native post-action reset can restore the first option; the returned project id remains the controlled value.
- Submission titles and the explicit Open demo action link to the saved demo URL only when it is valid HTTP or HTTPS. Invalid saved values remain visible as text.
- Empty states explain the next available action without inventing submissions, dates, capacity, prices, winners or social proof.

## Fable follow-up

Fable can revise spacing, composition and Jam-specific visual character after this pass. Keep the existing Tanduna tokens and shared primitives unless the broader visual owner changes them centrally. Compare the rebuilt pages at desktop, 390 px and 320 px, including long Jam names, long descriptions, several tracks, no tracks, several submissions, no submissions, signed out registration, no eligible projects, field validation, rejected creation, unknown network outcomes and saved registration.

Do not remove the controlled form state, guarded transport handling, inline error focus, project selector, real links, active tabs, UTC schedule labels or persistence-before-success ordering. Any new date or track authoring controls would expand the current product contract and need a separate product decision.

## Local evidence

- `pnpm --dir apps/web exec vitest run tests/jam-form.test.ts`: 6 tests passed.
- `pnpm --filter @multiplayer/server exec vitest run tests/jam-registration-idempotency.test.ts`: 1 test passed.
- `TEST_PG=1 pnpm --filter @multiplayer/server exec vitest run tests/pg/jam-registration-idempotency.pg.test.ts --fileParallelism=false`: 1 test passed against a disposable database that was dropped after the run.
- `pnpm --filter @multiplayer/web typecheck`: passed.
- `pnpm --filter @multiplayer/web build` with the assigned local PostgreSQL and mock provider environment: passed, including compile, lint/type validation and all Jam routes.

Rendered browser interaction and owner visual acceptance remain separate follow-up evidence.
