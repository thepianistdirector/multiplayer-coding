# Prerequisite presentation candidate

IMPLEMENTED / AUTOMATED PASS / LOCAL RUNTIME VERIFIED. Proposal for independent review and root integration; no deployment or production claim.

Base: 2c2b115. Isolated source: /tmp/tanduna-prerequisite-presentation. Full normal diff including new files: /tmp/tanduna-prerequisite-presentation.patch. Primary, release, service and backend files untouched. Astra frontend fallback authorized because Fable was unavailable; future Fable refinement remains optional follow-up.

## Changed paths and behavior

- apps/web/lib/task-prerequisites.ts (new): uses existing scoped task readers with the original project/viewer. No requests for zero prerequisites; up to five concurrent direct reads for small sets; larger sets use one page of 100 plus at most five missing-ID direct reads (six calls maximum). Never traverses further pages. Extra dependencies explicitly remain not loaded/Unknown, not unavailable. NOT_FOUND/FORBIDDEN reads render unavailable; ordinary errors render not loaded with refresh advice. Unrecognized status renders Unknown. No writes or readiness inference.
- apps/web/components/tanduna/TaskPrerequisites.tsx (new): accessible linked titles and recorded statuses, prominent outside the hash disclosure. Unavailable/unqueried rows have no invented title or link. Explains that status does not verify completed work and claiming does not establish prerequisites or permission to implement.
- apps/web/components/tanduna/TaskPublicationStatus.tsx: optional metadata and route base; preserves existing frozen wave, IDs, hash and review record. Existing list cards make no extra requests and give a count/detail prompt.
- apps/web/components/tanduna/PublicTaskBrief.tsx: serializable prop/pass-through only, no directive or wrapper changes.
- apps/web/app/projects/[projectSlug]/tasks/[taskId]/page.tsx and apps/web/app/p/[projectSlug]/tasks/[taskId]/page.tsx: one bounded loader call after existing scoped task read. Uses public/workspace link base respectively.
- apps/web/tests/task-prerequisites.test.ts (new): nine focused cases covering bounds, ordering, errors, metadata preservation and presentation.

No proposal/whole-plan composition expansion, no backend/schema/control changes, no completion or readiness enforcement. Snapshot instructions, dependency IDs, wave IDs/names/order and hashes are unchanged. Current prerequisite title/status is read-time context rather than a rewrite of frozen content. Existing downloaded Markdown remains unchanged; this slice improves the rendered public brief/task detail only.

## Exact checks

PATH prefix: /home/codex/tanduna-work/node-v22.23.2-linux-x64/bin:/opt/founderos-tools/bin.

From source root:

```
corepack pnpm --filter @multiplayer/web exec vitest run tests/task-prerequisites.test.ts -t 'ordinary recorded task prerequisites'
corepack pnpm --filter @multiplayer/web exec vitest run tests/task-publication-ui.test.ts -t 'ordinary task publication presentation'
corepack pnpm --filter @multiplayer/web exec tsc --noEmit --incremental false
corepack pnpm --filter @multiplayer/web exec eslint lib/task-prerequisites.ts components/tanduna/TaskPrerequisites.tsx components/tanduna/TaskPublicationStatus.tsx components/tanduna/PublicTaskBrief.tsx 'app/projects/[projectSlug]/tasks/[taskId]/page.tsx' 'app/p/[projectSlug]/tasks/[taskId]/page.tsx' tests/task-prerequisites.test.ts
corepack pnpm --filter @multiplayer/web build
git diff --check
```

Results: new9 PASS; existing7 PASS; typecheck, scoped lint, production build and diff check PASS. Build log /tmp/tanduna-prerequisite-presentation-build.log. Frozen offline install only; no dependencies added. No broad suites, provider calls or backend mutations performed.

## Browser evidence

Own production runtime http://127.0.0.1:3348 with PERSISTENCE_MODE=file AUTH_MODE=local DATA_DIR=/tmp/tanduna-prerequisite-data. Fixture script /tmp/tanduna-prerequisite-seed.mjs; browser script /tmp/tanduna-prerequisite-browser.cjs. Browser environment uses existing browser-libs paths; agent-browser CLI unavailable, installed Playwright used without adding dependencies.

Report: /tmp/tanduna-prerequisite-evidence/report.json: 13 PASS, errors[], badResponses[], failure:null. Screenshots p-1440.png, p-390.png, p-320.png, projects-1440.png, projects-390.png, projects-320.png in same directory; projects-320.png visually inspected.

Both /p/prerequisite-presentation/tasks/tsk_d6cd97ec1d460cbb033902dbf91a3327 and /projects/prerequisite-presentation/tasks/tsk_d6cd97ec1d460cbb033902dbf91a3327 show two full linked titles with recorded Blocked / In review states before opening the record. Verified correct route family, keyboard focus + Enter navigation to prerequisite, reload/readback, and no horizontal overflow at 1440/390/320. Frozen publication request compared before/after and stayed identical.

Fixture is a LOCAL maintainer preview of an actually submitted V2 plan with review PENDING (default disabled). Explicit local task statuses are presentation fixtures, no work executed. This is not anonymous published-task evidence or a provider review pass. Root's separate intermittent React418 investigation remains unresolved by these clean checks; no wrapper/directive workaround included.

Own cleanup scope: data under /tmp/tanduna-prerequisite-data; project prj_4729c76da51a2cfe60942099dba86c52, owner prerequisite_owner, publication tpub_4fe63bf3769eed6935df0d3b23e172ab, three task IDs recorded by fixture. No production records. Fixture session token stays in local fixture JSON and is not copied to handoff/patch.

## Integration/review notes

Apply normal hunks only. Hydration investigator /root/hydration_review_r2 owns potential PublicTaskBrief 'use client' / Frame directive changes; this candidate touches only its metadata prop/import/pass-through and leaves directives intact. New presentational imports of helper are type-only and its props are serializable. No automatic merging or whole-file overlay. Root should reproduce material runtime behavior after combined rendering changes before release.

Known deliberate query limit: missing requested tasks after the first100-page + five fallback reads remain explicitly not loaded. No call when dependency list is empty. No unsupported automatic readiness badge or task execution authorization is introduced.

## Additional anonymous public / missing prerequisite proof

At root request, source and frozen patch remained unchanged while separate local fixture stores exercised anonymous reads. /tmp/tanduna-prerequisite-public-fixtures.cjs explicitly constructs synthetic stored PUBLISHED entries and a fixture-kind review record from the original saved snapshot; it never invokes the provider or approval mutation and cannot prove approval eligibility. Browser visibly says “Fixture review only” and “A test fixture is not a provider review and cannot approve publication.” The missing variant removes the second prerequisite task from its separate local fixture store without editing the frozen request.

Own runtimes:3349 DATA_DIR=/tmp/tanduna-prerequisite-public-data and3350 DATA_DIR=/tmp/tanduna-prerequisite-missing-data. Anonymous browser script /tmp/tanduna-prerequisite-public-browser.cjs; report /tmp/tanduna-prerequisite-evidence/public-report.json. Seven additional checks PASS, errors[], failure:null. Both normal and missing variants at1440/390/320 show exact current title + Blocked state and navigate its actual public brief link. Normal variant also shows second title + In review. Missing variant shows Unavailable prerequisite / Recorded status: Unknown, no second title link or stale known status. No horizontal overflow. Both frozen requests unchanged. Screenshots public-anonymous-WIDTH.png and missing-anonymous-WIDTH.png; missing-anonymous-320.png visually inspected. These are explicitly synthetic publication-state presentation fixtures, not actual reviewer/provider approval evidence or production changes.

## R2 link affordance correction

Root/reviewer identified nonexistent td-link class. Source changes only TaskPrerequisites.tsx: explicit underline, underline-offset-4, hover decoration2, and focus-visible 2px outline with4px offset using existing --focus-ring. No global CSS or other source bytes changed from R1. Original R1 patch preserved. One-file delta /tmp/tanduna-prerequisite-link-style-delta.patch; full /tmp/tanduna-prerequisite-presentation-r2.patch. Source frozen for reviewer confirmation.

Exact nine ordinary recorded task prerequisite tests PASS again, scoped component ESLint/diffcheck PASS, fresh production build PASS (/tmp/tanduna-prerequisite-link-r2-build.log). Own rebuilt3349 anonymous synthetic-fixture runtime: /tmp/tanduna-prerequisite-link-browser.cjs produced /tmp/tanduna-prerequisite-evidence/link-r2-report.json,3checks PASS/errors[]/failure:null. At320px computed style normal underline and4px offset; hover thickness2px; keyboard-focus-visible solid2px outline offset4px rgb(127,217,191). Enter navigated actual prerequisite public brief/title. Screenshot link-r2-focused-320.png visually inspected. Fixture/provider limitations above still apply. No separate R2 logic or state change.
