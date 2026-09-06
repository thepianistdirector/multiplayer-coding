# R18 independent rendering-boundary review

APPROVED for the bounded frozen rendering change. No source blocker identified; final author runtime artifacts and root visibility evidence were reviewed. Subject `/tmp/tanduna-rendering-boundary-fix.patch` against2c2b115; isolated review copy `/tmp/tanduna-rendering-boundary-review-source`. The complete patch adds only a use-client directive and blank line to Frame.tsx and PublicTaskBrief.tsx.

## Ordinary architecture

Frame's transitive runtime imports are Mark, AccountAction, Brand, DisclosureMenu, Icon, NavLink and React/Next presentation APIs. No server query, runtime configuration, session issuance or provider module enters that graph. PublicTaskBrief imports presentation components, pure model/label/Markdown helpers and CSS; AppContract, Project and TaskModel types are erased imports. There is no asynchronous component or server-only module within either imported tree.

Frame receives the same viewer display name/username plus ReactNode sidebar/menu/subnav/children slots. Server-rendered pages and action-bearing forms passed through these slots remain server-owned JSX, not imported client modules. Existing native POST account action and server action references are unchanged. LandingPresentation/PublicProjectPresentation already import Frame within their client graphs inR17, so those two routes do not newly acquire a server-to-client Frame boundary.

PublicTaskBrief now receives serializable scoped Project/Task/publication DTOs. This includes ordinary metadata not all directly printed, such as task revision identity/hash, claim details and saved execution-policy names. Task fields contain declared instruction strings/arrays, not runtime credential values. The same server route still performs getScopedTask/getScopedTaskView before rendering; no query or visibility expansion is added. Narrowing presentation DTOs could reduce payload in future, but no new capability or functional blocker was found in this assigned review.

The directives do not disable SSR or introduce a mounted-only gate, null fallback, duplicate controls, warning filter or framework/dependency change. ReactNode composition through a client parent is supported by Next's documented server/client composition model; actual visible SSR still requires runtime confirmation rather than inference from that documentation. Reference: https://nextjs.org/docs/app/getting-started/server-and-client-components . Pinned Next15 production build evidence, rather than latest-doc version-specific behavior, is authoritative for this candidate.

## Evidence and historical progress

- Exact patch applied cleanly to independent2c2b115 checkout; git diff --check PASS.
- Read author's actualR17 task capture:16visits then1React418; expected aside at the public task layout. Read local unchanged2c2b115 reproduction:8visits then1React418, expected main at content. These are concrete streamed-DOM hydration mismatches, not a proved universal explanation of all418 errors.
- Current candidate report `/tmp/tanduna-rendering-boundary-candidate-evidence/report.json`:60direct visits across Members/Treasury/public task with variedFlight delays0/5/20/40/80ms and CPU1/4,20 client navigation iterations, zero page/console errors or debugger mismatches. This report is still being extended; no final runtime acceptance inferred.
- Author candidate build log `/tmp/tanduna-rendering-boundary-candidate-build.log` ends with successful route summary. Reviewer has not rerun build or broad tests.

## Scope and root integration checks

Shared Frame affects broader public/workspace routes. Await actual JS-disabled bounding-box/computed visibility plus screenshots for task, public landing/campaign and workspace; retain native menu/focus and representative action-bearing server-child behavior. Root will reproduce material baseline/candidate checks. This source review does not claim all routes hydration-free or approve production readiness on source alone.

No subject/primary edits, production mutation, model/provider invocation, new dependencies, Auth/RLS/security or runner suite, or delegation occurred. Only the disposable review copy and this artifact were written.

## Final evidence addendum

Read completed `/tmp/tanduna-workspace-treasury-rendering-review.md`, candidate60-document/20-navigation matrix, additional30task-only matrix and12baseline/candidate JavaScript-disabled visibility records. All90candidate document visits and20navigation iterations report zero emitted errors, console errors and throw-site mismatches. The12visibility comparisons report positive visible main/heading bounds, no hidden ancestors and no overflow; baseline/candidate dimensions and text agree. Independently visually inspected candidate320px no-JavaScript task and Treasury screenshots: content and relevant controls are visible. These are author-produced runtime records inspected by this reviewer, not an independently rerun90-visit claim.

Root's separate `/home/codex/tanduna-work/r18-root/visibility.json` contains8visible checks covering landing/campaign/task/Treasury at1440/320, all positive dimensions/no hidden condition. Root independently reproduced its unchanged baseline failure on the second visit, then reported6exact ordinary tests and buildPASS with the two directives. Its54stressed visits,12Members/Treasury/Back iterations and native menu/Escape/Markdown interaction checks were still running when this addendum was written; they are not recorded as passed here.

The earlier pending-evidence language is historical; the source and bounded author runtime assessment are now approved. Measured author build cost: public task first-load JS108→117kB, landing132→133kB, Members/Treasury106kB unchanged. The full plain-data task presentation and shared synchronous frame skeleton are a narrow mitigation supported by the captures. They do not prove a universal React/Next fix or every site's route. No broad readiness, complete accessibility, authenticated mutation, or production acceptance claim is made. Preserve upcoming prerequisite work as separate reviewed hunks in PublicTaskBrief.
