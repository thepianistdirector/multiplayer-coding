# Auditor 06 — Discovery / landing / search / public pages

**Area:** Discovery / landing / search / public pages  
**Overall:** Every scoped route exists and loads some file-backed seed data. **None are VERIFIED_DONE.** There is no marketing layout/footer, no Postgres FTS, no search service, and no trending job.

Data path: `getApp()` → file-backed `MultiplayerApp`. The web app does not query Supabase.

## Route-by-route

### `/` — PARTIAL (DISC-01)

Header: logo, Explore, Jams, Pricing, Security, Sign in. **No `Start a project`.**

h1 is wrong: `Join a project. Bring your skills or your agents.` Spec 29.1 headline `Build wild things together.` is body copy.

CTAs: Explore + Sign in with a demo account — not Start a project.

Data: `searchProjects(null).slice(0, 4)` — Orbital Maps dropped. Aster excluded (anonymous).

Missing 29.1 sections: Join/Pledge/Ship; public vs private comparison; Local Runner; Build Jam + sponsor; resource examples; capacity pricing; trust/security; final CTA; footer.

e2e asserts the **wrong** headline. i18n has `secondary: 'Build wild things together.'` but landing does not use it.

### `/explore` — PARTIAL (DISC-02)

Wrong chrome: uses internal `Rail`. 29.2 wants Product Hunt / Devpost density.

Data: in-memory substring on `name tagline slug`. Jam banner = first jam.

Missing: category filter, open-needs, active-build, sort, cursor pagination, card density, live-activity column, empty states.

**Private leak:** Explore uses `canEnumerateInSearch`, which includes PRIVATE/UNLISTED for members. Founder or moderator on `/explore` would see Project Aster. Public discovery should use `isDiscoverablePublicly`.

### `/search` — STUB (DISC-03)

Project-name only. Not linked from landing/explore. Same member-private leak. No FTS. Missing profiles, needs, tasks, proposals, releases, jams.

Migration has `pg_trgm` + `projects_name_trgm` only. No `tsvector`.

### `/projects/[projectSlug]` — PARTIAL (DISC-05, 29.3)

Visibility, kind, name, tagline, join CTA, open workspace, quests, releases. Unauthorized private → generic not-found.

Missing 29.3: cover, follow / request-to-build, description, tech/license, Looking for, Build Slots, voting proposals, roster, terms, activity, sponsor, public channels, playable preview.

### `/projects/.../releases/[releaseId]` — STUB

`projectSlug` unused. No visibility check. Missing release → empty h1, **200 not 404**. No OG. Missing 29.13 density.

### `/u/[username]` — STUB (PROF-02, 29.18)

displayName, @username, owned public project names. Unknown user: “Not found” **200**. Exact username match. No GitHub / skills / links / avatar. `computeReputation` unused.

### `/pricing` — PARTIAL

Static 3 cards. Does not read `PLAN_DEFINITIONS`. Missing Free Project, Project Scale $39, Capacity Pass $10.

### `/security` — PARTIAL

One heading + one paragraph. Accurate local-first claims. No marketing chrome.

## Trending (DISC-04) — STUB

`computeTrendingScore` exists, is never called. Formula matches 14.1 factors and does not include message volume. No job, no stored inputs.

## Seed catalog

| Name | Slug | Visibility | On `/` | On `/explore` (anon) |
| --- | --- | --- | --- | --- |
| Neon Colony | neon-colony | PUBLIC | Yes | Yes |
| LocalMind | localmind | PUBLIC | Yes | Yes |
| Autonomous Cyber Range | autonomous-cyber-range | PUBLIC | Yes | Yes |
| Pixel Commons | pixel-commons | PUBLIC | Yes | Yes |
| Orbital Maps | orbital-maps | PUBLIC | **No** (`slice(0, 4)`) | Yes |
| Project Aster | project-aster | PRIVATE | No | No (anon only) |

Product name is **Autonomous Cyber Range**, not “Cyber Range”.

## Requirement rollup

| ID | Status |
| --- | --- |
| DISC-01 | PARTIAL |
| DISC-02 | PARTIAL |
| DISC-03 | STUB |
| DISC-04 | STUB |
| DISC-05 | PARTIAL |
| PROF-02 | STUB |

## Gaps for plan

1. Marketing shell (header + footer). Do not put `Rail` on Explore/Search.
2. Landing 29.1: correct h1, 11 sections, all five public seeds, fix e2e.
3. Explore 29.2 / DISC-02: `isDiscoverablePublicly`; chips; cursor pages.
4. Search 14 / DISC-03: SearchService + FTS + entity types.
5. Trending job + stored inputs; wire `sort=trending`.
6. Public project 29.3 density.
7. Public release: slug+id, visibility, 404, OG.
8. Profile PROF-02 / 29.18.
9. Pricing from `PLAN_DEFINITIONS`.
10. Security page with marketing chrome + threat-model links.
11. SQL parity for category, search vectors, needs, profile GitHub/skills/links.
