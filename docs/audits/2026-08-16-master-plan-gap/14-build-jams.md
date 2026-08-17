# Auditor 14 — Build Jams

**Area:** Build Jams  
**Overall:** Thin in-memory slice, not a finished Phase 9. Public directory/detail/gallery and a service-level Scenario F path exist; create/manage/admin screens are stubs; `createJam` auth is a no-op; submissions omit release/repo/activity; seed has Agentic Game Jam 2026 plus Pixel Commons as COMMUNITY_JAM but no teams, rubric, prizes, or scoring. Temporary Project Boost grants do expire without deleting projects.

`docs/implementation-status.md` marks Phase 9 done. JAM-01..05 still Pending.

## Route-by-route

| Route | Verdict | What is there |
| --- | --- | --- |
| `/jams` | Thin real | Name + description |
| `/jams/[jamSlug]` | Partial | Tracks + register existing member project. Missing 29.17 density |
| `/jams/[jamSlug]/submissions` | Partial read | Gallery: title, demo, average score. Empty after seed |
| `/app/jams/new` | Partial + unauthorized | Name/slug/description. Dates hardcoded now→+14d. Any signed-in user |
| `/manage/jams/[jamSlug]` and nested | Stub | Title only. No auth |
| `/admin/jams` | Auth stub | Platform-admin check, then empty heading |

No nav to `/app/jams/new` or `/manage/jams/*` from `/app`. Explore shows first jam as a banner.

## Server model vs spec

`BuildJam` stores slug, name, description, dates, `sponsorUserId`. Missing: rules, branding, capacity-grant config, rubric, prizes, sponsors table, judges, team members, registrations, publication state, prize-fulfillment records.

Specified SQL `build_jam_*` tables are absent from `0001_init.sql`.

## JAM-01 — FAIL

`createJam` accepts only slug/name/description/dates. Authorization is a no-op (`if` body empty; check is `username === 'sponsor'` and does not throw). No slug uniqueness. No audit. Grants hardcoded `project_boost` at register time.

## JAM-02 — PARTIAL

Registration does not call billing. Does not create a jam project — attaches an existing membership project. No team members table. `registerJamTeam` only `requireView` — any viewer can register a public project they do not own. No duplicate-team guard.

## Entitlement grant / expiry

If `now` is inside `[startsAt, endsAt]`, push `project_boost` grant expiring at `jam.endsAt`. `build_jam` is additive. Second gate in `projectEntitlements`: ignore `build_jam` grants unless a team’s jam is live.

Expiry does not delete grants or projects. Matches JAM-05 “expire without deleting project data.”

Gaps: register before start creates no grant; no expiry job; capacity always Boost; no meter UI.

## JAM-03 — FAIL

`submitJam` takes title + demoUrl. `releaseId` always null. No repository. No activity record. No submit UI.

## JAM-04 — FAIL in product

`scoreSubmission` takes a free-text rubric string and a number. No judge roster, no declared criteria/weights, no auth. `jamGallery` returns all submissions immediately — no publish flag.

## JAM-05 — PARTIAL

Scenario F: register Pixel Commons → slots > 5; submit + score; set `endsAt` in the past → slots back to 5; project remains. Prize fulfillment unrecorded. Treasury cannot pay out (`assertNoWithdrawal`).

## Seed

Agentic Game Jam 2026 present: sponsor, live dates, three tracks (Systems, Narrative, Tools).

Missing vs 40.3: capacity grants, rules, judges, teams/projects, submissions, sample scoring, branding, rubric, prizes, demo-content flag.

Pixel Commons kind `COMMUNITY_JAM` is correct. **Not** registered to the jam in seed. Scenario F registers it only inside the test.

Design manifest lists jam images that are not on disk.

## Requirement scorecard

| ID | Status |
| --- | --- |
| JAM-01 | Fail |
| JAM-02 | Partial |
| JAM-03 | Fail |
| JAM-04 | Fail |
| JAM-05 | Partial |
| Scenario F | Service-only |
| OPS-03 jam slice | Partial |
| 29.17 | Fail |

## Gaps for plan

1. Authorize create/manage (platform-admin or approved-sponsor). Gate `/app/jams/new` and `/manage/jams/*`.
2. Persist rules, branding, schedule, capacity-grant config, weighted rubric, prizes, judges, publication flag. Add `build_jam_*` tables + RLS.
3. Create/edit UI collecting the full jam object.
4. Teams: create or join a jam project for free; membership required to register; link Pixel Commons in seed.
5. Grant lifecycle for the live window including pre-start registration; configured plan, not hardcoded Boost.
6. Submissions require release, demo, repository, activity record + submit UI.
7. Judging + gallery: declared rubric, COI, publish results.
8. Record prize fulfillment outside Treasury. Do not add a Treasury payout path.
9. Seed 40.3 complete narrative.
10. Correct status: Phase 9 / JAM-01..05 remain incomplete.
