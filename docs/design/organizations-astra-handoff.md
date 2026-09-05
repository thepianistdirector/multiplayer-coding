# Organizations and public profiles — Astra handoff

Date: 2026-09-04. Status: locally authored UI slice; Fable refinement and rendered acceptance remain pending.

Lucas explicitly authorized Astra to implement this Fable-dependent slice now. The implementation follows the accepted Linear-like Tanduna foundation without changing shared CSS, primitives, server contracts, roles, permissions, or persistence.

## Authored paths

- `apps/web/app/o/[orgSlug]/page.tsx`
- `apps/web/app/o/[orgSlug]/projects/page.tsx`
- `apps/web/app/o/[orgSlug]/members/page.tsx`
- `apps/web/app/app/organizations/new/page.tsx`
- `apps/web/app/u/[username]/page.tsx`
- `apps/web/components/tanduna/OrganizationCreateForm.tsx`
- `apps/web/components/tanduna/OrganizationMemberList.tsx`
- `apps/web/components/tanduna/OrganizationNav.tsx`
- `apps/web/lib/organization-form.ts`
- `apps/web/tests/organization-form.test.ts`
- `docs/design/organizations-astra-handoff.md`

## Preserved behavior

- Organization overview project rows still open the public route at `/projects/[projectSlug]`.
- The organization Projects section still opens workspace routes at `/p/[projectSlug]`.
- Organization creation still submits only `name` and `slug`, calls `createOrganization`, persists with `saveApp`, and redirects to `/o/[orgSlug]` only after persistence completes.
- Server `CONFLICT` and `FORBIDDEN` results become ordinary in-form feedback. A transport failure keeps both entries and says that persistence is unknown.
- Member roles are read-only labels. This slice adds no membership controls and changes no role or capability behavior.
- Public profile bios render their authored line breaks. Public project lists use only projects returned by the existing `getPublicProfile` contract.

## Fable refinement targets

1. Compare the segmented organization navigation, title scale, list density, and right properties column directly against the accepted Linear reference at 1512, 390, and 320 pixels.
2. Judge whether the public organization overview needs a stronger organization identity mark while staying within the existing Tanduna tokens and avoiding a decorative card or invented logo.
3. Check the organization creation form's vertical rhythm beside the accepted New project journey. Preserve its two fields, failure recovery, and persisted-result redirect.
4. The organization member contract exposes `userId`, `displayName`, and `role`, but not `username`. The UI links the signed-in member only because that username is authoritative. Do not derive profile URLs from ids or display names; add other profile links only after the server view supplies usernames.
5. Review long names, slugs, roles, bios with multiple authored lines, and project metadata at the pressure widths. Shared responsive rows already wrap; no route-specific CSS was added.

## Evidence boundary

Focused helper tests and the production web build are the expected source checks for this slice. Root owns browser rendering, keyboard and screen-reader checks, console/network inspection, user-flow proof, independent review, and integration. Local source checks do not establish visual acceptance, release readiness, or deployed behavior.
