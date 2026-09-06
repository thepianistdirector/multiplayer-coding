# Followed public project publication preview

Current frozen candidate: /tmp/tanduna-followed-activity-r2.patch. Incremental originalR1→R2: /tmp/tanduna-followed-activity-r2-delta.patch. Original /tmp/tanduna-followed-activity.patch preserved. Source /tmp/tanduna-followed-activity, base375cb17. Four web-only files, no backend/contract/schema/control changes. Astra fallback authorized; Fable unavailable.

## Scope and behavior

- New apps/web/lib/followed-project-publications.ts reads only existing listPublishedTaskPlans for the saved PUBLIC follows already returned to Home. At most5 additional reads, limit3 each, no cursor continuation, no poll query,6 rendered plan events maximum. Original listFollowedPublicProjects itself remains unbounded and unchanged; the bound applies only to new publication reads.
- DTO contains id, projectName, frozen approval title, durable originating-poll href, saved publishedAt, and actual frozen task count. No full publication request/review/actor content serialized into Home. API's existing provider-pass/publication visibility predicate reused unchanged; no web reconstruction of approval policy. No createdAt/date fallback or fabricated individual task events. Sort is descending publishedAt then stable ID. Missing timestamp/nonpublished/wrong-project rows are not rendered.
- apps/web/components/tanduna/FollowedProjects.tsx preserves original followed-project cards and adds “Published plans from followed projects”. Real UTC publication date in semantic time element, explicit linked frozen title, task count. First5ofN coverage notice appears only when capped. Failure retains cards/successful project results and offers ordinary Reload Home link; it never reports failed reads as no activity. Empty/new-user behavior stays useful, and following remains distinct from membership.
- apps/web/app/app/page.tsx adds loader call after existing followed-project query and passes the small preview DTO. Server rendering, Home history recovery, sidebar/owned-member/inbox/runners logic unchanged.
- apps/web/tests/followed-project-publications.test.ts: eight focused tests including bounds, correct saved facts/links, no fallback event, partial failure/retry, coverage/empty states, and actual MultiplayerApp follow/unfollow independent of membership.

Poll-open activity deliberately deferred: existing listProjectProposals has no limit/cursor and fetches entire project proposal list. A future bounded proposal-open query is needed; no unbounded poll read added. This preview is not a global latest-activity feed: it checks only the first5 projects in the existing followed-list order, and first3 publication records per project. All followed cards remain visible. Limits documented here, not added as implementation prose in UI. Root-requested R2 removes the verbose per-query limit paragraph; factual cap and tests retained.

## Checks

Node22 PATH prefix /home/codex/tanduna-work/node-v22.23.2-linux-x64/bin:/opt/founderos-tools/bin; frozen offline dependency install only.

```
corepack pnpm --filter @multiplayer/web exec vitest run tests/followed-project-publications.test.ts -t 'ordinary followed project published plan preview'
corepack pnpm --filter @multiplayer/web exec vitest run tests/followed-projects-home.test.ts -t 'ordinary followed projects home'
corepack pnpm --filter @multiplayer/web exec vitest run tests/home-history-recovery.test.ts -t 'ordinary Home history recovery'
corepack pnpm --filter @multiplayer/web exec tsc --noEmit --incremental false
corepack pnpm --filter @multiplayer/web exec eslint lib/followed-project-publications.ts components/tanduna/FollowedProjects.tsx app/app/page.tsx tests/followed-project-publications.test.ts
corepack pnpm --filter @multiplayer/web build
git diff --check
```

New8PASS (R2), existingfollow2PASS, Homehistory3PASS. Typecheck, scopedlint and diffcheck PASS. R1 buildPASS /tmp/tanduna-followed-activity-build.log. R2 build is running at initial handoff write; current-source evidence will be appended. Initial test invocation used .test.tsx and Vitest correctly found no files because repository include is .test.ts; converted test to createElement/.test.ts without changing config. An exact timestamp assertion initially mismatched React's dateTime attribute serialization case; corrected expectation to actual attribute while retaining exact savedISO value. No broad suites or migrations.

## Local browser evidence and fixtures

Browser script /tmp/tanduna-followed-activity-browser.cjs. R1 final pass /tmp/tanduna-followed-activity-evidence/r1-report.json:8checks/errors[]/failure:null at1440/390/320 including normal cards+date+keyboard-to-originating-poll, error state+retry link+cards retained, no horizontal overflow, actual UIunfollow→Home empty and persisted JSON absence of follow/membership. Source unchanged by browser. Visual inspection caught task/date spacing, corrected before initial R1freeze. The project caption retains the existing narrow-row truncation; its project card remains above, and the plan title wraps. R2 only removes implementation-detail paragraph.

Own file runtime4420 DATA_DIR=/tmp/tanduna-followed-activity-data; error4421 DATA_DIR=/tmp/tanduna-followed-activity-error-data. Seed /tmp/tanduna-followed-activity-seed.mjs creates own local owner/viewer/project/task/poll and default-disabled submission, then explicitly constructs a synthetic stored publication record with bound provider-shaped fixture metadata. No provider or review/approval action executes; “LOCAL FIXTURE” in project/poll names and synthetic review summary/limitations make purpose explicit. It is fixture presentation evidence, not real provider approval. Error fixture is a separate local malformed publication snapshot that makes the loader fail; browser does not simulate a real network outage. Rejected-read recovery is additionally exercised by focused helper test. Existing API's provider-pass filter is unchanged.

Own fixture records: projectprj_efd40f8af62fed1b403d8c5c4643e439; proposalprp_b9b87f15dbcba851ba3d00bb7649c0fa; publicationtpub_486ecf75df6e2d82bfe71247af3aca20; usersactivity_owner/activity_viewer. Fixture metadata /tmp/tanduna-followed-activity-fixture.json contains local session token and must not be copied into patch/docs. No production records/identity/config touched. Browser-only mutations: this own fixture viewer's follow removed; membership remains absent.

Root must review complete normal diff and reproduce material runtime behavior in integrated source before any release claim. No publication/provider/auth/security/runner behavior changed. No claim of universal history/hydration repair; existing history regression tests preserved.

Final R2 evidence: fresh production build PASS (/tmp/tanduna-followed-activity-r2-build.log). Same browser script rerun on exact R2 build at4420/4421: /tmp/tanduna-followed-activity-evidence/report.json has8checks/errors[]/failure:null. Current screenshots home-1440/390/320.png and error-1440/390/320.png; final home-320.png visually inspected. Saved-date/task-count spacing is readable; the project caption retains the existing narrow-row truncation, while the published-plan title wraps. Per-query prose removed. Actual own-fixture UIunfollow persisted and removed preview on Home, membership still absent. R1report preserved separately. Source and frozenR2patch unchanged during browser. Independent reviewer/root reproduction remain the release gate; these local synthetic facts do not constitute actual provider or production evidence.
