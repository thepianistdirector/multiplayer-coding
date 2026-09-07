# Tanduna executable roadmap

This roadmap contains **145 distinct tasks**. The canonical task state is [tanduna-roadmap.json](./tanduna-roadmap.json); this Markdown view is generated from it with `node scripts/roadmap-status.mjs --write-doc`. The previous roadmap is preserved as [ROADMAP-2026-08-17.md](./ROADMAP-2026-08-17.md). Current runtime and integration context remain in [STATE.md](./STATE.md).

## Product contract and current boundary

During the public beta, people may create unlimited free public or private projects. Public crowdfunding requires a public GitHub repository and appropriate open-source evidence; visibility alone is insufficient. Confirmed after-beta creator terms remain separate and billing is not activated by this roadmap. GitHub owns source code. The workspace groups direction in Overview, discussion and votes in Proposals, work in Tasks, and existing conversations in channels; secondary records remain contextual. Saved plans and model preferences do not prove execution or available capacity.

The complete contribution contract and tasks marked deferred remain unfinished. Ordinary correctness and feature authorization checks are required; the prohibition on an unrelated broad cyber program remains. Existing owner authority governs same-project integration, reviewed merges and deployment to the existing target throughout the recorded autonomous window. Green local tests alone do not establish provider writes, production behavior or user acceptance. New spending, unrelated credentials/providers and destructive actions require separate authority.

## Operating loop

1. Read STATE and this graph; inspect the current source, active writers and evidence. Run `node scripts/roadmap-status.mjs` to find tasks whose dependencies are accepted.
2. Root owns each bounded outcome and may use independent leaf workers where current instructions permit. Use the agreed engineering/frontend ownership and actual available tools and capacity. This script suggests graph candidates; it is not a running scheduler or an authority to exceed the current harness slots, spend money or start recursive workers.
3. A builder receives the objective, exact owned paths, prerequisites, acceptance/tests and prohibited effects. Each writer uses its own clone. Shared core models/contracts/migrations have one active owner; queue other tasks touching them. A task with both backend and UI work is split into a backend contract followed by its Fable UI task.
4. The builder freezes its files and returns the actual diff and checks. A different Astra critic inspects the frozen candidate and reproduces the relevant checks. Findings return to the original owner; evidence is refreshed only for the correction and affected behavior.
5. Root inspects the frozen diff and independently reproduces material checks. Preserve the dirty primary; integrate in an isolated checkout. Reviewed source, current CI and actual target verification remain separate gates for the owner-authorized same-project PR, merge and deployment workflow.
6. Only root sets `acceptanceComplete: true` after the task-specific acceptance is satisfied and records the evidence level. Then recompute readiness and dispatch newly unblocked work. A worker report, isolated test or UI screenshot alone cannot close the integrated feature.
7. On interruption or compaction, preserve active process/session IDs and frozen candidates in STATE, reread the objective, recheck source reality and continue. The root performs dispatch while this goal is active; this script is a read-only readiness checker, not a detached background scheduler.

## Waves and integration gates

| Wave | Outcome | Gate |
| --- | --- | --- |
| W0 | Finish the current integrated interface | Accepted community foundation plus Fable discovery correction integrated and browser verified. |
| W1 | Crowdfunding discovery and collaboration depth | Campaign content, roadmap, needs and ordinary community interactions use durable records; contribution execution remains separately deferred. |
| W2 | Public waves, tasks, governance and analysis | Inspectable poll defaults/results, reviewable analysis, provider-charge estimates and planning dependencies work through real persistence. |
| W3 | Source review, releases and event integration | Provider-derived work evidence and local mock review/release journeys agree with source authority. |
| W4 | Public creator commerce and analytics | Confirmed public creator catalog and active-campaign count are implemented locally; private billing remains paused and provider acceptance separately authorized. |
| W5 | Integrated product and user validation | Public governance and private planning journeys pass; Lucas reviews exact current UI. |
| W6 | Deferred capacity execution and security scope | Requires explicit owner scope change before any investigation, implementation or tests; full real-contribution promise cannot be claimed without it. |
| W7 | Actual provider and production release acceptance | Exact destination and consequences approved, then target-surface evidence and disposable cleanup complete. |

Wave numbers group outcomes, not a global waterfall. Explicit task dependencies and owned paths determine parallelism. Critical path to the full product: authoritative allowance → reservation → dispatch/connector → real agents → reviewed contribution → complete acceptance → approved rollout. That path is currently deferred. Public discovery, governance, community depth, local commerce and analytics can advance independently.

No delivery dates or productivity multiplier are promised. Use actual builder/review/integration duration and rework to forecast after each wave. If capacity is constrained, preserve the core public/private decision journeys and reduce secondary polish, advanced ranking and optional delivery channels before weakening data correctness or error recovery.

## Validation rules

Each task below names concrete acceptance and the smallest meaningful checks. Future test filenames and `NEXT_` migration paths are planned outputs, not claims that those files exist. Assign the next migration number at dispatch; migrations0031 and0032 are integrated. PostgreSQL checks use a fresh task-specific local `DATABASE_URL`, never the shared preview database, and clean up afterward. Use `pnpm --filter <package> exec vitest run <exact paths>`; forwarding filenames through a package `test` script previously ran an excluded broad suite and must not be repeated.

UI acceptance includes the primary ordinary action, relevant empty/invalid/stale/transport/retry states, saved readback, keyboard focus, desktop and390/320px rendering, overflow and console/network inspection. Backend acceptance includes the affected file/PostgreSQL parity, migration/recovery or concurrency behavior. No auth/security/runner test is included in an active task; those assertions remain deferred. New dependencies need their separate approval. Existing accepted behavior is not reimplemented or repeatedly retested merely to create activity.

## Current queue

Accepted task anchors: **24**. Active: **3**. Eligible and surface-free: **0**. Eligible but waiting for an owned surface: **11**.

- **T007** · Astra · Add durable public roadmap waves and initiative records · core-data
- **T150** · Fable · Refocus the landing on public crowdfunding · landing-ui
- **T156** · Astra · Let MCP agents discuss work, check feedback and wait for critical decisions · mcp-community

Run the readiness checker for the live queue. `PLANNED` means pending; `IN_PROGRESS` or `REVIEW` names active work. An acceptance-complete flag records closure of that bounded task only; evidence distinguishes automated, runtime, user and actual-release verification.

## Task index

| ID | Wave | Owner | Status | Task | Depends on |
| --- | --- | --- | --- | --- | --- |
| [T001](#t001) | W0 | Fable | Accepted | Finish Discovery visual R4 in Claude Code | — |
| [T002](#t002) | W0 | Root | Accepted | Integrate the frozen 42-path community UI candidate | — |
| [T003](#t003) | W0 | Root | Accepted | Integrate Discovery R4 over the community foundation | T001, T002 |
| [T005](#t005) | W1 | Astra | Accepted | Expose truthful campaign media and story metadata | T002 |
| [T006](#t006) | W1 | Fable | AUTOMATED_PASS | Build campaign story and link authoring UI | T003, T005, T143 |
| [T007](#t007) | W1 | Astra | IN_PROGRESS | Add durable public roadmap waves and initiative records | T002 |
| [T008](#t008) | W1 | Fable | PLANNED | Design the accepted roadmap and scenario boundary | T003, T007 |
| [T009](#t009) | W1 | Root | DECISION | Decide the public sponsorship and resource-commitment contract | — |
| [T010](#t010) | W1 | Astra | DEFERRED | Implement sponsorship and resource-summary read models | T002, T009, T106, T108 |
| [T011](#t011) | W1 | Fable | PLANNED | Design truthful campaign support and attribution UI | T003, T010 |
| [T012](#t012) | W1 | Astra | PLANNED | Add project needs and contributor-opportunity queries | T002 |
| [T013](#t013) | W1 | Fable | PLANNED | Surface real contributor needs in discovery and projects | T003, T012 |
| [T014](#t014) | W1 | Astra | RUNTIME_VERIFIED | Complete project follow reads, counts and unfollow behavior | T002 |
| [T015](#t015) | W1 | Fable | RUNTIME_VERIFIED | Add follow controls and followed-project discovery | T003, T014 |
| [T016](#t016) | W1 | Astra | PLANNED | Implement unified public search queries | T002, T012 |
| [T017](#t017) | W1 | Fable | PLANNED | Design the unified public search experience | T003, T016 |
| [T018](#t018) | W1 | Astra | PLANNED | Add transparent discovery ranking inputs | T002, T014 |
| [T019](#t019) | W1 | Fable | PLANNED | Add truthful discovery sorting and result context | T003, T016, T018 |
| [T020](#t020) | W1 | Astra | PLANNED | Project verified contribution evidence for public profiles | T002 |
| [T021](#t021) | W1 | Fable | PLANNED | Design evidence-first public contributor profiles | T002, T020 |
| [T023](#t023) | W1 | Fable | PLANNED | Design threaded project conversation | T002, T061, T062, T063, T064 |
| [T027](#t027) | W1 | Fable | Accepted | Design keyboard-first inbox triage | T002, T056 |
| [T028](#t028) | W1 | Astra | PLANNED | Expose complete public Build Jam campaign data | T002, T079, T080 |
| [T029](#t029) | W1 | Fable | PLANNED | Refine Build Jams as public campaigns and proof galleries | T002, T028 |
| [T030](#t030) | W1 | Astra | PLANNED | Complete cross-surface UI release evidence | T120, T006, T008, T011, T013, T015, T017, T019, T021, T023, T054, T027, T029, T126, T128, T129, T130, T131, T132, T135, T140 |
| [T031](#t031) | W0 | Root | Accepted | Retain verified governance foundations at integration | — |
| [T032](#t032) | W2 | Root | DECISION | Decide project poll defaults and contributed-capacity weighting rules | T031 |
| [T033](#t033) | W2 | Astra | PLANNED | Add a project governance-policy domain model and persistence | T032 |
| [T034](#t034) | W2 | Astra | PLANNED | Expose project governance-policy queries and explicit updates | T033 |
| [T035](#t035) | W2 | Fable | PLANNED | Build the project governance settings screen | T034 |
| [T036](#t036) | W2 | Astra | PLANNED | Apply project defaults during poll creation with an explicit per-poll override | T034, T035 |
| [T037](#t037) | W2 | Fable | PLANNED | Show the effective policy origin and result denominator consistently | T140 |
| [T038](#t038) | W2 | Astra | PLANNED | Prove snapshot stability across membership and policy changes | T034, T037 |
| [T039](#t039) | W2 | Astra | PLANNED | Model the full maintainer decision record | T031 |
| [T040](#t040) | W2 | Astra | PLANNED | Persist and query complete maintainer decisions atomically | T039 |
| [T041](#t041) | W2 | Fable | PLANNED | Build complete decision entry and result presentation | T040 |
| [T042](#t042) | W2 | Astra | Accepted | Wire a disabled-by-default poll-analysis service into the web host | T031 |
| [T043](#t043) | W2 | Astra | Accepted | Create an explicit review-draft request flow | T042 |
| [T044](#t044) | W2 | Fable | Accepted | Design explicit AI analysis request and recovery states | T043 |
| [T045](#t045) | W2 | Fable | RUNTIME_VERIFIED | Build the generated-draft comparison and deliberate apply step | T043, T044 |
| [T046](#t046) | W2 | Root | PLANNED | Handle AI draft provenance, usage, and stale proposal revisions | T045 |
| [T047](#t047) | W2 | Root | DEFERRED | Evaluate one approved live analysis provider against representative polls | T046 |
| [T048](#t048) | W2 | Root | Accepted | Decide the provider-charge estimate contract | T031 |
| [T049](#t049) | W2 | Astra | PLANNED | Add provider-charge estimate types and storage | T048 |
| [T050](#t050) | W2 | Astra | PLANNED | Carry provider-charge estimates through proposal create, edit, and queries | T049 |
| [T051](#t051) | W2 | Fable | PLANNED | Design provider-charge estimate editing and comparison | T050 |
| [T052](#t052) | W2 | Root | DECISION | Decide public campaign planning metadata and change semantics | T031, T048 |
| [T053](#t053) | W2 | Astra | PLANNED | Implement task planning metadata in domain, storage, and scoped queries | T052 |
| [T054](#t054) | W2 | Fable | PLANNED | Build public campaign task list, board, and planning detail | T053 |
| [T055](#t055) | W2 | Fable | PLANNED | Replace one-click proposal conversion with a reviewed planning draft | T041, T051, T053, T054 |
| [T056](#t056) | W1 | Astra | Accepted | Add actionable notification records and inbox query semantics | — |
| [T057](#t057) | W3 | Astra | PLANNED | Project ordinary collaboration events into notification records | T056, T063, T073, T074, T077, T079 |
| [T059](#t059) | W1 | Astra | PLANNED | Add per-category notification preferences and project mutes | T056 |
| [T060](#t060) | W1 | Astra | PLANNED | Add keyset message history, channel read state, and unread navigation | — |
| [T061](#t061) | W1 | Astra | PLANNED | Implement message threads and thread subscriptions | T060 |
| [T062](#t062) | W1 | Astra | PLANNED | Add persisted message reactions | T060 |
| [T063](#t063) | W1 | Astra | PLANNED | Resolve mentions into message metadata and profile links | T060, T066 |
| [T064](#t064) | W1 | Astra | PLANNED | Support message attachments with durable metadata and recovery | T060 |
| [T065](#t065) | W1 | Fable | PLANNED | Complete realtime conversation reconciliation, presence, and draft continuity | T060, T061, T062, T063, T064, T023, T127, T139 |
| [T066](#t066) | W1 | Astra | Accepted | Persist editable profile details, skills, and links | — |
| [T067](#t067) | W1 | Fable | Accepted | Add profile settings and enrich the public profile | T066 |
| [T068](#t068) | W1 | Astra | Accepted | Add organization metadata settings without role controls | — |
| [T069](#t069) | W1 | Astra | Accepted | Make organization-scoped project creation and member profile links usable | T066 |
| [T070](#t070) | W2 | Fable | RUNTIME_VERIFIED | Add task creation and revision editing for ordinary backlog work | T119, T142 |
| [T071](#t071) | W2 | Astra | RUNTIME_VERIFIED | Add task list filtering, ordering, and pagination | T053 |
| [T073](#t073) | W2 | Astra | PLANNED | Link task discussion and preserve planning activity history | T053, T061 |
| [T074](#t074) | W3 | Astra | PLANNED | Expand the GitHub pull-request cache and reconciliation read model | — |
| [T075](#t075) | W3 | Fable | PLANNED | Build the GitHub-backed pull-request review workspace | T074 |
| [T076](#t076) | W3 | Astra | PLANNED | Submit GitHub review comments and decisions only after provider confirmation | T074, T075 |
| [T077](#t077) | W3 | Astra | PLANNED | Make GitHub the authoritative release read model | — |
| [T078](#t078) | W3 | Astra | PLANNED | Add provider-confirmed release publishing and shareable release detail | T077 |
| [T079](#t079) | W1 | Astra | PLANNED | Complete Build Jam host configuration and management | — |
| [T080](#t080) | W1 | Astra | PLANNED | Complete Jam team formation, submission, judging, and results | T077, T079 |
| [T081](#t081) | W4 | Root | PAUSED | Record the confirmed private beta catalog hypothesis | — |
| [T082](#t082) | W4 | Astra | PAUSED | Make the approved plan catalog authoritative | T081 |
| [T083](#t083) | W4 | Astra | PAUSED | Add typed Lemon Squeezy checkout configuration | T081 |
| [T084](#t084) | W4 | Astra | PAUSED | Construct the billing adapter from runtime configuration | T083 |
| [T085](#t085) | W4 | Astra | PAUSED | Expose private-project checkout through AppContract | T082, T084, T146 |
| [T086](#t086) | W4 | Astra | PAUSED | Add the private-project checkout web action | T085 |
| [T087](#t087) | W4 | Fable | PAUSED | Build private-project billing settings | T082, T085, T086, T096 |
| [T088](#t088) | W4 | Astra | PAUSED | Persist provider billing accounts and lifecycle records | T081, T146 |
| [T089](#t089) | W4 | Astra | PAUSED | Normalize the supported Lemon Squeezy lifecycle | T081 |
| [T090](#t090) | W4 | Astra | PAUSED | Apply billing lifecycle state and entitlements atomically | T088, T089 |
| [T091](#t091) | W4 | Astra | PAUSED | Implement a complete mock billing state machine | T089, T090 |
| [T092](#t092) | W4 | Fable | PAUSED | Build checkout return and recovery UX | T090, T091 |
| [T093](#t093) | W4 | Astra | PAUSED | Add customer portal session integration | T084, T088 |
| [T094](#t094) | W4 | Astra | PAUSED | Implement provider reconciliation with a mock source | T088, T089, T090 |
| [T095](#t095) | W4 | Root | PAUSED | Choose the billing reconciliation scheduler | T094 |
| [T096](#t096) | W4 | Fable | PAUSED | Build subscription recovery and downgrade resolution | T090, T093 |
| [T097](#t097) | W4 | Fable | PAUSED | Expose billing activity and internal credit history | T088, T090, T138 |
| [T098](#t098) | W4 | Root | PAUSED | Configure the approved Lemon Squeezy test catalog | T081, T083, T090, T094, T146 |
| [T099](#t099) | W4 | Root | PAUSED | Run disposable Lemon Squeezy lifecycle acceptance | T092, T093, T094, T098 |
| [T100](#t100) | W4 | Astra | Accepted | Add typed PostHog runtime configuration | — |
| [T101](#t101) | W4 | Astra | PLANNED | Persist internal analytics events and delivery state | T100 |
| [T102](#t102) | W4 | Astra | PLANNED | Define and instrument the product and commercial event taxonomy | T081, T101 |
| [T103](#t103) | W4 | Root | DEFERRED | Verify PostHog ingestion and build the approved dashboards | T100, T101, T102 |
| [T104](#t104) | W4 | Astra | PLANNED | Create a local Vercel and Supabase deployment candidate | T083, T084, T100 |
| [T105](#t105) | W4 | Root | DEFERRED | Run the approved staging operations acceptance | T095, T098, T103, T104 |
| [T106](#t106) | W6 | Astra | DEFERRED | Project capacity allowance contract and persistence | — |
| [T107](#t107) | W6 | Fable | DEFERRED | Contributor allowance and initiative allocation interface | T106 |
| [T108](#t108) | W6 | Astra | DEFERRED | Project contribution totals with attributable usage | T106 |
| [T109](#t109) | W6 | Astra | DEFERRED | Task reservation against project allowance | T106 |
| [T110](#t110) | W6 | Astra | DEFERRED | Automatic eligible-task dispatch | T109 |
| [T111](#t111) | W6 | Fable | DEFERRED | Simple installable computer connector interface | T106 |
| [T112](#t112) | W6 | Astra | DEFERRED | Connector and website status continuity | T111 |
| [T113](#t113) | W6 | Astra | DEFERRED | Offline machine queue and reconnect journey | T110, T112 |
| [T114](#t114) | W6 | Fable | DEFERRED | Build room with real execution evidence | T110, T113 |
| [T115](#t115) | W6 | Astra | DEFERRED | Real Codex task adapter | T110, T112 |
| [T116](#t116) | W6 | Astra | DEFERRED | Real Claude Code task adapter | T110, T112 |
| [T117](#t117) | W6 | Astra | DEFERRED | Returned contribution through GitHub draft review | T115, T116, T074 |
| [T118](#t118) | W6 | Root | DEFERRED | Team and dedicated hosted execution scope | T106 |
| [T119](#t119) | W6 | Root | DEFERRED | Known deferred security work disposition | — |
| [T120](#t120) | W5 | Root | PLANNED | Integrated public governance acceptance journey | T001, T002 |
| [T121](#t121) | W5 | Root | PAUSED | Private-team planning acceptance journey | T051, T054, T055, T087 |
| [T122](#t122) | W5 | Root | PLANNED | Owner validation of crowdfunding and workspace quality | T120 |
| [T123](#t123) | W7 | Root | PLANNED | Exact local release candidate and reproducible build | T030, T120, T121, T122, T117, T119, T099, T103, T105, T141 |
| [T124](#t124) | W7 | Root | DECISION | Approved Vercel and Supabase production rollout | T123, T104, T105 |
| [T125](#t125) | W7 | Root | DECISION | Live product and service acceptance | T124, T099, T103, T117 |
| [T126](#t126) | W1 | Fable | PLANNED | Design notification preferences and project mutes | T059 |
| [T127](#t127) | W1 | Fable | PLANNED | Design paginated channel history and unread navigation | T060 |
| [T128](#t128) | W1 | Fable | Accepted | Design organization metadata settings | T068 |
| [T129](#t129) | W1 | Fable | Accepted | Design organization project creation and member links | T069 |
| [T130](#t130) | W3 | Fable | PLANNED | Design provider-confirmed pull review submission | T076 |
| [T131](#t131) | W3 | Fable | PLANNED | Design release authoring and detailed public release presentation | T078 |
| [T132](#t132) | W1 | Fable | PLANNED | Design Build Jam host management | T079 |
| [T135](#t135) | W1 | Fable | PLANNED | Design Jam team, submission and judging interactions | T080, T132 |
| [T138](#t138) | W4 | Astra | PAUSED | Project billing activity and internal credit history queries | T088, T090 |
| [T139](#t139) | W1 | Astra | PLANNED | Implement ordinary realtime conversation reconciliation transport | T060, T061, T062, T063, T064 |
| [T140](#t140) | W2 | Fable | PLANNED | Design project-default and per-poll policy selection | T036 |
| [T141](#t141) | W7 | Root | DECISION | Verify approved live GitHub review and release actions | T130, T131 |
| [T142](#t142) | W2 | Astra | DEFERRED | Complete deferred task revision write and query contract | T119 |
| [T143](#t143) | W1 | Astra | AUTOMATED_PASS | Save campaign story and links through the existing project-edit contract | T005 |
| [T144](#t144) | W4 | Astra | PAUSED | Implement a pure private-pricing preview calculator | T081 |
| [T145](#t145) | W6 | Astra | DEFERRED | Provide actual project-cover storage and serving | T005 |
| [T146](#t146) | W4 | Root | PAUSED | Define billable pricing settlement and allocation rules | T081, T144 |
| [T147](#t147) | W4 | Astra | PAUSED | Persist inference fee allocation and prepaid coverage | T146, T108, T088 |
| [T148](#t148) | W4 | Astra | PAUSED | Project hosted concurrency, credit and paid-runtime balances | T146, T088, T118 |
| [T149](#t149) | W1 | Fable | PLANNED | Add real campaign-cover authoring and public presentation | T006, T145 |
| [T150](#t150) | W1 | Fable | REVIEW | Refocus the landing on public crowdfunding | T003 |
| [T151](#t151) | W1 | Astra | Accepted | Download exact Markdown instructions for a saved task | T003 |
| [T152](#t152) | W1 | Fable | Accepted | Design the public task brief and download journey | T151 |
| [T153](#t153) | W4 | Astra | Accepted | Implement the confirmed public creator catalog and quote | — |
| [T154](#t154) | W1 | Fable | Accepted | Align the core product UI with public crowdfunding | T003 |
| [T155](#t155) | W1 | Fable | Accepted | Distinguish open-source crowdfunding eligibility from public project visibility | T003 |
| [T156](#t156) | W1 | Astra | IN_PROGRESS | Let MCP agents discuss work, check feedback and wait for critical decisions | — |

## Detailed tasks

<a id="t001"></a>

### T001 · Finish Discovery visual R4 in Claude Code

**W0 · Fable · RUNTIME_VERIFIED · READY**

**Dependencies:** None. **Owned resource:** discovery-ui. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** Exact11path Fable R4 integrated after different-Astra approval. Primary9tests/typecheck/build pass; root320px project/capacity/proposal journey and exact50001/unknown/0m states verified. User visual acceptance pending.

**Owned paths / expected outputs:**

- `apps/web/app/explore/page.tsx`
- `apps/web/app/projects/[projectSlug]/page.tsx`
- `apps/web/components/tanduna/Discovery*`
- `apps/web/components/tanduna/Campaign*`
- `docs/design/discovery-crowdfunding-fable-handoff.md`

**Acceptance:**

- At 1280x720, search, category controls, and at least one visually authored project entry are visible without scrolling.
- The project page makes the capacity interaction discoverable while presenting each poll option as an alternative scenario until a maintainer decision exists.
- Unknown token estimates never appear as zero, range input values match visible output exactly, and saved recommendation origin is shown without guessing.
- The accepted Fable landing baseline and compact workspace foundation remain unchanged.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/campaign-discovery.test.ts
- pnpm --filter @multiplayer/web typecheck
- pnpm --filter @multiplayer/web build
- Browser scenario: inspect /explore and /projects/neon-colony at 1280x720, 390x844, and 320x700; keyboard-select all three proposal alternatives and verify 50000, 50001, zero-developer, and unknown-estimate states.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- Exact claude-fable-5-1 at XHigh confirmed; included usage allowed, isUsingOverage false.
- R2 correctness verified; visual finding returned for differentiated covers and first-viewport project visibility.
- Frozen R3: build and9helpertests pass; differentAstra/root found mobilefirstaction below700px, storybelowfold and3of5coversidentical. SameFable resumedR4session1e29a825-7c34-4853-98f2-ab7bb7abe60d.
- R4 independent browser review: mobile primary CTA ends y=563 at 320x700 and y=576 at 390x700; five distinct scene/variant combinations; exact keyboard slider, unknown estimates, search recovery and empty console pass.
- Actual-primary browser320x700: CTA ends y563, docWidth320, five distinct scene/variant combinations. No change to original join action.

**Current worker:** Fable session 1e29a825-7c34-4853-98f2-ab7bb7abe60d. **Critic:** astra_poll_resources_critic. **Workspace:** `/Users/lsantana/Developer/tanduna-local-work/backend-continuation-20260904/fable-discovery-builder`.

<a id="t002"></a>

### T002 · Integrate the frozen 42-path community UI candidate

**W0 · Root · RUNTIME_VERIFIED · READY**

**Dependencies:** None. **Owned resource:** root-integration. **Route:** root integrator.

**Current evidence:** community-ui-critic-r3 is the latest frozen community candidate; root reports that integration is in progress. It is not yet the primary-checkout result.

**Owned paths / expected outputs:**

- `apps/web/app/`
- `apps/web/components/tanduna/`
- `apps/web/lib/`
- `apps/web/tests/`
- `docs/design/`

**Acceptance:**

- The frozen community-ui-critic-r3 diff is integrated without overwriting unrelated dirty Wave 2 work.
- The accepted Fable landing baseline remains byte-for-byte or behaviorally equivalent unless a demonstrated integration conflict requires a narrow repair.
- All integrated routes use the current viewer-scoped AppContract reads and preserve existing mutation behavior.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web typecheck
- pnpm --filter @multiplayer/web lint
- pnpm --filter @multiplayer/web build
- Browser scenario: smoke every integrated public, app, project, organization, Jam, proposal, list, and utility route at desktop and 390px, recording HTTP, console, and navigation failures.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- 42/42 files match community-ui-critic-r3 after contextual integration.
- Actual-primary web build PASS; 66/66 exact form tests PASS.
- Primary3100 analysis update saved revision3; inbox empty rendering verified. Frozen candidate additionally passed mobile organizations, poll/analysis/Jam draft recovery, retry and reload persistence.

<a id="t003"></a>

### T003 · Integrate Discovery R4 over the community foundation

**W0 · Root · RUNTIME_VERIFIED · DEPENDENCY**

**Dependencies:** T001, T002. **Owned resource:** root-integration. **Route:** root integrator.

**Current evidence:** Exact11path Fable R4 integrated after different-Astra approval. Primary9tests/typecheck/build pass; root320px project/capacity/proposal journey and exact50001/unknown/0m states verified. User visual acceptance pending.

**Owned paths / expected outputs:**

- `apps/web/app/explore/page.tsx`
- `apps/web/app/projects/[projectSlug]/page.tsx`
- `apps/web/components/tanduna/Discovery*`
- `apps/web/components/tanduna/Campaign*`
- `apps/web/lib/campaign-discovery.ts`
- `apps/web/tests/campaign-discovery.test.ts`

**Acceptance:**

- Fable's frozen Discovery R4 lands on the integrated Frame, tokens, labels, and route wrappers without reintroducing the rejected R1 or R2 composition.
- The original public join server action remains behaviorally unchanged and revalidates the public project, workspace layout, and app home only after the authoritative write.
- Public OPEN_SOURCE projects receive campaign treatment; other visible kinds keep their actual labels.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/campaign-discovery.test.ts
- pnpm --filter @multiplayer/web typecheck
- pnpm --filter @multiplayer/web build
- Browser scenario: follow Explore to Neon Colony, jump to the capacity preview, return to its proposal, and verify every link uses an existing route.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- Actual-primary browser320x700: CTA ends y563, docWidth320, five distinct scene/variant combinations. No change to original join action.

<a id="t005"></a>

### T005 · Expose truthful campaign media and story metadata

**W1 · Astra · AUTOMATED_PASS · DEPENDENCY**

**Dependencies:** T002. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** Corrected13path campaign read projection integrated; root ordinary file5/Pg2 and server/db/web typechecks pass. Local/memory cover URLs remain unresolved/null; actual media serving is T145.

**Owned paths / expected outputs:**

- `packages/db/src/schema.ts`
- `packages/db/migrations/0032_project_campaign_content.sql`
- `packages/server/src/models.ts`
- `packages/server/src/project-campaign.ts`
- `packages/server/src/query-types.ts`
- `packages/server/src/contract.ts`
- `packages/server/src/app-queries.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/economy.ts`
- `packages/server/src/pg/app.ts`
- `packages/server/tests/project-campaign-content.test.ts`
- `packages/server/tests/pg/project-campaign-content.pg.test.ts`
- `apps/web/lib/scoped.ts`

**Acceptance:**

- Existing viewer-scoped reads expose stored project links and structured story sections. A cover is resolved only with an existing image and a usable serving URL; unsupported current adapters explicitly yield null.
- A missing cover or story section remains null and does not produce an invented image, feature, or outcome.
- Both file and PostgreSQL AppContract implementations return the same public shape.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/project-campaign-content.test.ts
- TEST_PG=1 pnpm --filter @multiplayer/server exec vitest run tests/pg/project-campaign-content.pg.test.ts --fileParallelism=false
- pnpm --filter @multiplayer/server typecheck

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- R1 file 4/Pg 3 and typechecks passed but independent actual-adapter probe falsified cover resolution.
- R2 file 6/Pg 3 pass in builder; current local media-serving prerequisite is tracked separately in T145.
- Different-Astra corrected adapter review approved. Root reproduced ordinary data suites only; new scope-denial tests excluded. Task DB dropped, remaining0. Migration0032 exists; next preview build applies it.

**Current worker:** astra_organizations_ui. **Critic:** astra_jams_ui. **Workspace:** `/Users/lsantana/Developer/tanduna-local-work/backend-continuation-20260904/scratch/project-campaign-builder`.

<a id="t006"></a>

### T006 · Build campaign story and link authoring UI

**W1 · Fable · AUTOMATED_PASS · READY**

**Dependencies:** T003, T005, T143. **Owned resource:** frontend-discovery. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** The /p/[projectSlug]/story editor/action and project-story-form helper already exist. Root compared nine core story/mutation paths in main2e5669e6 to recordedR22d785c045 byte-for-byte; ProjectStoryForm only shortens one related-link hint. R22 evidence records12+4 local production-build PostgreSQL browser groups for save/order/remove/reload/public readback, conflicts and native/abort/lost-response recovery at1440/390/320. Current R31 candidate full709web run includes10passing story-form tests. Shared public display has later media/copy integration; this reconciliation does not rerun its complete current story flow or establish hosted owner saves/user acceptance. The former absent-editor/cover claim is superseded; no duplicate editor is needed.

**Owned paths / expected outputs:**

- `apps/web/app/p/[projectSlug]/story/page.tsx`
- `apps/web/app/p/[projectSlug]/story/actions.ts`
- `apps/web/components/tanduna/ProjectStoryForm.tsx`
- `apps/web/lib/project-story-form.ts`
- `apps/web/tests/project-story-form.test.ts`
- `apps/web/app/projects/[projectSlug]/page.tsx`
- `apps/web/components/tanduna/CampaignProject.tsx`

**Acceptance:**

- A maintainer can author story sections and project links with field-level recovery and truthful preview.
- Critical text remains live HTML; unknown content stays explicit. Actual cover upload is T149 after T145.
- Saving updates the authoritative project read before showing success.
- The public page reads and renders saved structured story sections and links, with legacy description fallback; the editor is not a disconnected storage form.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/project-story-form.test.ts
- pnpm --filter @multiplayer/web typecheck
- Browser: save, reorder, clear and recover a failed story/link save without losing fields, then verify public readback at desktop and 390px.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- docs/handoffs/remote-review/20260906-campaign-story-ui-review.md
- docs/handoffs/remote-review/20260906-story-images-integration.md
- docs/handoffs/remote-review/20260906-r22-release.md
- docs/handoffs/remote-review/20260907-story-evidence-reconciliation.md

<a id="t007"></a>

### T007 · Add durable public roadmap waves and initiative records

**W1 · Astra · IN_PROGRESS · READY**

**Dependencies:** T002. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** Immutable published plans, named wave IDs/order and scoped plan queries already exist. Root reproduced200/1000-task whole-plan responses of1,090,927/5,446,347 JSON bytes in synthetic native fixtures; generic task pages preserve metadata but do not traverse one frozen plan. An isolated additive header/frozen-task paging backend is in progress, without UI, migration or review-format changes. Independent initiative lifecycle and normative wave outcomes/criteria remain unfinished; no full acceptance or production performance claim.

**Owned paths / expected outputs:**

- `packages/db/src/schema.ts`
- `packages/db/migrations/`
- `packages/server/src/models.ts`
- `packages/server/src/query-types.ts`
- `packages/server/src/contract.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/`

**Acceptance:**

- Roadmap items have durable IDs, explicit status, ordering, description, provenance, and an optional link to a decided proposal.
- Proposal alternatives do not become roadmap items until a separate maintainer-authorized transition records the accepted option.
- Public queries return only roadmap items visible for that project and preserve unknown resource estimates as null.
- Wave records have stable IDs, order, outcomes and acceptance criteria; actual tasks link to a wave without duplicating task identity. Support200-1000task campaign plans through bounded queries.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/project-roadmap.test.ts
- TEST_PG=1 pnpm --filter @multiplayer/server exec vitest run tests/pg/project-roadmap.pg.test.ts --fileParallelism=false
- pnpm --filter @multiplayer/server typecheck

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- docs/handoffs/remote-review/20260906-roadmap-continuity.md

**Current worker:** original_orders_audit, bounded Astra backend packet. **Critic:** Assigned after freeze. **Workspace:** `/tmp/tanduna-t007-bounded-reads-2211`.

<a id="t008"></a>

### T008 · Design the accepted roadmap and scenario boundary

**W1 · Fable · PLANNED · DEPENDENCY**

**Dependencies:** T003, T007. **Owned resource:** frontend-discovery. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** Bounded frozen published-roadmap consumer is locally implemented and browser verified for200/1000task plans, independent paging, immutable review/reference content and keyboard/mobile/no-JS recovery. See docs/handoffs/remote-review/20260907-bounded-roadmap-consumer.md. Full accepted-work/scenario and linked-decision acceptance remains incomplete; not deployed.

**Owned paths / expected outputs:**

- `apps/web/app/projects/[projectSlug]/page.tsx`
- `apps/web/app/p/[projectSlug]/roadmap/page.tsx`
- `apps/web/components/tanduna/CampaignRoadmap*`
- `apps/web/tests/campaign-roadmap.test.ts`

**Acceptance:**

- The public project page visually separates accepted roadmap work from undecided proposal alternatives.
- Each roadmap item displays its actual status and provenance; no cumulative completion or funding total is derived from proposal estimates.
- Keyboard and mobile users can inspect the linked decision and return to the roadmap.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/campaign-roadmap.test.ts
- pnpm --filter @multiplayer/web typecheck
- Browser scenario: compare a discussion proposal, a rejected option, and one accepted roadmap item at 1280px, 390px, and 320px; verify only the accepted item appears in the roadmap.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- docs/handoffs/remote-review/20260907-bounded-roadmap-consumer.md

<a id="t009"></a>

### T009 · Decide the public sponsorship and resource-commitment contract

**W1 · Root · PLANNED · DECISION**

**Dependencies:** None. **Owned resource:** root-integration. **Route:** root integrator.

**Current evidence:** The product direction authorizes sponsorship and contributed capacity in principle, but the public unit, attribution consent, and commitment lifecycle needed by campaign UI are not yet decided.

**Owned paths / expected outputs:**

- `docs/product/2026-09-04-capacity-direction.md`
- `docs/product/product-spec.md`
- `docs/adr/`

**Acceptance:**

- The owner records which non-equity resources may be committed publicly, their units, lifecycle states, revocation behavior, and who may see contributor attribution.
- The decision distinguishes a hypothetical proposal estimate from capacity actually authorized or sponsorship actually recorded.
- The decision states whether public attribution is opt-in and how anonymous or organization attribution behaves.

**Tests and runtime proof:**

- Decision scenario: map one anonymous sponsor, one named sponsor, one revoked commitment, and one estimate-only proposal without displaying a fake funded total.
- Decision scenario: verify that no provider credits are described as transferable balances and no sponsorship is described as an investment.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Decision / boundary:** Lucas must select the public sponsorship units and attribution/consent rules before totals, supporter identity, or allocation can appear in campaign UI.

<a id="t010"></a>

### T010 · Implement sponsorship and resource-summary read models

**W1 · Astra · PLANNED · DEFERRED**

**Dependencies:** T002, T009, T106, T108. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** The current schema has Treasury entries and notifications but no sponsorship or sponsorship-allocation tables or public resource-summary contract.

**Owned paths / expected outputs:**

- `packages/db/src/schema.ts`
- `packages/db/migrations/`
- `packages/domain/src/treasury.ts`
- `packages/server/src/models.ts`
- `packages/server/src/query-types.ts`
- `packages/server/src/contract.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/`

**Acceptance:**

- Authoritative sponsorship and commitment records implement the selected units, lifecycle, allocation, and attribution consent.
- Public summaries exclude revoked, private, or non-consented attribution while keeping aggregate semantics exact.
- Unknown or unavailable amounts remain null and duplicate writes cannot inflate a summary.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/project-sponsorship.test.ts
- TEST_PG=1 pnpm --filter @multiplayer/server exec vitest run tests/pg/project-sponsorship.pg.test.ts --fileParallelism=false
- pnpm --filter @multiplayer/server typecheck

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Decision / boundary:** Real contribution commitments require the deferred authoritative allowance and usage lifecycle.

<a id="t011"></a>

### T011 · Design truthful campaign support and attribution UI

**W1 · Fable · PLANNED · DEPENDENCY**

**Dependencies:** T003, T010. **Owned resource:** frontend-discovery. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** Current discovery correctly avoids funding totals and supporter claims. It has no support action or attribution because no authoritative support data exists.

**Owned paths / expected outputs:**

- `apps/web/app/projects/[projectSlug]/page.tsx`
- `apps/web/app/p/[projectSlug]/resources/page.tsx`
- `apps/web/components/tanduna/CampaignSupport*`
- `apps/web/tests/campaign-support.test.ts`

**Acceptance:**

- Campaign support UI displays only authoritative committed, allocated, fulfilled, or revoked states defined by T009 and returned by T010.
- Supporter attribution follows consent and the interface uses non-equity language.
- A project with no support records receives an ordinary empty state without a zero-percent progress theater or inert contribute button.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/campaign-support.test.ts
- pnpm --filter @multiplayer/web typecheck
- Browser scenario: inspect no-record, anonymous, named, allocated, fulfilled, and revoked support states at desktop and 390px; compare all displayed totals to the API response.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t012"></a>

### T012 · Add project needs and contributor-opportunity queries

**W1 · Astra · PLANNED · DEPENDENCY**

**Dependencies:** T002. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** The master contract names project_needs and open-needs discovery, but neither schema nor AppContract query exists in the frozen community candidate.

**Owned paths / expected outputs:**

- `packages/db/src/schema.ts`
- `packages/db/migrations/`
- `packages/server/src/query-types.ts`
- `packages/server/src/contract.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/`

**Acceptance:**

- Projects can publish structured needs with kind, status, skills, summary, and an existing destination route.
- Public discovery returns only open needs for visible projects; private needs stay absent from public results.
- Closing or filling a need removes it from open-opportunity filters without deleting its history.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/project-needs.test.ts
- TEST_PG=1 pnpm --filter @multiplayer/server exec vitest run tests/pg/project-needs.pg.test.ts --fileParallelism=false
- pnpm --filter @multiplayer/server typecheck

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t013"></a>

### T013 · Surface real contributor needs in discovery and projects

**W1 · Fable · PLANNED · DEPENDENCY**

**Dependencies:** T003, T012. **Owned resource:** frontend-discovery. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** Explore currently filters only project kind and category. No real open-needs signal is available, so campaign cards correctly make no seeking-contributors claim.

**Owned paths / expected outputs:**

- `apps/web/app/explore/page.tsx`
- `apps/web/app/projects/[projectSlug]/page.tsx`
- `apps/web/components/tanduna/DiscoveryNeeds*`
- `apps/web/tests/discovery-needs.test.ts`

**Acceptance:**

- Visitors can filter for projects with open needs and see the need type and required skills on the campaign entry.
- Every need links to a real task, proposal, conversation, or project destination returned by the server.
- Projects without open needs are not labeled as seeking contributors.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/discovery-needs.test.ts
- pnpm --filter @multiplayer/web typecheck
- Browser scenario: filter Explore by one open need and one skill, open its destination, close the need through test setup, and verify it disappears after refresh.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t014"></a>

### T014 · Complete project follow reads, counts and unfollow behavior

**W1 · Astra · RUNTIME_VERIFIED · DEPENDENCY**

**Dependencies:** T002. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** Follow-state reads/unfollow implemented using existing durable follows; root file1/Postgres1 and web5 pass. No migration or follower count display. Existing controls and memberships preserved. Bounded ordinary behavior verified; no excluded suites.

**Owned paths / expected outputs:**

- `packages/db/src/schema.ts`
- `packages/db/migrations/`
- `packages/server/src/query-types.ts`
- `packages/server/src/contract.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/`

**Acceptance:**

- A viewer-scoped contract can follow, unfollow, and read their follow state for a visible project.
- Public follower counts, if exposed, derive from durable unique follows and do not include blocked, deleted, or duplicate records.
- Following remains separate from project membership and builder capability.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/project-follows.test.ts
- TEST_PG=1 pnpm --filter @multiplayer/server exec vitest run tests/pg/project-follows.pg.test.ts --fileParallelism=false
- pnpm --filter @multiplayer/server typecheck

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- docs/handoffs/remote-review/2026-09-05-r5-collaboration-review.md

<a id="t015"></a>

### T015 · Add follow controls and followed-project discovery

**W1 · Fable · RUNTIME_VERIFIED · DEPENDENCY**

**Dependencies:** T003, T014. **Owned resource:** frontend-discovery. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** Follow/unfollow and followedPUBLICprojects Home list implemented. Separate membership/follow reads, actual rows, cachedHome invalidation, keyboard/navigation/reload and1440/390/320 runtime passed independently/root. Query preserves existing search visibility; no event/update feed or scalability claim. Next deployment pending; fullroadmap task not treated as complete.

**Owned paths / expected outputs:**

- `apps/web/app/projects/[projectSlug]/page.tsx`
- `apps/web/app/app/page.tsx`
- `apps/web/components/tanduna/ProjectFollow*`
- `apps/web/tests/project-follow.test.ts`

**Acceptance:**

- A signed-in viewer can follow or unfollow a visible project with authoritative confirmation and clear recovery on failure.
- Follow and Join remain distinct actions with distinct consequences.
- The app home can show followed-project updates only when the query returns them.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/project-follow.test.ts
- pnpm --filter @multiplayer/web typecheck
- Browser scenario: follow and unfollow a public project, verify persistence after reload, and confirm membership does not change.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- docs/handoffs/remote-review/2026-09-05-r5-collaboration-review.md
- docs/handoffs/remote-review/2026-09-05-followed-home-review.md

<a id="t016"></a>

### T016 · Implement unified public search queries

**W1 · Astra · PLANNED · DEPENDENCY**

**Dependencies:** T002, T012. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** searchProjects matches only projects. The required /search route and cross-entity public search contract do not exist.

**Owned paths / expected outputs:**

- `packages/db/src/schema.ts`
- `packages/db/migrations/`
- `packages/server/src/query-types.ts`
- `packages/server/src/contract.ts`
- `packages/server/src/app-queries.ts`
- `packages/server/src/pg/`
- `apps/web/lib/scoped.ts`

**Acceptance:**

- One cursor-paginated public search contract returns typed results for projects, profiles, needs, public tasks, public proposals, releases, and Build Jams.
- Query, category, technology, and open-needs filters work consistently across file and PostgreSQL implementations.
- Every result includes a canonical destination and inaccessible project data is absent rather than redacted in place.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/public-search.test.ts
- TEST_PG=1 pnpm --filter @multiplayer/server exec vitest run tests/pg/public-search.pg.test.ts --fileParallelism=false
- pnpm --filter @multiplayer/server typecheck

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t017"></a>

### T017 · Design the unified public search experience

**W1 · Fable · PLANNED · DEPENDENCY**

**Dependencies:** T003, T016. **Owned resource:** frontend-discovery. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** The route inventory requires /search, but the route is absent. Explore currently searches only project fields.

**Owned paths / expected outputs:**

- `apps/web/app/search/page.tsx`
- `apps/web/components/tanduna/PublicSearch*`
- `apps/web/tests/public-search.test.ts`

**Acceptance:**

- The /search route groups typed results without making one entity look like another and preserves the active query and filters in the URL.
- Pagination, no-results, recoverable error, and long-content states are usable at desktop, 390px, and 320px.
- All result links come from the canonical destination returned by T016.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/public-search.test.ts
- pnpm --filter @multiplayer/web typecheck
- pnpm --filter @multiplayer/web build
- Browser scenario: search one term returning every supported entity type, paginate results, clear filters, and verify keyboard focus and URL restoration.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t018"></a>

### T018 · Add transparent discovery ranking inputs

**W1 · Astra · PLANNED · DEPENDENCY**

**Dependencies:** T002, T014. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** The domain contains a trending module, but Explore does not receive transparent score inputs or the required sort choices from its search contract.

**Owned paths / expected outputs:**

- `packages/db/src/schema.ts`
- `packages/db/migrations/`
- `packages/domain/src/trending.ts`
- `packages/server/src/query-types.ts`
- `packages/server/src/contract.ts`
- `packages/server/src/pg/`

**Acceptance:**

- Trending inputs use unique contributors, accepted contributions, releases, proposal participation, meaningful follows, and recency with stored input provenance.
- Repeated messages or repeated events from one actor do not inflate rank.
- Newest, recently shipped, relevant, and seeking-contributors sorts are separately queryable and never presented as funding popularity.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/domain exec vitest run tests/trending.test.ts
- pnpm --filter @multiplayer/server exec vitest run tests/discovery-ranking.test.ts
- TEST_PG=1 pnpm --filter @multiplayer/server exec vitest run tests/pg/discovery-ranking.pg.test.ts --fileParallelism=false

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t019"></a>

### T019 · Add truthful discovery sorting and result context

**W1 · Fable · PLANNED · DEPENDENCY**

**Dependencies:** T003, T016, T018. **Owned resource:** frontend-discovery. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** Explore preserves search, kind, and category only. No server-backed sorting or ranking explanation is rendered.

**Owned paths / expected outputs:**

- `apps/web/app/explore/page.tsx`
- `apps/web/components/tanduna/DiscoverySort*`
- `apps/web/tests/discovery-sort.test.ts`

**Acceptance:**

- Visitors can choose relevant, trending, newest, recently shipped, or seeking contributors with the choice preserved in the URL.
- Each result explains the facts relevant to the chosen sort without exposing an opaque global score.
- Changing sort retains compatible filters and returns focus to the result heading.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/discovery-sort.test.ts
- pnpm --filter @multiplayer/web typecheck
- Browser scenario: switch through all sort modes with seeded ties and empty states, reload each URL, and verify ordering matches the returned server order.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t020"></a>

### T020 · Project verified contribution evidence for public profiles

**W1 · Astra · PLANNED · DEPENDENCY**

**Dependencies:** T002. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** PublicProfileView currently exposes username, displayName, bio, and projects only. No verified contribution evidence or consent-aware private badge projection exists.

**Owned paths / expected outputs:**

- `packages/db/src/schema.ts`
- `packages/db/migrations/`
- `packages/server/src/query-types.ts`
- `packages/server/src/contract.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/`

**Acceptance:**

- Public profile queries return evidence-linked founded projects, shipped releases, accepted contributions, accepted reviews, completed tasks, and endorsements only when authoritative records exist.
- Private-project evidence is absent unless both sides have an explicit consent record for the permitted badge or anonymized fact.
- Reliability percentages remain null until the configured minimum sample is met.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/public-contribution-evidence.test.ts
- TEST_PG=1 pnpm --filter @multiplayer/server exec vitest run tests/pg/public-contribution-evidence.pg.test.ts --fileParallelism=false
- pnpm --filter @multiplayer/server typecheck

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t021"></a>

### T021 · Design evidence-first public contributor profiles

**W1 · Fable · PLANNED · DEPENDENCY**

**Dependencies:** T002, T020. **Owned resource:** frontend-discovery. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** The frozen community UI improves the existing sparse profile route, but it can render only the thin PublicProfileView returned today.

**Owned paths / expected outputs:**

- `apps/web/app/u/[username]/page.tsx`
- `apps/web/components/tanduna/PublicProfile*`
- `apps/web/tests/public-profile.test.ts`

**Acceptance:**

- Profiles lead with identity, bio, project work, and verifiable contribution records rather than an invented universal score.
- Each evidence item links to its permitted source record and private-project information follows the consent projection.
- Sparse, new, and long-history profiles remain legible at desktop, 390px, and 320px.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/public-profile.test.ts
- pnpm --filter @multiplayer/web typecheck
- Browser scenario: inspect empty, sparse, and evidence-rich profiles; open every evidence link and confirm no private project name appears in anonymous markup.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t023"></a>

### T023 · Design threaded project conversation

**W1 · Fable · PLANNED · DEPENDENCY**

**Dependencies:** T002, T061, T062, T063, T064. **Owned resource:** frontend-discovery. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** The community candidate provides a compact channel and recoverable composer, but it has no thread route or social interaction UI beyond posting a flat message.

**Owned paths / expected outputs:**

- `apps/web/app/p/[projectSlug]/channels/[channelId]/page.tsx`
- `apps/web/app/p/[projectSlug]/threads/[threadId]/page.tsx`
- `apps/web/components/tanduna/ThreadedConversation*`
- `apps/web/tests/threaded-conversation.test.ts`

**Acceptance:**

- Users can open a message thread, reply, react, inspect mentions and attachment metadata, and return to the exact channel position.
- Realtime arrivals do not duplicate messages or steal focus, and stale or reconnecting presence is labeled accurately.
- Empty threads, long messages, nested reply context, and mobile full-screen thread navigation remain usable.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/threaded-conversation.test.ts
- pnpm --filter @multiplayer/web typecheck
- Browser scenario: open a thread, send a reply, add and remove a reaction, receive one realtime message, reconnect after an offline interval, and verify no duplicates at desktop, 390px, and 320px.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t027"></a>

### T027 · Design keyboard-first inbox triage

**W1 · Fable · RUNTIME_VERIFIED · NONE**

**Dependencies:** T002, T056. **Owned resource:** inbox-ui. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** R2 integrated. Root 26 ordinary tests and production build PASS; excluded one URL-security case under owner scope. Actual primary: keyboard Mark read retains focus on updated button; reload preserves state; select-two archive confirms success and saved Archived rows; 320px width has no overflow. Exactly two disposable notifications removed, remaining0. Different Astra verified correction and error/retry/partial archive fixtures.

**Owned paths / expected outputs:**

- `apps/web/app/app/inbox/page.tsx`
- `apps/web/components/tanduna/InboxTriage.tsx`
- `apps/web/components/tanduna/InboxTriage.module.css`
- `apps/web/lib/inbox-triage.ts`
- `apps/web/tests/inbox-triage.test.ts`
- `docs/design/fable-inbox-handoff.md`

**Acceptance:**

- Users can filter, open, mark read or unread, and bulk archive supported notification categories without losing selection or focus.
- Success appears only after authoritative mutation confirmation and failures preserve pending selections.
- Unread state, long titles, empty filters, and pagination remain usable at desktop, 390px, and 320px.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/inbox-triage.test.ts -t '^(?!.*links only same-site paths).*$'
- pnpm --filter @multiplayer/web typecheck
- Browser scenario: keyboard-select multiple notifications, archive them, recover from one rejected mutation, reload, and verify read state and destinations.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Current worker:** Fable5.1XHigh via Claude Code. **Critic:** astra_inbox_treasury_ui. **Workspace:** `/Users/lsantana/Developer/tanduna-local-work/backend-continuation-20260904/scratch/fable-inbox-builder`.

<a id="t028"></a>

### T028 · Expose complete public Build Jam campaign data

**W1 · Astra · PLANNED · DEPENDENCY**

**Dependencies:** T002, T079, T080. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** JamDetailView exposes a Jam summary, tracks, and gallery items. Public rules, sponsor attribution, participating projects, judging criteria, and release-backed proof are not in the current query shape.

**Owned paths / expected outputs:**

- `packages/db/src/schema.ts`
- `packages/db/migrations/`
- `packages/server/src/query-types.ts`
- `packages/server/src/contract.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/`

**Acceptance:**

- Public Jam detail returns tracks, rules, schedule, eligible projects, consented sponsor attribution, and release-backed submissions.
- Submission judging criteria and score components are returned only when public by Jam state.
- Missing sponsor, prize, demo, or score data remains absent and never becomes a generated marketing claim.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/public-jam-detail.test.ts
- TEST_PG=1 pnpm --filter @multiplayer/server exec vitest run tests/pg/public-jam-detail.pg.test.ts --fileParallelism=false
- pnpm --filter @multiplayer/server typecheck

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t029"></a>

### T029 · Refine Build Jams as public campaigns and proof galleries

**W1 · Fable · PLANNED · DEPENDENCY**

**Dependencies:** T002, T028. **Owned resource:** frontend-discovery. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** The accepted Jam stream improves directory, detail, gallery, and creation presentation using current data, but the richer sponsor/rules/project proof contract required by the master prompt is absent.

**Owned paths / expected outputs:**

- `apps/web/app/jams/page.tsx`
- `apps/web/app/jams/[jamSlug]/page.tsx`
- `apps/web/app/jams/[jamSlug]/submissions/page.tsx`
- `apps/web/components/tanduna/JamCampaign*`
- `apps/web/tests/jam-campaign.test.ts`

**Acceptance:**

- Jam discovery clearly presents schedule, tracks, and actual participation state without fabricated countdown urgency.
- Jam detail separates rules, projects, sponsors, and registration, and the gallery links submissions to their real release and demo evidence.
- No sponsor, prize, judging, winner, or playable-demo claim appears without matching returned data.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/jam-campaign.test.ts
- pnpm --filter @multiplayer/web typecheck
- Browser scenario: inspect upcoming, active, ended, no-sponsor, no-submission, and release-backed submission states at desktop, 390px, and 320px.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t030"></a>

### T030 · Complete cross-surface UI release evidence

**W1 · Astra · PLANNED · DEPENDENCY**

**Dependencies:** T120, T006, T008, T011, T013, T015, T017, T019, T021, T023, T054, T027, T029, T126, T128, T129, T130, T131, T132, T135, T140. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** Individual local streams have focused checks, and the community candidate has critic evidence. No one frozen integrated candidate has end-to-end multi-viewport evidence for the complete pending UI roadmap.

**Owned paths / expected outputs:**

- `apps/web/app/`
- `apps/web/components/tanduna/`
- `apps/web/tests/`
- `docs/product/visual-qa.md`
- `docs/design/FABLE-UI-REBUILD-HANDOFF.md`

**Acceptance:**

- Every included public and community route has rendered desktop, 390px, and 320px evidence for primary, empty, long-content, permission-aware, and recoverable-error states that the route can actually produce.
- Keyboard traversal, focus visibility, headings, landmarks, control labels, reduced motion, console, and failed network requests are checked across the full public-to-workspace journey.
- The accepted Fable landing remains intact and public campaign creativity transitions coherently into the compact workspace.
- The final report names every untested external or production condition and makes no deployed, production-ready, or owner-accepted claim without matching evidence.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web typecheck
- pnpm --filter @multiplayer/web lint
- pnpm --filter @multiplayer/web build
- pnpm --filter @multiplayer/web exec playwright test tests/e2e/public-community.spec.ts --project=chromium
- Browser scenario: complete Explore, campaign, roadmap, support, follow, search, profile, release, task, inbox, and Jam journeys with keyboard-only input at 1280x720, 390x844, and 320x700; inspect accessibility, console, and network results.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t031"></a>

### T031 · Retain verified governance foundations at integration

**W0 · Root · RUNTIME_VERIFIED · READY**

**Dependencies:** None. **Owned resource:** root-integration. **Route:** root integrator.

**Current evidence:** Accepted source and focused integration/runtime evidence already exist; retained here as the completed dependency anchor, not another reimplementation task.

**Owned paths / expected outputs:**

- `packages/domain/tests/governance.test.ts`
- `packages/domain/tests/poll-resources.test.ts`
- `packages/server/tests/structured-polls.test.ts`
- `packages/server/tests/poll-resources.test.ts`
- `packages/server/tests/proposal-analysis-update.test.ts`
- `apps/web/tests/poll-form.test.ts`
- `apps/web/tests/poll-developer-form.test.ts`
- `apps/web/tests/proposal-analysis-form.test.ts`

**Acceptance:**

- The combined candidate preserves structured option identity and order, weighted snapshots, developer-minute estimates, analysis edits, and legacy equal ballots.
- Unknown estimates remain null, explicit zero remains zero, and no recommendation is described as a vote, decision, or saved result before persistence.
- The canonical roadmap records these behaviors as implemented foundations and does not reopen them as feature tasks.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/domain exec vitest run tests/governance.test.ts tests/poll-resources.test.ts
- pnpm --filter @multiplayer/server exec vitest run tests/structured-polls.test.ts tests/poll-resources.test.ts tests/proposal-analysis-update.test.ts
- pnpm --filter @multiplayer/web exec vitest run tests/poll-form.test.ts tests/poll-developer-form.test.ts tests/proposal-analysis-form.test.ts

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- Existing approved domain12, file8, PostgreSQL6 checks and root browser evidence cover the integrated resource/analysis foundations.
- Current integrated web66 tests and build passed; no ceremonial broad-suite rerun is required.

<a id="t032"></a>

### T032 · Decide project poll defaults and contributed-capacity weighting rules

**W2 · Root · PLANNED · DECISION**

**Dependencies:** T031. **Owned resource:** root-integration. **Route:** root integrator.

**Current evidence:** Per-poll role and tenure weights plus snapshotting are implemented. Contribution weighting remains fixed at zero because no verified contribution source or owner-approved defaults exist.

**Owned paths / expected outputs:**

- `docs/product/2026-09-04-capacity-direction.md`
- `docs/product/product-spec.md`
- `docs/product/governance-policy.md`

**Acceptance:**

- The decision defines default base, role, tenure, contribution, component-cap, and total-cap behavior without inferring contribution from account spending.
- The decision states which project roles are eligible, when membership tenure begins, and what happens when contribution evidence is unavailable.
- The decision preserves a fixed inspectable snapshot when voting opens and keeps public-project participation free.

**Tests and runtime proof:**

- Scenario review: calculate three representative voter weights from the written formula, including component and total caps.
- Scenario review: a project with no verified contribution source produces contribution weight 0 and labels that component unavailable.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Decision / boundary:** Lucas must approve exact defaults, eligibility, caps, and the evidence source for contributed capacity before implementation.

<a id="t033"></a>

### T033 · Add a project governance-policy domain model and persistence

**W2 · Astra · PLANNED · DEPENDENCY**

**Dependencies:** T032. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** Poll policy currently lives on each proposal. There is no project-level governance-policy record or migration.

**Owned paths / expected outputs:**

- `packages/domain/src/governance.ts`
- `packages/domain/tests/governance-policy.test.ts`
- `packages/db/src/schema.ts`
- `packages/db/migrations/NEXT_project_governance_policy.sql`
- `packages/server/tests/pg/project-governance-policy.pg.test.ts`

**Acceptance:**

- A project stores one validated policy using the approved defaults and integer caps.
- Existing projects migrate to an explicit equivalent of today's equal-weight behavior unless the decision specifies another safe default.
- File and PostgreSQL representations round-trip the same normalized policy without changing existing proposal snapshots.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/domain exec vitest run tests/governance-policy.test.ts
- TEST_PG=1 pnpm --filter @multiplayer/server exec vitest run tests/pg/project-governance-policy.pg.test.ts --fileParallelism=false

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t034"></a>

### T034 · Expose project governance-policy queries and explicit updates

**W2 · Astra · PLANNED · DEPENDENCY**

**Dependencies:** T033. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** AppContract supports proposal creation, opening, voting, decisions, and analysis updates, but has no project-policy query or mutation.

**Owned paths / expected outputs:**

- `packages/server/src/contract.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/app.ts`
- `packages/server/src/pg/governance.ts`
- `packages/server/src/app-queries.ts`
- `packages/server/src/query-types.ts`
- `packages/server/tests/governance-policy.test.ts`

**Acceptance:**

- AppContract exposes the current project policy and a mutation that replaces it atomically after domain validation.
- Both storage backends return the saved normalized policy and a meaningful updated timestamp or revision.
- Changing project defaults never mutates a poll whose voter snapshot has already been frozen.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/governance-policy.test.ts
- TEST_PG=1 pnpm --filter @multiplayer/server exec vitest run tests/pg/project-governance-policy.pg.test.ts --fileParallelism=false

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t035"></a>

### T035 · Build the project governance settings screen

**W2 · Fable · PLANNED · DEPENDENCY**

**Dependencies:** T034. **Owned resource:** frontend-workspace. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** The proposal form can author one poll policy, but there is no project settings surface for reusable defaults.

**Owned paths / expected outputs:**

- `apps/web/app/p/[projectSlug]/settings/governance/page.tsx`
- `apps/web/components/tanduna/GovernancePolicyForm.tsx`
- `apps/web/lib/governance-policy-form.ts`
- `apps/web/tests/governance-policy-form.test.ts`
- `docs/design/governance-policy-fable-handoff.md`

**Acceptance:**

- The screen explains eligibility, each weight component, caps, and snapshot timing in plain language before saving.
- Validation and transport failures retain every field, focus an inline alert, and never claim a save whose result is unknown.
- The saved view uses the existing Linear visual system and remains usable at desktop, 390px, and 320px without horizontal overflow.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/governance-policy-form.test.ts
- Browser scenario: change a cap, force validation and transport failures, then save and reload the exact persisted policy at 1440px, 390px, and 320px.
- Keyboard scenario: traverse, edit, submit, follow error links, and return to the project without pointer input.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t036"></a>

### T036 · Apply project defaults during poll creation with an explicit per-poll override

**W2 · Astra · PLANNED · DEPENDENCY**

**Dependencies:** T034, T035. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** Creation currently starts from hard-coded equal-weight empty form values and already persists an explicit per-poll policy.

**Owned paths / expected outputs:**

- `packages/server/src/app.ts`
- `packages/server/src/pg/governance.ts`

**Acceptance:**

- A new poll starts from the project's current policy and identifies it as the project default.
- The author can deliberately override allowed values for that poll without changing the project default.
- The exact effective policy is copied to the proposal and remains unchanged after the poll opens.
- Backend acceptance ends at the persisted contract; Fable owns the dependent rendered controls and recovery states.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/structured-polls.test.ts

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t037"></a>

### T037 · Show the effective policy origin and result denominator consistently

**W2 · Fable · PLANNED · DEPENDENCY**

**Dependencies:** T140. **Owned resource:** frontend-workspace. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** The current detail already shows running/final tallies and frozen component breakdowns. It does not have a project-default origin because project-level configuration is not implemented.

**Owned paths / expected outputs:**

- `apps/web/app/p/[projectSlug]/proposals/[proposalId]/page.tsx`
- `apps/web/components/tanduna/PollPolicy.tsx`
- `apps/web/components/tanduna/PollOptions.tsx`
- `apps/web/tests/poll-results.test.ts`

**Acceptance:**

- Before opening, the detail states whether the effective policy came from project defaults or a deliberate poll override.
- During and after voting, result copy distinguishes ballots, accumulated weight, eligible frozen voters, and turnout without treating weight as headcount.
- Legacy polls retain their explicit equal-ballot explanation and never imply a historical snapshot existed.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/poll-results.test.ts tests/poll-form.test.ts
- Browser scenario: compare an equal poll, weighted poll, tied poll, no-vote poll, and legacy poll at desktop and 320px.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t038"></a>

### T038 · Prove snapshot stability across membership and policy changes

**W2 · Astra · PLANNED · DEPENDENCY**

**Dependencies:** T034, T037. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** Snapshot creation and component weights are implemented, but the accepted UI evidence explicitly left membership-change follow-up pending.

**Owned paths / expected outputs:**

- `packages/server/tests/structured-polls.test.ts`
- `packages/server/tests/pg/structured-polls.pg.test.ts`
- `apps/web/tests/poll-results.test.ts`

**Acceptance:**

- A member joining after opening is absent from the existing poll snapshot and included in a later poll opened under the same project.
- Changing project defaults after opening does not change any frozen voter weight, tally, or stored effective policy.
- The rendered result explains both facts after reload.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/structured-polls.test.ts
- TEST_PG=1 pnpm --filter @multiplayer/server exec vitest run tests/pg/structured-polls.pg.test.ts --fileParallelism=false
- Browser scenario: open poll, change ordinary membership and project policy, reload, and compare the frozen roster with a newly opened poll.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t039"></a>

### T039 · Model the full maintainer decision record

**W2 · Astra · PLANNED · READY**

**Dependencies:** T031. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** Current AppContract decision input is a boolean and the web exposes approve/reject only, although the product contract requires conditional approval and deferral. Domain proposal transitions already include DEFERRED; extend the missing decision record and application path rather than recreate that state.

**Owned paths / expected outputs:**

- `packages/domain/src/governance.ts`
- `packages/domain/src/state-machines.ts`
- `packages/domain/tests/governance.test.ts`
- `packages/server/src/models.ts`

**Acceptance:**

- A decision records approved, rejected, approved-with-conditions, or deferred as distinct outcomes.
- The record includes the exact proposal revision, actor, timestamp, and required explanation or conditions where applicable.
- The community tally remains a separate immutable input and cannot itself create a decision.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/domain exec vitest run tests/governance.test.ts
- Scenario test: each decision outcome preserves the same final tally while producing a distinct decision record.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t040"></a>

### T040 · Persist and query complete maintainer decisions atomically

**W2 · Astra · PLANNED · DEPENDENCY**

**Dependencies:** T039. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** Proposal state and final revision are persisted, but there is no complete first-class decision record for conditions, rationale, and actor attribution.

**Owned paths / expected outputs:**

- `packages/db/src/schema.ts`
- `packages/db/migrations/NEXT_proposal_decision_records.sql`
- `packages/server/src/contract.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/governance.ts`
- `packages/server/src/app-queries.ts`
- `packages/server/tests/proposal-decisions.test.ts`
- `packages/server/tests/pg/proposal-decisions.pg.test.ts`

**Acceptance:**

- File and PostgreSQL stores save one complete decision against the exact current proposal revision.
- The proposal view returns decision outcome, explanation, conditions, actor, revision, and timestamp without deriving them from status text.
- A competing state change returns a stale result and applies none of the submitted decision.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/proposal-decisions.test.ts
- TEST_PG=1 pnpm --filter @multiplayer/server exec vitest run tests/pg/proposal-decisions.pg.test.ts --fileParallelism=false

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t041"></a>

### T041 · Build complete decision entry and result presentation

**W2 · Fable · PLANNED · DEPENDENCY**

**Dependencies:** T040. **Owned resource:** frontend-workspace. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** The detail page has separate tally and decision sections but only binary submit controls and status-based decision copy.

**Owned paths / expected outputs:**

- `apps/web/app/p/[projectSlug]/proposals/[proposalId]/page.tsx`
- `apps/web/components/tanduna/ProposalDecisionForm.tsx`
- `apps/web/components/tanduna/ProposalDecisionSummary.tsx`
- `apps/web/lib/proposal-decision-form.ts`
- `apps/web/tests/proposal-decision-form.test.ts`

**Acceptance:**

- Maintainers can select all four outcomes and enter the required rationale or conditions before saving.
- Validation, stale, and transport failures preserve the selected outcome and text, focus an inline alert, and never report an uncertain save as successful.
- Readers see the final tally and maintainer decision as separate labeled sections with actor, revision, and timestamp.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/proposal-decision-form.test.ts
- Browser scenario: save each outcome in disposable proposals, reload, and verify exact decision text at 1440px, 390px, and 320px.
- Keyboard scenario: choose an outcome, follow validation links, edit conditions, and submit without pointer input.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t042"></a>

### T042 · Wire a disabled-by-default poll-analysis service into the web host

**W2 · Astra · AUTOMATED_PASS · READY**

**Dependencies:** T031. **Owned resource:** analysis-host. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** createPollAnalysisAdapter is implemented and defaults to disabled, but docs explicitly state that the web host is not connected to it.

**Owned paths / expected outputs:**

- `apps/web/lib/poll-analysis-host.ts`
- `apps/web/tests/poll-analysis-host.test.ts`
- `docs/product/tanduna-poll-analysis.md`

**Acceptance:**

- The web host receives an explicit PollAnalysisAdapter and defaults to disabled without making a request.
- Local tests can inject a fixture adapter without credentials, environment discovery, provider calls, or new dependencies.
- The adapter returns a draft only and has no access to proposal mutation, voting, decisions, or task creation.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/poll-analysis.test.ts tests/poll-analysis-host.test.ts
- Scenario test: load the web host with the default adapter and assert zero analysis requests.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- Independent Astra approved frozen3pathhost; root inspected all3, contextuallyintegrated and reproduced3/3hosttests onprimary.
- Bounded host seam accepted; no route/UI invokes it yet. T043 is the next dependency.

**Current worker:** astra_inbox_treasury_ui. **Critic:** astra_poll_resources_critic. **Workspace:** `/Users/lsantana/Developer/tanduna-local-work/backend-continuation-20260904/poll-analysis-host-builder`.

<a id="t043"></a>

### T043 · Create an explicit review-draft request flow

**W2 · Astra · AUTOMATED_PASS · DEPENDENCY**

**Dependencies:** T042. **Owned resource:** analysis-host. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** Explicit saved-proposal analysis draft POST route is integrated; no UI consumer or provider enabled.

**Owned paths / expected outputs:**

- `apps/web/app/p/[projectSlug]/proposals/[proposalId]/analysis/draft/route.ts`
- `apps/web/lib/poll-analysis-draft.ts`
- `apps/web/tests/poll-analysis-draft.test.ts`
- `packages/server/src/poll-analysis.ts`

**Acceptance:**

- Only an explicit user request invokes analysis; loading or editing a proposal makes no analysis call.
- The request snapshots the current title, body, option keys, labels, order, existing estimates, and risks, then returns a reviewable draft without saving it.
- Disabled, cancelled, timed-out, declined, malformed, and provider-failed results remain distinct and leave the saved proposal unchanged.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/poll-analysis-draft.test.ts
- Scenario test with fixture adapter: request once, receive one draft, and verify proposal revision and saved advisory are unchanged.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- Different Astra approved code and5fixturetests; original owner corrected stale documentation.
- Root reviewed all4paths, integrated contextually and reproduced5draft+3host tests and web typecheck. No application writes or provider requests.

**Current worker:** astra_inbox_treasury_ui. **Critic:** astra_poll_resources_critic. **Workspace:** `/Users/lsantana/Developer/tanduna-local-work/backend-continuation-20260904/poll-analysis-host-builder`.

<a id="t044"></a>

### T044 · Design explicit AI analysis request and recovery states

**W2 · Fable · RUNTIME_VERIFIED · NONE**

**Dependencies:** T043. **Owned resource:** analysis-ui. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** Actual-primary explicit disabled-host request, focused recovery and return to manual editor PASS; no data saved. Production build and previous different-Astra recovery fixtures/root candidate request counts passed.

**Owned paths / expected outputs:**

- `apps/web/app/p/[projectSlug]/proposals/[proposalId]/analysis/page.tsx`
- `apps/web/components/tanduna/PollAnalysisRequest.tsx`
- `apps/web/components/tanduna/PollAnalysisRequest.module.css`

**Acceptance:**

- The editor labels the action as generating a draft for review and never implies a vote, decision, authorization, or saved recommendation.
- Disabled, loading, cancelled, timeout, declined, invalid-output, and provider-failure states have distinct useful recovery copy.
- No automatic call occurs on page load, reload, validation, stale response, or form retry.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web typecheck
- Web production build and actual disabled-host browser journey.
- Frozen fixture runtime: explicit-only requests, cancel, retry, timeout, stale and failed states, 320px layout and keyboard focus.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Current worker:** Fable5.1XHigh via Claude Code. **Critic:** astra_poll_resources_critic. **Workspace:** `/Users/lsantana/Developer/tanduna-local-work/backend-continuation-20260904/scratch/fable-analysis-builder`.

<a id="t045"></a>

### T045 · Build the generated-draft comparison and deliberate apply step

**W2 · Fable · RUNTIME_VERIFIED · DEPENDENCY**

**Dependencies:** T043, T044. **Owned resource:** frontend-workspace. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** Selective generated review/edit/transfer with saved revision check implemented and independently approved. Root local fixture covers selective save/reload, manual preservation, zero/unknown, discard, pending-discard, stale rejection and read failure at1440/390/320. Production provider remains disabled; no real generated response/client acceptance claimed.

**Owned paths / expected outputs:**

- `apps/web/components/tanduna/PollAnalysisDraftReview.tsx`
- `apps/web/components/tanduna/ProposalAnalysisForm.tsx`
- `apps/web/lib/proposal-analysis-form.ts`
- `apps/web/tests/poll-analysis-draft-review.test.ts`

**Acceptance:**

- The review shows saved and generated estimates, risks, recommendation, conclusion, and assumptions without changing immutable option identity, labels, order, proposal text, or policy.
- A reviewer can accept or reject changes per option, edit accepted draft text, and explicitly submit through the existing proposal-analysis update flow.
- Generated provenance stays visibly distinct from author-entered recommendation metadata before and after save.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/poll-analysis-draft-review.test.ts tests/proposal-analysis-form.test.ts
- Browser fixture scenario: reject one option draft, edit another, apply the recommendation, save, reload, and verify only accepted fields changed.
- Browser fixture scenario: discard the whole draft and verify the proposal revision remains unchanged.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- docs/handoffs/remote-review/2026-09-05-r5-collaboration-review.md

<a id="t046"></a>

### T046 · Handle AI draft provenance, usage, and stale proposal revisions

**W2 · Root · PLANNED · DEPENDENCY**

**Dependencies:** T045. **Owned resource:** root-integration. **Route:** root integrator.

**Current evidence:** The adapter already returns response ID, model, timestamp, and nullable usage; the manual editor already rejects stale saves. Their UI integration is pending.

**Owned paths / expected outputs:**

- `apps/web/lib/poll-analysis-draft.ts`
- `apps/web/components/tanduna/PollAnalysisDraftReview.tsx`
- `apps/web/app/p/[projectSlug]/proposals/[proposalId]/analysis/page.tsx`
- `apps/web/tests/poll-analysis-draft-review.test.ts`

**Acceptance:**

- A draft carries the proposal revision, provider response ID, returned model, generation timestamp, and provider-reported analysis-call usage when present.
- Usage is labeled as consumption for generating the analysis and never as future implementation estimates, money, credits, or project budget.
- If the proposal revision changes before apply, the draft remains reviewable but cannot overwrite current analysis until the reviewer reloads and reconciles it.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/poll-analysis-draft-review.test.ts
- Browser fixture scenario: generate from revision N, save a competing analysis update, attempt apply, and verify a retained stale draft with no overwrite.
- Browser fixture scenario: render provider usage present and absent without inventing zero.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t047"></a>

### T047 · Evaluate one approved live analysis provider against representative polls

**W2 · Root · PLANNED · DEFERRED**

**Dependencies:** T046. **Owned resource:** root-integration. **Route:** root integrator.

**Current evidence:** Loopback adapter tests exist, but no live provider compatibility, model quality, actual charge, or production operation has been established.

**Owned paths / expected outputs:**

- `docs/evidence/poll-analysis-provider-evaluation.md`
- `packages/server/tests/fixtures/poll-analysis-evaluation.json`

**Acceptance:**

- An owner-approved provider and model are evaluated on public, private-team, unknown-estimate, explicit-zero, conflicting-risk, and insufficient-evidence examples.
- The report separates schema compatibility, recommendation quality, latency, provider-reported usage, and observed charge evidence.
- No live result is enabled for users until the review UI is complete and Lucas accepts the quality and cost evidence.

**Tests and runtime proof:**

- Offline prerequisite: pnpm --filter @multiplayer/server exec vitest run tests/poll-analysis.test.ts
- Approved live scenario: run the fixed evaluation corpus once and record exact model, response IDs, timestamps, usage, charges if provider-reported, failures, and cleanup.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Decision / boundary:** Requires Lucas's point-of-action approval for provider choice, credentials, paid inference, maximum spend, and the evaluation corpus.

<a id="t048"></a>

### T048 · Decide the provider-charge estimate contract

**W2 · Root · REVIEWED · DEPENDENCY**

**Dependencies:** T031. **Owned resource:** estimate-contract-prep. **Route:** root integrator.

**Current evidence:** The flat author-entered provider-charge estimate contract is accepted in docs/product/provider-charge-estimates.md. Domain/storage/UI implementation is pending.

**Owned paths / expected outputs:**

- `docs/product/2026-09-04-capacity-direction.md`
- `docs/product/provider-charge-estimates.md`

**Acceptance:**

- The decision defines whether expected provider charges are author-entered, calculated from an approved rate snapshot, provider-quoted, or a supported combination.
- Every estimate records integer minor-unit range, ISO currency, provider/model or service basis, source, applicable date, and included/excluded charges.
- Unknown remains null, explicit zero remains zero, mixed currencies are never summed, and Tanduna platform fees remain excluded.

**Tests and runtime proof:**

- Scenario review: unknown charge, explicit zero, flat charge, ranged charge, stale rate source, and two different currencies all produce unambiguous expected displays.
- Scenario review: a token estimate without approved price evidence cannot be converted into money.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Decision / boundary:** Existing owner direction permits author-entered expected provider charges excluding Tanduna fees. Root will settle routine data semantics from current conventions; automatic rate conversion or provider enablement requires a separate explicit scope decision.

**Recorded evidence:**

- Different Astra approved the corrected flat contract and six distinct scenarios after removing unsupported multi-component scope.
- Root inspected the full contract and reproduced exact/ranged/unknown/zero/stale/cross-currency scenario reasoning before integrating the document. No provider prices, conversion, or billing were enabled.

**Current worker:** astra_project_lists_ui. **Critic:** astra_inbox_treasury_ui. **Workspace:** `/Users/lsantana/Developer/tanduna-local-work/backend-continuation-20260904/provider-charge-estimate-contract.md`.

<a id="t049"></a>

### T049 · Add provider-charge estimate types and storage

**W2 · Astra · PLANNED · DEPENDENCY**

**Dependencies:** T048. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** Migrations 0029 and 0030 persist token and developer-minute estimates. No monetary estimate columns or domain type exist.

**Owned paths / expected outputs:**

- `packages/domain/src/governance.ts`
- `packages/domain/tests/poll-resources.test.ts`
- `packages/db/src/schema.ts`
- `packages/db/migrations/NEXT_poll_provider_charge_estimates.sql`
- `packages/server/src/models.ts`
- `packages/server/tests/pg/poll-provider-charges.pg.test.ts`

**Acceptance:**

- Each option can store one nullable provider-charge estimate using the approved currency, amount, provider/model, basis, provenance, and date fields.
- Database constraints enforce non-negative integer minor units, matching currencies within a range, complete all-or-nothing estimates, and minimum not greater than maximum.
- Existing options migrate to null and explicit zero round-trips without becoming unknown.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/domain exec vitest run tests/poll-resources.test.ts
- TEST_PG=1 pnpm --filter @multiplayer/server exec vitest run tests/pg/poll-provider-charges.pg.test.ts --fileParallelism=false

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t050"></a>

### T050 · Carry provider-charge estimates through proposal create, edit, and queries

**W2 · Astra · PLANNED · DEPENDENCY**

**Dependencies:** T049. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** Creation and analysis-update contracts already handle token, developer, risk, and advisory fields atomically, providing the extension seam for an approved charge contract.

**Owned paths / expected outputs:**

- `packages/server/src/contract.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/governance.ts`
- `packages/server/src/app-queries.ts`
- `packages/server/src/query-types.ts`
- `packages/server/tests/poll-provider-charges.test.ts`
- `packages/server/tests/proposal-analysis-update.test.ts`

**Acceptance:**

- Proposal creation and pre-vote analysis updates validate and persist nullable provider-charge estimates atomically with other option analysis.
- Opening voting freezes the exact charge estimate and provenance shown to voters; later analysis edits are rejected by the existing state boundary.
- Queries return stored amounts and provenance without deriving money from token counts or provider-reported analysis-call usage.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/poll-provider-charges.test.ts tests/proposal-analysis-update.test.ts
- TEST_PG=1 pnpm --filter @multiplayer/server exec vitest run tests/pg/poll-provider-charges.pg.test.ts tests/pg/proposal-analysis-update.pg.test.ts --fileParallelism=false

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t051"></a>

### T051 · Design provider-charge estimate editing and comparison

**W2 · Fable · PLANNED · DEPENDENCY**

**Dependencies:** T050. **Owned resource:** frontend-workspace. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** Current Fable-derived forms and comparison distinguish tokens from developer minutes, but have no provider-charge fields or display.

**Owned paths / expected outputs:**

- `apps/web/components/tanduna/PollProposalForm.tsx`
- `apps/web/components/tanduna/ProposalAnalysisForm.tsx`
- `apps/web/components/tanduna/PollOptions.tsx`
- `apps/web/lib/poll-form.ts`
- `apps/web/lib/proposal-analysis-form.ts`
- `apps/web/tests/poll-provider-charge-form.test.ts`
- `docs/design/poll-provider-charges-fable-handoff.md`

**Acceptance:**

- Creation and analysis editing keep provider charges visually separate from inference tokens, developer effort, analysis-call usage, platform fees, and received funds.
- Comparison renders exact stored currency and range, basis, source, and applicable date; unknown and explicit zero remain visibly different.
- Validation, stale, and transport failures retain currency, amounts, provider/model, basis, source, and date at desktop, 390px, and 320px.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/poll-provider-charge-form.test.ts tests/poll-form.test.ts tests/proposal-analysis-form.test.ts
- Browser scenario: render unknown, zero, flat, and ranged charges in one poll and verify no currency conversion or total is invented.
- Browser scenario: edit a charge, exercise invalid/stale/transport recovery, save, and reload the exact stored evidence.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t052"></a>

### T052 · Decide public campaign planning metadata and change semantics

**W2 · Root · PLANNED · DECISION**

**Dependencies:** T031, T048. **Owned resource:** root-integration. **Route:** root integrator.

**Current evidence:** TaskRevisionFields already carries goal, body, acceptance criteria, and execution-oriented fields. The UI is a basic list/detail; dependencies, labels, assignments, milestones, and board planning are absent. Owner public pivot redirects planning work to campaign waves and tasks; private budgeting is paused.

**Owned paths / expected outputs:**

- `docs/product/task-planning.md`
- `docs/product/2026-09-04-capacity-direction.md`
- `packages/domain/src/task-revision.ts`

**Acceptance:**

- The decision defines task dependencies, labels, assignees, owner, priority, target milestone, planning status, acceptance criteria, and estimate references needed by public campaign maintainers.
- It distinguishes planning-only metadata from fields that may later affect execution authorization without implementing pledge, lease, runner, or execution behavior in this roadmap.
- The same planning model works for public projects; public campaign maintainers may add provider-charge and developer-effort context without exposing prices or budgets that were never stored.
- Public work plans define waves, tasks, dependency edges, task kinds for features/bugs/reviews, and optional provider/model plus acceptable effort metadata, without pretending a Markdown brief enforces or proves execution.

**Tests and runtime proof:**

- Scenario review: plan a three-task dependency chain with two assignees, labels, acceptance criteria, developer effort, and an unknown provider charge.
- Scenario review: reorder or relabel a task without claiming that deferred execution authorization behavior has been implemented.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Decision / boundary:** Approve the planning metadata and explicitly defer any coupling to pledge, lease, runner, or automatic-execution invalidation work.

<a id="t053"></a>

### T053 · Implement task planning metadata in domain, storage, and scoped queries

**W2 · Astra · PLANNED · DEPENDENCY**

**Dependencies:** T052. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** The contract can create and update tasks, but the required planning metadata and dependency graph are not modeled or queryable.

**Owned paths / expected outputs:**

- `packages/domain/src/task-planning.ts`
- `packages/domain/tests/task-planning.test.ts`
- `packages/db/src/schema.ts`
- `packages/db/migrations/NEXT_task_planning.sql`
- `packages/server/src/contract.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/governance.ts`
- `packages/server/src/app-queries.ts`
- `packages/server/src/query-types.ts`
- `packages/server/tests/task-planning.test.ts`
- `packages/server/tests/pg/task-planning.pg.test.ts`

**Acceptance:**

- File and PostgreSQL stores create and update approved planning metadata and dependency edges atomically.
- Dependencies cannot reference another project, create a cycle, duplicate an edge, or silently disappear when a task closes.
- Scoped queries support list, board grouping, assignee, label, milestone, and dependency views with stable ordering and saved timestamps.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/domain exec vitest run tests/task-planning.test.ts
- pnpm --filter @multiplayer/server exec vitest run tests/task-planning.test.ts
- TEST_PG=1 pnpm --filter @multiplayer/server exec vitest run tests/pg/task-planning.pg.test.ts --fileParallelism=false

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t054"></a>

### T054 · Build public campaign task list, board, and planning detail

**W2 · Fable · PLANNED · DEPENDENCY**

**Dependencies:** T053. **Owned resource:** frontend-workspace. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** The accepted task list is read-only and grouped open/closed. The older task detail exposes unrelated runner actions and has not received the Linear planning redesign. Owner public pivot redirects planning work to campaign waves and tasks; private budgeting is paused.

**Owned paths / expected outputs:**

- `apps/web/app/p/[projectSlug]/tasks/page.tsx`
- `apps/web/app/p/[projectSlug]/tasks/[taskId]/page.tsx`
- `apps/web/components/tanduna/TaskPlanningList.tsx`
- `apps/web/components/tanduna/TaskPlanningBoard.tsx`
- `apps/web/components/tanduna/TaskPlanningForm.tsx`
- `apps/web/lib/task-planning-form.ts`
- `apps/web/tests/task-planning-form.test.ts`
- `docs/design/task-planning-fable-handoff.md`

**Acceptance:**

- Teams can switch between compact list and board views, filter by assignee, label, milestone, and status, and follow real task/dependency links.
- Task detail supports ordinary planning create/edit with retained validation, stale, and transport drafts plus explicit saved timestamps.
- Public task estimate context displays only stored provider-charge estimates and developer effort; unknown values remain unknown and no live checkout, budget, or execution controls are introduced.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/task-planning-form.test.ts
- Browser scenario: create and edit a dependency chain, filter list and board, reload, and verify exact saved metadata at 1440px, 390px, and 320px.
- Keyboard scenario: switch views, operate filters, open a task, follow dependency links, and recover from validation without pointer input.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t055"></a>

### T055 · Replace one-click proposal conversion with a reviewed planning draft

**W2 · Fable · PLANNED · DEPENDENCY**

**Dependencies:** T041, T051, T053, T054. **Owned resource:** frontend-workspace. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** The current proposal page creates a task immediately with one generic criterion plus hard-coded src/**, .env, pnpm test, and pull-request defaults. That behavior is not a trustworthy private-team planning flow.

**Owned paths / expected outputs:**

- `apps/web/app/p/[projectSlug]/proposals/[proposalId]/page.tsx`
- `apps/web/app/p/[projectSlug]/proposals/[proposalId]/plan/page.tsx`
- `apps/web/components/tanduna/ProposalPlanningForm.tsx`
- `apps/web/lib/proposal-planning-form.ts`
- `apps/web/tests/proposal-planning-form.test.ts`

**Acceptance:**

- An approved proposal opens a reviewable task-planning draft instead of immediately creating a task with generic acceptance criteria and invented path or command defaults.
- The draft carries the exact proposal revision, selected alternative, maintainer decision and conditions, accepted analysis, risks, developer effort, provider-charge evidence, and explicit task dependencies where stored.
- Saving creates planning records only after review; it does not start work, reserve capacity, invoke an agent, merge code, or deploy.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/proposal-planning-form.test.ts
- Browser scenario: open an approved-with-conditions proposal, review and edit the planning draft, save, reload the task, and verify the source proposal revision remains linked.
- Browser scenario: validation, stale, and transport failures retain all planning inputs and create no duplicate task.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t056"></a>

### T056 · Add actionable notification records and inbox query semantics

**W1 · Astra · AUTOMATED_PASS · READY**

**Dependencies:** None. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** Notification triage persistence, stable inbox queries and read/archive mutations are integrated; UI and producer enrichment remain dependent work.

**Owned paths / expected outputs:**

- `packages/db/migrations/0031_notification_triage.sql`
- `packages/server/src/models.ts`
- `packages/server/src/query-types.ts`
- `packages/server/src/contract.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/app.ts`
- `packages/server/tests/notifications.test.ts`
- `packages/server/tests/pg/notifications.pg.test.ts`

**Acceptance:**

- Notifications persist a category, stable target URL, read timestamp, archived timestamp, and created timestamp instead of a single read boolean with unstructured text.
- Inbox queries support unread, category, and archived filters with newest-first keyset pagination and no invented target when an event has no navigable object.
- Mark-read, mark-unread, archive, and bulk-archive mutations are idempotent and return the authoritative saved record.
- File and PostgreSQL implementations expose the same ordering, cursors, and mutation results.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/notifications.test.ts
- TEST_PG=1 DATABASE_URL="${TANDUNA_TASK_DATABASE_URL:?Set an isolated task database URL}" pnpm --filter @multiplayer/server exec vitest run tests/pg/notifications.pg.test.ts --fileParallelism=false

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- Different Astra approved13paths, reproducedfile5/Pg3tests/typechecks and independentlegacyupgrade/keyset/idempotence probes; owned DB cleaned.
- Root reviewed all13paths, integrated contextually, reproducedfile5/Pg3tests andserver/db/webtypechecks. Rootowned disposableDB dropped; remainingcount0.

**Current worker:** astra_organizations_ui. **Critic:** astra_jams_ui. **Workspace:** `/Users/lsantana/Developer/tanduna-local-work/backend-continuation-20260904/notification-triage-builder`.

<a id="t057"></a>

### T057 · Project ordinary collaboration events into notification records

**W3 · Astra · PLANNED · DEPENDENCY**

**Dependencies:** T056, T063, T073, T074, T077, T079. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** Existing tests prove a few membership and access-request notifications, but the master prompt's ordinary mentions, replies, review, release, task, proposal, and Jam categories are not represented by a centralized producer.

**Owned paths / expected outputs:**

- `packages/server/src/notifications.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/app.ts`
- `packages/server/tests/notification-producers.test.ts`
- `packages/server/tests/pg/notification-producers.pg.test.ts`

**Acceptance:**

- Mentions, thread replies, proposal vote transitions, task assignment or status changes, review requests or comments, releases, and Build Jam deadlines create categorized notifications with real internal targets.
- A replayed domain event produces one notification per recipient and does not duplicate rows.
- Actors do not receive self-notifications unless the event is explicitly a reminder they requested.
- This task covers in-app events only and does not add runner, billing, email, or push delivery.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/notification-producers.test.ts
- TEST_PG=1 DATABASE_URL="${TANDUNA_TASK_DATABASE_URL:?Set an isolated task database URL}" pnpm --filter @multiplayer/server exec vitest run tests/pg/notification-producers.pg.test.ts --fileParallelism=false

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t059"></a>

### T059 · Add per-category notification preferences and project mutes

**W1 · Astra · PLANNED · DEPENDENCY**

**Dependencies:** T056. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** No notification_preferences model, contract, or /app/settings/notifications route exists in the frozen candidate.

**Owned paths / expected outputs:**

- `packages/db/migrations/NEXT_notification_preferences.sql`
- `packages/server/src/models.ts`
- `packages/server/src/contract.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/app.ts`
- `packages/server/tests/notification-preferences.test.ts`
- `packages/server/tests/pg/notification-preferences.pg.test.ts`

**Acceptance:**

- Users can persist in-app category preferences, project mutes, and digest frequency through the settings route.
- Muted categories suppress future in-app notification creation without deleting existing inbox history.
- Email and web-push delivery remain disabled until separately configured and are described as unavailable rather than silently accepted.
- Backend acceptance ends at the persisted contract; Fable owns the dependent rendered controls and recovery states.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/notification-preferences.test.ts
- TEST_PG=1 DATABASE_URL="${TANDUNA_TASK_DATABASE_URL:?Set an isolated task database URL}" pnpm --filter @multiplayer/server exec vitest run tests/pg/notification-preferences.pg.test.ts --fileParallelism=false

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t060"></a>

### T060 · Add keyset message history, channel read state, and unread navigation

**W1 · Astra · PLANNED · READY**

**Dependencies:** None. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** ScopedChannelView currently returns every MessageSummary as one array; there is no cursor, read-state model, unread divider, or history control.

**Owned paths / expected outputs:**

- `packages/db/migrations/NEXT_channel_history.sql`
- `packages/server/src/query-types.ts`
- `packages/server/src/contract.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/app.ts`
- `packages/server/tests/channel-history.test.ts`
- `packages/server/tests/pg/channel-history.pg.test.ts`

**Acceptance:**

- Channel history pages backward by createdAt and id without gaps or duplicates when new messages arrive.
- Per-user last-read state yields an exact unread count and first-unread marker and advances only after the user reaches confirmed messages.
- The channel supports load-older and jump-to-present controls while preserving author text and line breaks.
- File and PostgreSQL implementations return identical page boundaries and read-state results.
- Backend acceptance ends at the persisted contract; Fable owns the dependent rendered controls and recovery states.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/channel-history.test.ts
- TEST_PG=1 DATABASE_URL="${TANDUNA_TASK_DATABASE_URL:?Set an isolated task database URL}" pnpm --filter @multiplayer/server exec vitest run tests/pg/channel-history.pg.test.ts --fileParallelism=false

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t061"></a>

### T061 · Implement message threads and thread subscriptions

**W1 · Astra · PLANNED · DEPENDENCY**

**Dependencies:** T060. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** The schema has no thread root, reply reference, or thread_subscriptions table, and the required /p/[projectSlug]/threads/[threadId] route is absent.

**Owned paths / expected outputs:**

- `packages/db/migrations/NEXT_message_threads.sql`
- `packages/server/src/models.ts`
- `packages/server/src/query-types.ts`
- `packages/server/src/contract.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/app.ts`
- `packages/server/tests/message-threads.test.ts`
- `packages/server/tests/pg/message-threads.pg.test.ts`

**Acceptance:**

- A confirmed channel message can become a thread root and accept replies with the same nonce-based retry semantics as channel messages.
- Thread summaries expose reply count, last reply time, and current viewer subscription state without hiding the root context.
- Users can subscribe or unsubscribe, and a reply notification is produced once for each eligible subscriber after T057.
- The thread route retains reply text and focus across validation, rejection, and transport failures.
- UI acceptance is verified in the dependent Fable conversation/planning task; this packet owns the backend contract only.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/message-threads.test.ts
- TEST_PG=1 DATABASE_URL="${TANDUNA_TASK_DATABASE_URL:?Set an isolated task database URL}" pnpm --filter @multiplayer/server exec vitest run tests/pg/message-threads.pg.test.ts --fileParallelism=false

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t062"></a>

### T062 · Add persisted message reactions

**W1 · Astra · PLANNED · DEPENDENCY**

**Dependencies:** T060. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** No message_reactions table, contract method, reaction projection, or rendered reaction control exists.

**Owned paths / expected outputs:**

- `packages/db/migrations/NEXT_message_reactions.sql`
- `packages/server/src/query-types.ts`
- `packages/server/src/contract.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/app.ts`
- `packages/server/tests/message-reactions.test.ts`
- `packages/server/tests/pg/message-reactions.pg.test.ts`

**Acceptance:**

- Users can add or remove one reaction per emoji and message, with counts and current-viewer state read from persisted data.
- Repeated add or remove requests are idempotent and concurrent reactions from different users are not lost.
- Optimistic count changes reconcile to the server response and roll back with an announced error if the write fails.
- Reaction controls remain keyboard reachable and named without exposing a decorative emoji as the only accessible label.
- UI acceptance is verified in the dependent Fable conversation/planning task; this packet owns the backend contract only.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/message-reactions.test.ts
- TEST_PG=1 DATABASE_URL="${TANDUNA_TASK_DATABASE_URL:?Set an isolated task database URL}" pnpm --filter @multiplayer/server exec vitest run tests/pg/message-reactions.pg.test.ts --fileParallelism=false

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t063"></a>

### T063 · Resolve mentions into message metadata and profile links

**W1 · Astra · PLANNED · DEPENDENCY**

**Dependencies:** T060, T066. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** Messages persist only body text; MessageSummary has no mention metadata and the channel renders the whole body in a paragraph without profile links.

**Owned paths / expected outputs:**

- `packages/db/migrations/NEXT_message_mentions.sql`
- `packages/server/src/message-mentions.ts`
- `packages/server/src/query-types.ts`
- `packages/server/src/contract.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/app.ts`
- `packages/server/tests/message-mentions.test.ts`
- `packages/server/tests/pg/message-mentions.pg.test.ts`

**Acceptance:**

- Posting a message records exact resolved user mentions separately from author text and leaves unknown @text unchanged.
- Mention parsing handles punctuation, repeated usernames, case-insensitive lookup, and code spans without duplicate recipients.
- Rendered mentions use the actual /u/[username] URL and preserve the rest of the message verbatim.
- Resolved recipients can feed one mention notification each through T057.
- UI acceptance is verified in the dependent Fable conversation/planning task; this packet owns the backend contract only.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/message-mentions.test.ts
- TEST_PG=1 DATABASE_URL="${TANDUNA_TASK_DATABASE_URL:?Set an isolated task database URL}" pnpm --filter @multiplayer/server exec vitest run tests/pg/message-mentions.pg.test.ts --fileParallelism=false

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t064"></a>

### T064 · Support message attachments with durable metadata and recovery

**W1 · Astra · PLANNED · DEPENDENCY**

**Dependencies:** T060. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** The current Composer submits body and nonce only; there is no message_attachments persistence or attachment projection.

**Owned paths / expected outputs:**

- `packages/db/migrations/NEXT_message_attachments.sql`
- `packages/server/src/models.ts`
- `packages/server/src/query-types.ts`
- `packages/server/src/contract.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/app.ts`
- `packages/server/tests/message-attachments.test.ts`
- `packages/server/tests/pg/message-attachments.pg.test.ts`

**Acceptance:**

- A message can reference confirmed local-storage objects with filename, media type, byte size, and stable object key; unconfirmed uploads never appear as saved attachments.
- A failed message write retains the draft and selected attachment metadata for retry without creating a second stored object or message.
- Rendered files expose honest download or preview links and safe names, and unsupported previews fall back to downloads.
- Removing an attachment before send removes it from the draft and schedules cleanup of an otherwise unreferenced local object.
- UI acceptance is verified in the dependent Fable conversation/planning task; this packet owns the backend contract only.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/message-attachments.test.ts
- TEST_PG=1 DATABASE_URL="${TANDUNA_TASK_DATABASE_URL:?Set an isolated task database URL}" pnpm --filter @multiplayer/server exec vitest run tests/pg/message-attachments.pg.test.ts --fileParallelism=false

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t065"></a>

### T065 · Complete realtime conversation reconciliation, presence, and draft continuity

**W1 · Fable · PLANNED · DEPENDENCY**

**Dependencies:** T060, T061, T062, T063, T064, T023, T127, T139. **Owned resource:** frontend-workspace. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** The accepted channel uses a server action and full revalidation; it has no live subscription, optimistic rendered row, reconnect backfill, typing state, presence, or durable client draft.

**Owned paths / expected outputs:**

- `apps/web/components/tanduna/RealtimeChannel.tsx`
- `apps/web/components/tanduna/Composer.tsx`
- `apps/web/lib/channel-realtime.ts`
- `apps/web/tests/channel-realtime.test.ts`

**Acceptance:**

- Optimistic messages use the persisted nonce, reconcile to confirmed IDs, deduplicate echoed events, and show a retry state after rejection or disconnect.
- Reconnect backfills missed messages from the last confirmed cursor before resuming live events.
- Typing and online indicators expire automatically and never claim presence from stale events.
- One unsent draft per channel survives navigation and reload locally, restores line breaks and attachment selections, and clears only after confirmed save.
- Desktop, 390 px, and 320 px layouts retain message hierarchy, composer access, jump-to-present, and thread navigation without horizontal page overflow.
- Use the accepted T139 transport; this Fable packet owns only web composition, interactions and presentation.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/channel-realtime.test.ts
- Browser: with two ordinary sessions in one channel, send concurrently, disconnect one tab, send again, reconnect, retry a failed send, navigate away with a draft, reload, and verify order, deduplication, presence expiry, and restored draft at desktop, 390 px, and 320 px.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t066"></a>

### T066 · Persist editable profile details, skills, and links

**W1 · Astra · RUNTIME_VERIFIED · READY**

**Dependencies:** None. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** Profile fields and stable ordered skills/links are implemented through shared file/PostgreSQL AppContract updates with dirty-field compare-and-set, exact authored text, legacy repair and durable readback. Root and independent backend/concurrency/migration probes pass;0046 is applied and R27 deployed. This closes the bounded data task; hosted authenticated profile writes remain NOT TESTED.

**Owned paths / expected outputs:**

- `packages/db/migrations/0046_profile_details.sql`
- `packages/server/src/models.ts`
- `packages/server/src/query-types.ts`
- `packages/server/src/contract.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/app.ts`
- `packages/server/tests/profile-details.test.ts`
- `packages/server/tests/pg/profile-details.pg.test.ts`

**Acceptance:**

- Profile queries and updates support display name, bio, ordered skills, and ordered labeled links with stable IDs.
- Link values are normalized only when safe to navigate; author labels and bio newlines remain intact.
- Updates replace or reorder only the submitted profile fields and return the persisted public projection.
- The public projection distinguishes no supplied skills or links from unavailable data and does not invent reputation metrics.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/profile-details.test.ts
- TEST_PG=1 DATABASE_URL="${TANDUNA_TASK_DATABASE_URL:?Set an isolated task database URL}" pnpm --filter @multiplayer/server exec vitest run tests/pg/profile-details.pg.test.ts --fileParallelism=false

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- docs/handoffs/remote-review/20260906-r27-production-release.md

<a id="t067"></a>

### T067 · Add profile settings and enrich the public profile

**W1 · Fable · RUNTIME_VERIFIED · READY**

**Dependencies:** T066. **Owned resource:** frontend-workspace. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** Fable R3 profile editor/public projection is integrated and deployed in R27.24 focused form tests and independent legacy probes pass. Local real Next/actions/PostgreSQL browser evidence includes14 final recovery/legacy/layout passes and earlier passing conflict/lost-response cases; the initial readiness failure is preserved and corrected. Production anonymous public-profile checks pass. Hosted authenticated writes and Lucas visual acceptance remain NOT TESTED.

**Owned paths / expected outputs:**

- `apps/web/app/app/settings/profile/page.tsx`
- `apps/web/components/tanduna/ProfileSettingsForm.tsx`
- `apps/web/lib/profile-form.ts`
- `apps/web/app/u/[username]/page.tsx`
- `apps/web/tests/profile-form.test.ts`

**Acceptance:**

- The settings form edits display name, bio, skills, and labeled links and returns to the persisted current profile after save.
- Validation, stale or rejected writes, and transport failure retain all text, row order, and selections and move focus to actionable feedback.
- The public page renders saved skills and real navigable links alongside existing public projects, with an exact empty state when none are supplied.
- Author bio newlines and link labels remain intact at desktop, 390 px, and 320 px, and long URLs wrap without page overflow.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/profile-form.test.ts
- Browser: edit a multiline bio, reorder skills, add and remove labeled links, force one failed save, retry, reload /app/settings/profile and /u/[username], and verify persisted order, focus, URLs, and 390 px/320 px wrapping.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- docs/handoffs/remote-review/20260906-r27-production-release.md

<a id="t068"></a>

### T068 · Add organization metadata settings without role controls

**W1 · Astra · AUTOMATED_PASS · READY**

**Dependencies:** None. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** Owner-only name/description/website contract is implemented and integrated locally. Root9 fresh PostgreSQL tests/2 file-only skips, independent12 file probes and full605 file/830 PostgreSQL/24 included RLS cases pass. Populated upgrade, atomic selected-field conflicts and recovery preserve organization identity/associations.R28/0048 is now deployed with exact function/grants readback and18hydration/63public/3anonymous checks; hosted authenticated edits remain NOT TESTED. This closes the bounded backend contract; T128 owns rendered acceptance.

**Owned paths / expected outputs:**

- `packages/db/migrations/0048_organization_details.sql`
- `packages/server/src/models.ts`
- `packages/server/src/contract.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/app.ts`
- `packages/server/tests/organization-settings.test.ts`
- `packages/server/tests/pg/organization-settings.pg.test.ts`

**Acceptance:**

- Organization owners can update display name, description, and public website while the durable organization ID and existing project associations remain unchanged.
- Slug changes are excluded until redirect and namespace behavior is decided; the current slug is shown as fixed.
- The overview renders saved metadata and exact empty states without adding membership or role controls.
- Backend acceptance ends at the persisted contract; Fable owns the dependent rendered controls and recovery states.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/organization-settings.test.ts
- TEST_PG=1 DATABASE_URL="${TANDUNA_TASK_DATABASE_URL:?Set an isolated task database URL}" pnpm --filter @multiplayer/server exec vitest run tests/pg/organization-settings.pg.test.ts --fileParallelism=false

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- docs/handoffs/remote-review/20260906-organization-settings.md
- docs/handoffs/remote-review/20260906-r28-production-release.md

<a id="t069"></a>

### T069 · Make organization-scoped project creation and member profile links usable

**W1 · Astra · AUTOMATED_PASS · READY**

**Dependencies:** T066. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** Accepted bounded backend: verified nullable public usernames preserve existing visibility/roles; fixed-organization native creation/replay is covered. Reproduced file quota-await membership-removal race is closed before mutation with durable staging preservation. Root/independent26file/49PGincl24RLS and types/lint pass; full618file/842PG matrix passes. T129 rendered controls and OAuth/recovery have bounded local acceptance; hosted writes remain untested. R29 is deployed through PR10/mainace1a72 with18 hydration/63 public/6 anonymous production checks; authenticated hosted writes remain NOT TESTED.

**Owned paths / expected outputs:**

- `packages/server/src/query-types.ts`
- `packages/server/src/contract.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/app.ts`
- `packages/server/tests/organization-workspace.test.ts`

**Acceptance:**

- The organization project route can start project creation with a fixed organization association and returns to that organization's real projects list after persistence.
- Organization member projections include username when a public profile exists, and member rows link to the exact /u/[username] route; rows without a verified username remain plain text.
- Existing organization visibility and role behavior remain unchanged.
- Backend acceptance ends at the persisted contract; Fable owns the dependent rendered controls and recovery states.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/organization-workspace.test.ts

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- docs/handoffs/remote-review/20260906-organization-workspace.md
- docs/handoffs/remote-review/20260906-r29-production-release.md

<a id="t070"></a>

### T070 · Add task creation and revision editing for ordinary backlog work

**W2 · Fable · RUNTIME_VERIFIED · DEFERRED**

**Dependencies:** T119, T142. **Owned resource:** frontend-workspace. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** Creation and ordinary title/goal/body/criteria revision editor implemented and independently reviewed. Root web6/file3/Postgres3, typecheck/build, two-tab stale rejection, multiline reorder/removal, saved brief/reload and lost-response-after-write recovery passed at1440/390/320. Existing createTask savesREADY. Technical configuration stays byte-for-byte; no execution control editor or new protocol work. Production release remains unverified.

**Owned paths / expected outputs:**

- `apps/web/app/p/[projectSlug]/tasks/new/page.tsx`
- `apps/web/app/p/[projectSlug]/tasks/[taskId]/edit/page.tsx`
- `apps/web/components/tanduna/TaskForm.tsx`
- `apps/web/lib/task-form.ts`
- `apps/web/tests/task-form.test.ts`

**Acceptance:**

- Maintainers can create a backlog task and edit its title, goal, description, and acceptance criteria through an ordinary task input that does not ask for source-control or execution configuration.
- The edit form submits the expected current revision and reports stale rejection without replacing the user's draft.
- Validation, rejected writes, and transport failures retain multiline fields, criterion order, and removed rows; success appears only after saveApp.
- Editing ordinary fields preserves any separately stored technical configuration byte-for-byte; the form contains no runner or execution control.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/task-form.test.ts
- Browser: create a task with three ordered criteria, edit it from two tabs to trigger one stale rejection, force one transport failure, retry, and verify the authoritative revision and retained draft at 390 px and 320 px.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Decision / boundary:** Existing execution-relevant task revision edits remain deferred. Planning-only metadata is handled independently by T053/T054.

**Recorded evidence:**

- docs/handoffs/remote-review/2026-09-05-task-create-review.md
- docs/handoffs/2026-09-05-remote-app-continuation.md
- docs/handoffs/remote-review/2026-09-05-task-revision-editor-review.md

<a id="t071"></a>

### T071 · Add task list filtering, ordering, and pagination

**W2 · Astra · RUNTIME_VERIFIED · DEPENDENCY**

**Dependencies:** T053. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** URL text/status/available-to-claim filters implemented, with existing stable list order and Open/Closed/All views. Root6tests and independent/root browser13scenario checks pass at1440/390/320. Pagination, labels and assignee filtering remain unimplemented; combined task remains partial.

**Owned paths / expected outputs:**

- `packages/server/src/query-types.ts`
- `packages/server/src/contract.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/app.ts`
- `apps/web/app/p/[projectSlug]/tasks/page.tsx`
- `apps/web/components/tanduna/TaskFilters.tsx`
- `apps/web/tests/task-filters.test.ts`
- `packages/server/tests/task-list-query.test.ts`
- `packages/server/tests/pg/task-list-query.pg.test.ts`

**Acceptance:**

- Task queries support status, assignee after T073, label after T072, text, and keyset cursor filters with one documented stable ordering.
- Filter state is encoded in the URL, survives reload, and reports exact result and empty-state copy without showing unsupported counts.
- Loading the next page neither duplicates nor skips tasks when another task changes status between requests.
- Filters and rows remain operable by keyboard without horizontal page overflow at desktop, 390 px, and 320 px.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/task-list-query.test.ts
- TEST_PG=1 DATABASE_URL="${TANDUNA_TASK_DATABASE_URL:?Set an isolated task database URL}" pnpm --filter @multiplayer/server exec vitest run tests/pg/task-list-query.pg.test.ts --fileParallelism=false
- pnpm --filter @multiplayer/web exec vitest run tests/task-filters.test.ts
- Browser: combine status, assignee, label, and text filters, reload the copied URL, change a task between pages, load more, and verify stable results at desktop, 390 px, and 320 px.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- docs/handoffs/remote-review/2026-09-05-r5-collaboration-review.md

<a id="t073"></a>

### T073 · Link task discussion and preserve planning activity history

**W2 · Astra · PLANNED · DEPENDENCY**

**Dependencies:** T053, T061. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** No task_assignments table or linked discussion projection exists; the current detail shows criteria followed by runner pledge and acceptance controls rather than ordinary project-management state.

**Owned paths / expected outputs:**

- `packages/db/migrations/NEXT_task_assignments.sql`
- `packages/server/src/models.ts`
- `packages/server/src/query-types.ts`
- `packages/server/src/contract.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/app.ts`
- `packages/server/tests/task-assignments.test.ts`
- `packages/server/tests/pg/task-assignments.pg.test.ts`

**Acceptance:**

- Tasks link an existing project thread and expose a chronological history of saved planning changes.
- Assignments, labels and dependency storage reuse T053; this task does not create a second planning model or alter execution transitions.
- Queries return real thread and task destinations and preserve unknown history instead of fabricating events.
- UI acceptance is verified in the dependent Fable conversation/planning task; this packet owns the backend contract only.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/task-assignments.test.ts
- TEST_PG=1 DATABASE_URL="${TANDUNA_TASK_DATABASE_URL:?Set an isolated task database URL}" pnpm --filter @multiplayer/server exec vitest run tests/pg/task-assignments.pg.test.ts --fileParallelism=false

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t074"></a>

### T074 · Expand the GitHub pull-request cache and reconciliation read model

**W3 · Astra · PLANNED · READY**

**Dependencies:** None. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** PullRequestCache currently contains only id, projectId, number, title, draft, state, and htmlUrl; the detail route substitutes runner branch/status text for commits and checks and has no file or review-thread data.

**Owned paths / expected outputs:**

- `packages/db/migrations/NEXT_github_review_cache.sql`
- `packages/github/src/types.ts`
- `packages/github/src/mock.ts`
- `packages/server/src/models.ts`
- `packages/server/src/query-types.ts`
- `packages/server/src/contract.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/app.ts`
- `packages/server/tests/github-review-cache.test.ts`
- `packages/server/tests/pg/github-review-cache.pg.test.ts`

**Acceptance:**

- The cache stores repository identity, head/base metadata, author, updated time, mergeability, review state, commits, checks, changed files, comments, threads, and last-sync status from normalized GitHub data.
- Webhook or mock replay is idempotent, older provider updates cannot overwrite newer cache state, and missing provider data remains unknown rather than inferred.
- Scoped pull queries return stable file and thread cursors plus linked ordinary tasks and proposals, without depending on runner evidence.
- GitHub remains explicitly authoritative and this task performs no provider-side mutation.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/github-review-cache.test.ts
- TEST_PG=1 DATABASE_URL="${TANDUNA_TASK_DATABASE_URL:?Set an isolated task database URL}" pnpm --filter @multiplayer/server exec vitest run tests/pg/github-review-cache.pg.test.ts --fileParallelism=false

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t075"></a>

### T075 · Build the GitHub-backed pull-request review workspace

**W3 · Fable · PLANNED · DEPENDENCY**

**Dependencies:** T074. **Owned resource:** frontend-workspace. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** The existing detail page has tab labels but renders explanatory placeholder paragraphs, one runner branch, a simulated check, and no actual file tree, diff, comments, reviews, sync state, or ordinary linked work.

**Owned paths / expected outputs:**

- `apps/web/app/p/[projectSlug]/pulls/[repositoryId]/[pullNumber]/page.tsx`
- `apps/web/components/tanduna/PullConversation.tsx`
- `apps/web/components/tanduna/PullChecks.tsx`
- `apps/web/components/tanduna/PullDiff.tsx`
- `apps/web/components/tanduna/PullLinkedWork.tsx`
- `apps/web/lib/pull-view.ts`
- `apps/web/tests/pull-view.test.ts`

**Acceptance:**

- Conversation, commits, checks, files changed, and linked work render cached GitHub facts with sync time and unknown or stale states shown explicitly.
- The files tab supports a file tree, unified and split views, binary and generated-file fallbacks, collapsed large diffs, viewed-file state, and keyboard next or previous file.
- Inline threads distinguish open, resolved, and outdated state and link back to GitHub when a local action is unavailable.
- No simulated check, fabricated commit, inferred mergeability, or unsupported execution evidence is shown.
- The review workspace preserves hierarchy and usable diff overflow at desktop and 390 px; 320 px uses a documented single-column diff fallback.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/pull-view.test.ts
- Browser: open a fixture pull with failed and pending checks, text and binary files, an outdated thread, and linked task/proposal; switch tabs and diff modes, traverse files by keyboard, and inspect desktop, 390 px, and 320 px overflow.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t076"></a>

### T076 · Submit GitHub review comments and decisions only after provider confirmation

**W3 · Astra · PLANNED · DEPENDENCY**

**Dependencies:** T074, T075. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** The current reviewAction writes a boolean through app.reviewPullRequest and saveApp; the page has no comment form, request-changes distinction, provider-confirmed response state, or transport recovery.

**Owned paths / expected outputs:**

- `packages/github/src/adapter.ts`
- `packages/github/src/mock.ts`
- `packages/server/src/contract.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/app.ts`
- `packages/server/tests/pull-review-actions.test.ts`

**Acceptance:**

- Comment, approve, and request-changes actions submit the exact draft to the source-control adapter and show success only after the provider response is normalized and cached.
- Provider rejection, stale head, rate limit, and transport-unknown outcomes retain comment text, decision choice, and inline thread position and provide a safe retry path.
- Retry uses a stable request identity so a transport-unknown response cannot duplicate a review or comment.
- The mutation does not change task, pledge, run, or execution state; any such automation remains outside this task.
- Backend acceptance ends at the persisted contract; Fable owns the dependent rendered controls and recovery states.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/pull-review-actions.test.ts

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Decision / boundary:** Local implementation and mock acceptance are authorized. Actual GitHub review/publication needs explicit repository/destination approval at T141.

<a id="t077"></a>

### T077 · Make GitHub the authoritative release read model

**W3 · Astra · PLANNED · READY**

**Dependencies:** None. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** Release currently stores only local id, projectId, title, tag, body, and createdAt; there is no repository/provider identity, URL, publication state, asset list, target commit, or sync status.

**Owned paths / expected outputs:**

- `packages/db/migrations/NEXT_github_release_cache.sql`
- `packages/github/src/types.ts`
- `packages/github/src/mock.ts`
- `packages/server/src/models.ts`
- `packages/server/src/query-types.ts`
- `packages/server/src/contract.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/app.ts`
- `packages/server/tests/github-release-cache.test.ts`
- `packages/server/tests/pg/github-release-cache.pg.test.ts`

**Acceptance:**

- Release cache rows include repository identity, provider release ID and URL, tag, target commit, draft or prerelease state, published and updated times, author, notes, assets, and last-sync status.
- Webhook and mock reconciliation is idempotent and ordered by provider update time, and deletion or unavailability is represented explicitly.
- Project and public release queries distinguish draft, prerelease, published, stale, deleted, and unknown data without presenting a local row as GitHub truth.
- This task imports and reads provider data and performs no release publication.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/github-release-cache.test.ts
- TEST_PG=1 DATABASE_URL="${TANDUNA_TASK_DATABASE_URL:?Set an isolated task database URL}" pnpm --filter @multiplayer/server exec vitest run tests/pg/github-release-cache.pg.test.ts --fileParallelism=false

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t078"></a>

### T078 · Add provider-confirmed release publishing and shareable release detail

**W3 · Astra · PLANNED · DEPENDENCY**

**Dependencies:** T077. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** The accepted release list and public detail render local title, tag, body, and created time only; AppContract.createRelease does not demonstrate a provider-confirmed GitHub write or retry identity.

**Owned paths / expected outputs:**

- `packages/github/src/adapter.ts`
- `packages/github/src/mock.ts`
- `packages/server/src/contract.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/app.ts`

**Acceptance:**

- Provider validation, stale target, rejection, and transport-unknown outcomes retain every field and avoid duplicate publication on retry.
- The public detail shows canonical GitHub URL, version, publication state and time, notes, assets, target, known contributors, linked ordinary tasks or proposals, license, and Jam badge when present; unavailable fields get exact empty states.
- No playable preview, reaction count, contributor credit, or evidence is shown unless backed by saved data.
- Mock-mode verification covers publish and recovery; live GitHub publication verification requires separate explicit point-of-action approval.
- Backend acceptance ends at the persisted contract; Fable owns the dependent rendered controls and recovery states.

**Tests and runtime proof:**

- Add and run a focused owning-package test for the saved backend contract using injected local provider fixtures; no actual provider calls.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Decision / boundary:** Local implementation and mock acceptance are authorized. Actual GitHub review/publication needs explicit repository/destination approval at T141.

<a id="t079"></a>

### T079 · Complete Build Jam host configuration and management

**W1 · Astra · PLANNED · READY**

**Dependencies:** None. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** The accepted host form creates name, slug, description, and dates; addJamTrack exists only as a contract method, while rules, schedule, sponsor presentation, judges, rubric, and management routes are absent.

**Owned paths / expected outputs:**

- `packages/db/migrations/NEXT_build_jam_management.sql`
- `packages/server/src/models.ts`
- `packages/server/src/query-types.ts`
- `packages/server/src/contract.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/app.ts`
- `packages/server/tests/jam-management.test.ts`
- `packages/server/tests/pg/jam-management.pg.test.ts`

**Acceptance:**

- A host can edit challenge text and dates and manage ordered tracks, rules, schedule items, sponsor attribution, judge assignments, rubric criteria, and externally fulfilled prize text.
- Every mutation returns persisted Jam state, uses a stable retry identity where duplicate creation is possible, and retains text, order, and choices after ordinary failure.
- Accepted Jam creation, project registration idempotency, and capacity-grant deduplication remain unchanged and are not reimplemented.
- Backend acceptance ends at the persisted contract; Fable owns the dependent rendered controls and recovery states.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/jam-management.test.ts
- TEST_PG=1 DATABASE_URL="${TANDUNA_TASK_DATABASE_URL:?Set an isolated task database URL}" pnpm --filter @multiplayer/server exec vitest run tests/pg/jam-management.pg.test.ts --fileParallelism=false

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t080"></a>

### T080 · Complete Jam team formation, submission, judging, and results

**W1 · Astra · PLANNED · DEPENDENCY**

**Dependencies:** T077, T079. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** JamTeam has no member or track data; submitJam exists but has no UI; the gallery exposes only title, demoUrl, and averageScore, so it cannot show project/team/release identity, partial judging, ties, or finalized results.

**Owned paths / expected outputs:**

- `packages/db/migrations/NEXT_build_jam_participation.sql`
- `packages/server/src/models.ts`
- `packages/server/src/query-types.ts`
- `packages/server/src/contract.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/app.ts`
- `packages/server/tests/jam-participation.test.ts`
- `packages/server/tests/pg/jam-participation.pg.test.ts`

**Acceptance:**

- A registered project can manage a named team roster, select a track, and submit or revise a title, demo URL, and real cached release link during the configured submission window.
- Assigned judges can save one score per rubric criterion with private draft state until finalization; aggregate results distinguish no scores, partial judging, ties, and finalized placement.
- The public gallery links real projects, teams, releases, and safe demo URLs and publishes placements only after the host finalizes results; it never infers a winner from an average alone.
- Accepted project registration and grant deduplication remain unchanged, and no payout or provider write is added.
- Backend acceptance ends at the persisted contract; Fable owns the dependent rendered controls and recovery states.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/jam-participation.test.ts
- TEST_PG=1 DATABASE_URL="${TANDUNA_TASK_DATABASE_URL:?Set an isolated task database URL}" pnpm --filter @multiplayer/server exec vitest run tests/pg/jam-participation.pg.test.ts --fileParallelism=false

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t081"></a>

### T081 · Record the confirmed private beta catalog hypothesis

**W4 · Root · PAUSED · PAUSED**

**Dependencies:** None. **Owned resource:** commercial-decision-prep. **Route:** root integrator.

**Current evidence:** PAUSED by owner public-crowdfunding pivot on2026-09-05. Preserve prior evidence/candidates; private pricing and implementation do not continue.

**Owned paths / expected outputs:**

- `docs/product/2026-09-05-private-pricing-proposal.md`
- `docs/product/2026-09-04-capacity-direction.md`

**Acceptance:**

- The owner-confirmed account, owned-project, participation, collaborator and hosted allowances are recorded without implying live availability.
- Inference fee direction is API-equivalent value, including subscription-supplied inference: sponsor prepays pledged value or maintainer pays attributable uncovered consumption. Actual provider-charge poll estimates remain separate.
- Open-source platform services stay free. Unresolved settlement details have explicit downstream decision dependencies.

**Tests and runtime proof:**

- Review the recorded matrix against all owner pricing replies; each confirmed rule must match and every remaining assumption must be labeled.
- Verify no provider catalog, checkout, charge or entitlement enforcement was activated by recording this decision.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Decision / boundary:** Base hypothesis confirmed. Exact settlement, rate snapshot, fractional-cent rounding, unused prepayment, collaborator-slot reuse and hosting credit rollover remain T146; no live charging authorized.

**Recorded evidence:**

- The three native questions are answered; the owner confirmed hosting budget and unlimited participation and clarified API-equivalent fee allocation.
- Root recorded the exact decisions and a sourced illustrative Vercel cost scenario in the proposal document.
- Owner: focus100%on publiccrowdfunding; private work and landing marketing paused.

**Current worker:** Root. **Critic:** Assigned after freeze. **Workspace:** `docs/product/2026-09-05-private-pricing-proposal.md`.

<a id="t082"></a>

### T082 · Make the approved plan catalog authoritative

**W4 · Astra · PAUSED · PAUSED**

**Dependencies:** T081. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** PAUSED by owner public-crowdfunding pivot on2026-09-05. Preserve prior evidence/candidates; private pricing and implementation do not continue.

**Owned paths / expected outputs:**

- `packages/domain/src/plans.ts`
- `packages/domain/src/entitlements.ts`
- `packages/domain/tests/plans.test.ts`
- `docs/product/entitlements.md`

**Acceptance:**

- Domain plan definitions expose only the approved commercial availability, currency, interval, and entitlement mapping.
- Public open-source project entitlements remain free and do not require a checkout.
- Unavailable or undecided products cannot be selected by a client-supplied plan key.
- Documentation and seed/default data describe the same catalog.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/domain exec vitest run tests/plans.test.ts
- pnpm --filter @multiplayer/domain exec vitest run tests/entitlements.test.ts
- Scenario: enumerate every PlanKey and compare its availability and price metadata with the approved T081 matrix.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- Owner: focus100%on publiccrowdfunding; private work and landing marketing paused.

<a id="t083"></a>

### T083 · Add typed Lemon Squeezy checkout configuration

**W4 · Astra · PAUSED · PAUSED**

**Dependencies:** T081. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** PAUSED by owner public-crowdfunding pivot on2026-09-05. Preserve prior evidence/candidates; private pricing and implementation do not continue.

**Owned paths / expected outputs:**

- `packages/config/src/index.ts`
- `packages/config/tests/billing-config.test.ts`
- `packages/billing/src/checkout.ts`
- `docs/architecture/deployment.md`

**Acceptance:**

- Configuration represents store ID, approved variant mappings, return URL, explicit test mode, webhook secret, and bounded provider timeout.
- Live billing fails configuration validation when any required value or approved variant is missing.
- Mock billing remains the default and requires no paid-provider credential.
- Production no longer labels live billing unsupported once the complete local integration is present.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/config exec vitest run tests/billing-config.test.ts
- pnpm --filter @multiplayer/billing exec vitest run tests/checkout.test.ts
- Scenario: load an environment with one missing approved variant and verify startup reports that exact missing mapping without contacting Lemon Squeezy.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- Owner: focus100%on publiccrowdfunding; private work and landing marketing paused.

<a id="t084"></a>

### T084 · Construct the billing adapter from runtime configuration

**W4 · Astra · PAUSED · PAUSED**

**Dependencies:** T083. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** PAUSED by owner public-crowdfunding pivot on2026-09-05. Preserve prior evidence/candidates; private pricing and implementation do not continue.

**Owned paths / expected outputs:**

- `apps/web/lib/app-instance.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/app.ts`
- `packages/server/src/index.ts`
- `packages/server/tests/billing-adapter-runtime.test.ts`

**Acceptance:**

- File-backed and PostgreSQL runtimes receive the same configured billing adapter.
- Mock defaults perform no provider network calls.
- Live configuration errors fail before a runtime is cached globally.
- Tests inject local transports and never require provider credentials.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/billing-adapter-runtime.test.ts
- pnpm --filter @multiplayer/server typecheck
- pnpm --filter @multiplayer/web typecheck

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- Owner: focus100%on publiccrowdfunding; private work and landing marketing paused.

<a id="t085"></a>

### T085 · Expose private-project checkout through AppContract

**W4 · Astra · PAUSED · PAUSED**

**Dependencies:** T082, T084, T146. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** PAUSED by owner public-crowdfunding pivot on2026-09-05. Preserve prior evidence/candidates; private pricing and implementation do not continue.

**Owned paths / expected outputs:**

- `packages/server/src/contract.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/app.ts`
- `packages/server/src/pg/economy.ts`
- `packages/server/tests/billing-checkout.test.ts`
- `packages/server/tests/pg/billing-checkout.pg.test.ts`

**Acceptance:**

- An existing billing-management capability holder can request checkout for an existing private project and approved plan.
- The server derives project identity, visibility, and sellable plan metadata instead of trusting client scope or price fields.
- Public or unlisted projects, missing projects, unsupported plans, and adapter failures return ordinary typed errors without a success result.
- File and PostgreSQL implementations have matching behavior.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/billing-checkout.test.ts
- TEST_PG=1 pnpm --filter @multiplayer/server exec vitest run tests/pg/billing-checkout.pg.test.ts --fileParallelism=false
- Scenario: use an injected local checkout transport and assert the provider request uses server-loaded subject and catalog values.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- Owner: focus100%on publiccrowdfunding; private work and landing marketing paused.

<a id="t086"></a>

### T086 · Add the private-project checkout web action

**W4 · Astra · PAUSED · PAUSED**

**Dependencies:** T085. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** PAUSED by owner public-crowdfunding pivot on2026-09-05. Preserve prior evidence/candidates; private pricing and implementation do not continue.

**Owned paths / expected outputs:**

- `apps/web/app/p/[projectSlug]/settings/billing/actions.ts`
- `apps/web/lib/form-action.ts`
- `apps/web/tests/billing-checkout-action.test.ts`

**Acceptance:**

- The action requests checkout through AppContract and redirects only after an authoritative checkout URL is returned.
- Provider timeout, rejection, and malformed response preserve the selected plan and render retryable or terminal feedback accurately.
- The action sends no price, visibility, or entitlement values supplied by the browser.
- Mock mode follows the same action contract without an external call.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/billing-checkout-action.test.ts
- Scenario: submit the same plan after a transport timeout and verify the selection is retained and no success copy appears.
- Scenario: return a local mock checkout URL and verify the redirect occurs only after the server call resolves.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- Owner: focus100%on publiccrowdfunding; private work and landing marketing paused.

<a id="t087"></a>

### T087 · Build private-project billing settings

**W4 · Fable · PAUSED · PAUSED**

**Dependencies:** T082, T085, T086, T096. **Owned resource:** frontend-workspace. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** PAUSED by owner public-crowdfunding pivot on2026-09-05. Preserve prior evidence/candidates; private pricing and implementation do not continue.

**Owned paths / expected outputs:**

- `apps/web/app/p/[projectSlug]/settings/billing/page.tsx`
- `apps/web/components/tanduna/ProjectBillingPanel.tsx`
- `apps/web/tests/project-billing-page.test.tsx`

**Acceptance:**

- The page shows the saved project visibility, current plan/lifecycle state, effective capacity, and approved upgrade choices.
- Public open-source projects are clearly free and never present a paid checkout control.
- Unknown price or provider state is labeled unavailable or pending rather than inferred.
- Loading, empty, checkout failure, keyboard, 390 px, and 320 px states are usable.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/project-billing-page.test.tsx
- pnpm --filter @multiplayer/web build
- Scenario: render free public, private unpaid, active, grace, cancelled, and provider-unavailable fixtures at desktop, 390 px, and 320 px.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- Owner: focus100%on publiccrowdfunding; private work and landing marketing paused.

<a id="t088"></a>

### T088 · Persist provider billing accounts and lifecycle records

**W4 · Astra · PAUSED · PAUSED**

**Dependencies:** T081, T146. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** PAUSED by owner public-crowdfunding pivot on2026-09-05. Preserve prior evidence/candidates; private pricing and implementation do not continue.

**Owned paths / expected outputs:**

- `packages/server/src/models.ts`
- `packages/server/src/database.ts`
- `packages/server/src/pg/economy.ts`
- `packages/db/migrations/*_billing_lifecycle.sql`
- `packages/server/tests/billing-lifecycle.test.ts`
- `packages/server/tests/pg/billing-lifecycle.pg.test.ts`

**Acceptance:**

- The data model stores provider customer, subscription, order, variant, status, period/grace timestamps, and subject linkage without treating entitlement grants as the provider record.
- Provider IDs are unique where provider semantics require it, and file/PostgreSQL round trips preserve the same fields.
- Migration is additive and compatible with existing entitlement and webhook-delivery rows.
- No provider credential or raw paid-provider payload is stored in the fixture data model.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/billing-lifecycle.test.ts
- TEST_PG=1 pnpm --filter @multiplayer/server exec vitest run tests/pg/billing-lifecycle.pg.test.ts --fileParallelism=false
- Scenario: migrate an existing database containing grants and webhook deliveries, then verify all existing rows remain readable.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- Owner: focus100%on publiccrowdfunding; private work and landing marketing paused.

<a id="t089"></a>

### T089 · Normalize the supported Lemon Squeezy lifecycle

**W4 · Astra · PAUSED · PAUSED**

**Dependencies:** T081. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** PAUSED by owner public-crowdfunding pivot on2026-09-05. Preserve prior evidence/candidates; private pricing and implementation do not continue.

**Owned paths / expected outputs:**

- `packages/billing/src/index.ts`
- `packages/billing/tests/webhook.test.ts`
- `packages/billing/tests/lifecycle.test.ts`

**Acceptance:**

- The adapter explicitly maps the approved subscription, order, payment-failure, recovery, plan-change, and cancellation events needed by the product state machine.
- Unknown event names are ignored or rejected explicitly and are never defaulted to subscription creation.
- Normalized events carry the provider IDs and timestamps required for deterministic lifecycle application.
- Local fixtures cover out-of-order, duplicate, and unsupported events without contacting Lemon Squeezy.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/billing exec vitest run tests/webhook.test.ts tests/lifecycle.test.ts
- Scenario: map an unknown event name and verify it cannot create grants.
- Scenario: normalize create, update, failed payment, recovery, plan change, cancel, and one-time order fixtures.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- Owner: focus100%on publiccrowdfunding; private work and landing marketing paused.

<a id="t090"></a>

### T090 · Apply billing lifecycle state and entitlements atomically

**W4 · Astra · PAUSED · PAUSED**

**Dependencies:** T088, T089. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** PAUSED by owner public-crowdfunding pivot on2026-09-05. Preserve prior evidence/candidates; private pricing and implementation do not continue.

**Owned paths / expected outputs:**

- `packages/billing/src/index.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/economy.ts`
- `packages/server/tests/billing-lifecycle.test.ts`
- `packages/server/tests/pg/billing-lifecycle.pg.test.ts`

**Acceptance:**

- Each accepted event updates the provider lifecycle record, delivery record, and derived grants as one file transaction or one PostgreSQL transaction.
- Failed payment enters the approved grace state, recovery restores the active state, plan changes replace the relevant subscription grants, and cancellation expires only that subscription's grants.
- Duplicate and out-of-order deliveries converge without duplicate grants or stale-state regression.
- File and PostgreSQL results match for the same event sequence.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/billing-lifecycle.test.ts
- TEST_PG=1 pnpm --filter @multiplayer/server exec vitest run tests/pg/billing-lifecycle.pg.test.ts --fileParallelism=false
- Scenario: replay and reorder the same lifecycle fixtures in file and PostgreSQL backends and compare saved status and effective entitlements.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- Owner: focus100%on publiccrowdfunding; private work and landing marketing paused.

<a id="t091"></a>

### T091 · Implement a complete mock billing state machine

**W4 · Astra · PAUSED · PAUSED**

**Dependencies:** T089, T090. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** PAUSED by owner public-crowdfunding pivot on2026-09-05. Preserve prior evidence/candidates; private pricing and implementation do not continue.

**Owned paths / expected outputs:**

- `packages/billing/src/mock.ts`
- `packages/billing/src/index.ts`
- `packages/billing/tests/mock-lifecycle.test.ts`
- `apps/web/app/app/settings/billing/mock-confirm/page.tsx`
- `apps/web/tests/mock-billing-flow.test.ts`

**Acceptance:**

- Mock checkout confirmation drives the same normalized event and lifecycle application used by live mode.
- Subscription activation, plan change, failed payment, grace recovery, cancellation, and one-time capacity assignment are injectable without provider credentials.
- Repeated confirmation or refresh is idempotent and cannot duplicate entitlements.
- The UI labels the flow as local mock billing.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/billing exec vitest run tests/mock-lifecycle.test.ts
- pnpm --filter @multiplayer/web exec vitest run tests/mock-billing-flow.test.ts
- Scenario: complete and refresh one mock checkout twice, then verify one lifecycle record and one effective grant set.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- Owner: focus100%on publiccrowdfunding; private work and landing marketing paused.

<a id="t092"></a>

### T092 · Build checkout return and recovery UX

**W4 · Fable · PAUSED · PAUSED**

**Dependencies:** T090, T091. **Owned resource:** frontend-workspace. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** PAUSED by owner public-crowdfunding pivot on2026-09-05. Preserve prior evidence/candidates; private pricing and implementation do not continue.

**Owned paths / expected outputs:**

- `apps/web/app/p/[projectSlug]/settings/billing/return/page.tsx`
- `apps/web/components/tanduna/BillingReturnStatus.tsx`
- `apps/web/tests/billing-return.test.tsx`

**Acceptance:**

- The return page distinguishes checkout initiated, provider returned, lifecycle pending, active, and failed states using saved server facts.
- It never reports an active plan solely because the browser returned from checkout.
- Reload and retry preserve the project and chosen plan, and a delayed webhook can advance the page to active without another purchase.
- Keyboard focus and compact layouts keep recovery actions understandable.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/billing-return.test.tsx
- Scenario: return before the lifecycle event, reload, apply the event, and verify the page changes from pending to active.
- Scenario: simulate checkout transport failure and verify selected plan and retry context remain visible.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- Owner: focus100%on publiccrowdfunding; private work and landing marketing paused.

<a id="t093"></a>

### T093 · Add customer portal session integration

**W4 · Astra · PAUSED · PAUSED**

**Dependencies:** T084, T088. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** PAUSED by owner public-crowdfunding pivot on2026-09-05. Preserve prior evidence/candidates; private pricing and implementation do not continue.

**Owned paths / expected outputs:**

- `packages/billing/src/portal.ts`
- `packages/billing/src/index.ts`
- `packages/billing/tests/portal.test.ts`
- `packages/server/src/contract.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/app.ts`
- `apps/web/tests/billing-portal-action.test.ts`

**Acceptance:**

- The billing provider can create a bounded customer-portal session for the saved provider customer attached to a billing subject.
- The server derives provider customer and return destination from saved state.
- Missing customer, provider rejection, malformed response, and timeout produce truthful retry behavior.
- Mock mode provides a local portal fixture that exercises the same application contract.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/billing exec vitest run tests/portal.test.ts
- pnpm --filter @multiplayer/web exec vitest run tests/billing-portal-action.test.ts
- Scenario: inject accepted, rejected, malformed, and non-cooperative local transports; verify no redirect occurs before a valid portal URL.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- Owner: focus100%on publiccrowdfunding; private work and landing marketing paused.

<a id="t094"></a>

### T094 · Implement provider reconciliation with a mock source

**W4 · Astra · PAUSED · PAUSED**

**Dependencies:** T088, T089, T090. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** PAUSED by owner public-crowdfunding pivot on2026-09-05. Preserve prior evidence/candidates; private pricing and implementation do not continue.

**Owned paths / expected outputs:**

- `packages/billing/src/reconciliation.ts`
- `packages/billing/tests/reconciliation.test.ts`
- `packages/server/src/billing-reconciliation.ts`
- `packages/server/tests/billing-reconciliation.test.ts`
- `packages/server/tests/pg/billing-reconciliation.pg.test.ts`

**Acceptance:**

- A resumable service compares saved subscription/order state with a provider page or mock store and emits the same normalized lifecycle changes as webhooks.
- Paging cursor, last successful check, failure detail, and retry state are persisted.
- A partial provider failure does not mark untouched subjects reconciled or revoke unrelated grants.
- Repeated reconciliation converges without duplicate grants.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/billing exec vitest run tests/reconciliation.test.ts
- pnpm --filter @multiplayer/server exec vitest run tests/billing-reconciliation.test.ts
- TEST_PG=1 pnpm --filter @multiplayer/server exec vitest run tests/pg/billing-reconciliation.pg.test.ts --fileParallelism=false
- Scenario: interrupt after one mock provider page, resume from the saved cursor, and verify exact lifecycle convergence.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- Owner: focus100%on publiccrowdfunding; private work and landing marketing paused.

<a id="t095"></a>

### T095 · Choose the billing reconciliation scheduler

**W4 · Root · PAUSED · PAUSED**

**Dependencies:** T094. **Owned resource:** root-integration. **Route:** root integrator.

**Current evidence:** PAUSED by owner public-crowdfunding pivot on2026-09-05. Preserve prior evidence/candidates; private pricing and implementation do not continue.

**Owned paths / expected outputs:**

- `docs/operations/webhook-reconciliation.md`
- `docs/adr/0012_billing_reconciliation_scheduler.md`

**Acceptance:**

- One scheduler is selected for hosted billing reconciliation, with cadence, timeout, concurrency, retry, and ownership recorded.
- Local development retains an explicit command that runs the same reconciliation service.
- The decision states the expected Vercel or Supabase cost envelope and rollback path.

**Tests and runtime proof:**

- Scenario: compare Vercel Cron and Supabase scheduled execution against the implemented T094 runtime and record the selected owner and cadence.
- Scenario: run the local reconciliation command twice against a mock store and verify the second run is a no-op.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Decision / boundary:** Select Vercel Cron or Supabase scheduling only after T094 establishes runtime duration, paging, and retry needs.

**Recorded evidence:**

- Owner: focus100%on publiccrowdfunding; private work and landing marketing paused.

<a id="t096"></a>

### T096 · Build subscription recovery and downgrade resolution

**W4 · Fable · PAUSED · PAUSED**

**Dependencies:** T090, T093. **Owned resource:** frontend-workspace. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** PAUSED by owner public-crowdfunding pivot on2026-09-05. Preserve prior evidence/candidates; private pricing and implementation do not continue.

**Owned paths / expected outputs:**

- `apps/web/components/tanduna/BillingLifecyclePanel.tsx`
- `apps/web/components/tanduna/CapacityResolution.tsx`
- `apps/web/tests/billing-lifecycle-ui.test.tsx`

**Acceptance:**

- Active, payment-failed, grace, recovering, scheduled-cancel, cancelled, and provider-unavailable states use saved timestamps and lifecycle status.
- Downgrade never hides existing data and offers only valid resolution actions from current entitlement usage.
- Portal, retry, archive, complete-slot, and capacity choices appear only when their backing action exists.
- No state invents a grace deadline, successful recovery, or provider charge.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/billing-lifecycle-ui.test.tsx
- Scenario: render active usage above the downgraded limit and verify reading remains available while only new over-limit actions are blocked.
- Scenario: render each lifecycle fixture at desktop, 390 px, and 320 px with keyboard navigation.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- Owner: focus100%on publiccrowdfunding; private work and landing marketing paused.

<a id="t097"></a>

### T097 · Expose billing activity and internal credit history

**W4 · Fable · PAUSED · PAUSED**

**Dependencies:** T088, T090, T138. **Owned resource:** frontend-workspace. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** PAUSED by owner public-crowdfunding pivot on2026-09-05. Preserve prior evidence/candidates; private pricing and implementation do not continue.

**Owned paths / expected outputs:**

- `apps/web/app/p/[projectSlug]/treasury/page.tsx`
- `apps/web/components/tanduna/BillingActivity.tsx`
- `apps/web/tests/billing-activity.test.tsx`

**Acceptance:**

- The project view lists saved subscription/order lifecycle activity separately from append-only BUILD_CREDIT entries.
- Entries show provider status, effective dates, capacity source, allocation, and expiry only when stored.
- BUILD_CREDIT remains labeled as an internal non-cash unit with no withdrawal control.
- Consume the accepted T138 projection and keep all persistence/query changes outside Fable ownership.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/billing-activity.test.tsx

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- Owner: focus100%on publiccrowdfunding; private work and landing marketing paused.

<a id="t098"></a>

### T098 · Configure the approved Lemon Squeezy test catalog

**W4 · Root · PAUSED · PAUSED**

**Dependencies:** T081, T083, T090, T094, T146. **Owned resource:** root-integration. **Route:** root integrator.

**Current evidence:** PAUSED by owner public-crowdfunding pivot on2026-09-05. Preserve prior evidence/candidates; private pricing and implementation do not continue.

**Owned paths / expected outputs:**

- `docs/operations/lemon-squeezy-configuration.md`
- `docs/operations/deployment.md`

**Acceptance:**

- An approved Lemon Squeezy test store contains exactly the approved products and variants from T081.
- Variant IDs, checkout return URL, canonical webhook URL, test mode, and credential ownership are recorded in the environment inventory without committing secrets.
- The configured webhook path matches the implemented route and the billing architecture/runbooks.
- No live-sale product is enabled by this task.

**Tests and runtime proof:**

- Scenario: read back the test-store products and variants and compare IDs, amounts, currency, interval, and status with the approved T081 matrix.
- Scenario: send a provider test delivery to the canonical staging webhook URL and verify one saved delivery and the expected lifecycle transition.
- Scenario: verify documentation no longer disagrees between /api/v1/billing/webhook and /api/webhooks/lemonsqueezy.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Decision / boundary:** Requires explicit approval for provider credential use and external test-store/webhook configuration after the catalog is approved.

**Recorded evidence:**

- Owner: focus100%on publiccrowdfunding; private work and landing marketing paused.

<a id="t099"></a>

### T099 · Run disposable Lemon Squeezy lifecycle acceptance

**W4 · Root · PAUSED · PAUSED**

**Dependencies:** T092, T093, T094, T098. **Owned resource:** root-integration. **Route:** root integrator.

**Current evidence:** PAUSED by owner public-crowdfunding pivot on2026-09-05. Preserve prior evidence/candidates; private pricing and implementation do not continue.

**Owned paths / expected outputs:**

- `docs/operations/lemon-squeezy-acceptance.md`
- `docs/operations/webhook-reconciliation.md`

**Acceptance:**

- One approved test-mode checkout is correlated from creation through provider return, saved lifecycle event, and exact effective private-project entitlement.
- Plan change, failed payment/grace, recovery, portal cancellation, duplicate delivery, and reconciliation are proven on the same disposable subject where the provider supports those test states.
- Provider and application test residue is cleaned up or explicitly retained when provider records are immutable, with exact final counts reported.
- Results remain labeled test-mode acceptance and do not imply live-sale or production acceptance.

**Tests and runtime proof:**

- Scenario: execute the approved test-mode lifecycle end to end and correlate checkout, customer, subscription/order, delivery, lifecycle row, and entitlement IDs.
- Scenario: replay a delivery and run reconciliation twice; verify one effective grant set and no stale lifecycle regression.
- Scenario: read back provider and application state after cleanup and report exact remaining disposable records.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Decision / boundary:** Requires point-of-action approval for paid-provider test actions and cleanup. Billing security-bound assertions remain a pointer to a separately authorized billing release-acceptance review; they are not investigated or specified by this roadmap lane.

**Recorded evidence:**

- Owner: focus100%on publiccrowdfunding; private work and landing marketing paused.

<a id="t100"></a>

### T100 · Add typed PostHog runtime configuration

**W4 · Astra · AUTOMATED_PASS · READY**

**Dependencies:** None. **Owned resource:** web-host-config. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** Typed configuration and shared file/PostgreSQL web-runtime composition are integrated. Disabled is the default; no provider call was made.

**Owned paths / expected outputs:**

- `packages/config/src/index.ts`
- `packages/config/tests/analytics-config.test.ts`
- `apps/web/lib/app-instance.ts`
- `apps/web/tests/analytics-runtime.test.ts`
- `docs/product/tanduna-analytics.md`

**Acceptance:**

- Configuration exposes an explicit disabled or PostHog mode, host, project token, and bounded timeout.
- Disabled is the default and performs no network request.
- PostHog mode with missing or malformed values fails configuration validation before use.
- File-backed and PostgreSQL web runtimes receive the same configured adapter, and the documented environment names match the runtime constructor.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/config exec vitest run tests/analytics-config.test.ts
- pnpm --filter @multiplayer/web exec vitest run tests/analytics-runtime.test.ts
- pnpm --filter @multiplayer/server exec vitest run tests/poll-analytics.test.ts
- pnpm --filter @multiplayer/config typecheck && pnpm --filter @multiplayer/web typecheck

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- Different Astra approved frozen R2 after reproducing warm-cache validation, cold correction, retry and stale-rejection behavior.
- Root reviewed and contextually integrated all five files; actual-primary config 16/16 and runtime 8/8 tests plus config/web typechecks pass. Provider fixture only.
- Root existingpollanalytics6/6tests pass using local transport.

**Current worker:** astra_jams_ui. **Critic:** astra_poll_resources_critic. **Workspace:** `/Users/lsantana/Developer/tanduna-local-work/backend-continuation-20260904/analytics-config-builder`.

<a id="t101"></a>

### T101 · Persist internal analytics events and delivery state

**W4 · Astra · PLANNED · DEPENDENCY**

**Dependencies:** T100. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** Poll analytics currently awaits one in-process transport attempt after a mutation and returns its status to no durable store; only the product rows prove the mutation after restart.

**Owned paths / expected outputs:**

- `packages/server/src/analytics.ts`
- `packages/server/src/models.ts`
- `packages/server/src/database.ts`
- `packages/server/src/pg/analytics.ts`
- `packages/db/migrations/*_product_analytics_events.sql`
- `packages/server/tests/analytics-delivery.test.ts`
- `packages/server/tests/pg/analytics-delivery.pg.test.ts`

**Acceptance:**

- Successful product mutations append a minimal internal event before provider delivery is attempted.
- Delivery status records disabled, accepted transport, retryable failure, terminal failure, attempt count, and last attempt without changing mutation success.
- Retrying a delivery cannot duplicate the internal event, and provider failure remains observable after process restart.
- File and PostgreSQL backends preserve matching event and delivery semantics.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/analytics-delivery.test.ts
- TEST_PG=1 pnpm --filter @multiplayer/server exec vitest run tests/pg/analytics-delivery.pg.test.ts --fileParallelism=false
- Scenario: fail delivery, restart the file runtime, retry with a local accepted transport, and verify one internal event with updated attempts.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t102"></a>

### T102 · Define and instrument the product and commercial event taxonomy

**W4 · Astra · PLANNED · DEPENDENCY**

**Dependencies:** T081, T101. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** The implemented adapter supports four poll events only; browser autocapture, identity changes, commercial funnel events, and other product milestones are outside the current adapter.

**Owned paths / expected outputs:**

- `docs/product/tanduna-analytics.md`
- `packages/server/src/analytics.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/analytics.ts`
- `packages/server/tests/product-analytics.test.ts`
- `packages/server/tests/pg/product-analytics.pg.test.ts`

**Acceptance:**

- A versioned taxonomy covers the minimum discovery, project creation, private-project checkout, checkout return, subscription lifecycle, Build Jam registration, proposal, vote, and decision milestones needed for product analysis.
- Each event has a concrete emission point, actor/subject identity rule, allowed property list, and duplicate-counting rule.
- Payloads retain the current exclusion of proposal text, option/ballot content, estimate prose, repository content, and profile fields.
- File and PostgreSQL mutations emit matching event names and properties only after their saved state is authoritative.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/product-analytics.test.ts
- TEST_PG=1 pnpm --filter @multiplayer/server exec vitest run tests/pg/product-analytics.pg.test.ts --fileParallelism=false
- Scenario: serialize every event fixture and assert it contains only the taxonomy allowlist and no user-authored content.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t103"></a>

### T103 · Verify PostHog ingestion and build the approved dashboards

**W4 · Root · PLANNED · DEFERRED**

**Dependencies:** T100, T101, T102. **Owned resource:** root-integration. **Route:** root integrator.

**Current evidence:** The frozen state records 6/6 file/transport analytics tests and 1/1 PostgreSQL analytics test, plus accepted/error/timeout behavior against a local receiver without contacting PostHog; provider ingestion, query visibility, project configuration, and dashboards remain unverified.

**Owned paths / expected outputs:**

- `docs/operations/posthog-acceptance.md`
- `docs/product/tanduna-analytics.md`

**Acceptance:**

- An approved PostHog project is configured with the exact host and project token in a non-production environment.
- Each taxonomy event is read back as queryable with its expected timestamp, distinct ID, and allowed properties.
- Dashboards report defined funnels and lifecycle counts from real ingested test events without inventing activation, revenue, retention, or conversion claims.
- Provider errors, disabled mode, and delayed ingestion are documented separately from product mutation success.

**Tests and runtime proof:**

- Scenario: emit one synthetic event of each approved taxonomy type, then query PostHog and correlate the internal event ID with the provider-visible event.
- Scenario: disable analytics and repeat a product mutation; verify the internal event records disabled delivery and PostHog receives nothing.
- Scenario: compare dashboard totals with the exact synthetic fixture set before deleting or retaining it according to the approved cleanup plan.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Decision / boundary:** Requires explicit approval to create or mutate a PostHog project, set its credential, emit provider test data, and configure dashboards.

<a id="t104"></a>

### T104 · Create a local Vercel and Supabase deployment candidate

**W4 · Astra · PLANNED · DEPENDENCY**

**Dependencies:** T083, T084, T100. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** A narrower public-beta candidate is prepared and deployed: apps/web root, Next build, Node22, Supabase transaction pooler, external migrations, configured CA and 22 Vercel environment keys. Local and hosted builds pass. The broader catalog/analytics verifier and runbook acceptance below remains pending; this task is not closed by the beta deployment.

**Owned paths / expected outputs:**

- `vercel.json`
- `apps/web/next.config.ts`
- `packages/config/src/index.ts`
- `supabase/config.toml`
- `scripts/verify-deployment-candidate.mjs`
- `docs/operations/deployment.md`
- `docs/operations/database-migrations.md`

**Acceptance:**

- The repository declares the web build root, build command, runtime assumptions, serverless database connection mode, migration precondition, and provider environment inventory for Vercel plus Supabase.
- A local verification command fails when required billing, analytics, database, or application values for the selected modes are absent and does not print secret values.
- The production web build succeeds with mock/disabled providers and no cloud access.
- The runbooks name the actual billing webhook path and separate local readiness from deployed evidence.

**Tests and runtime proof:**

- node scripts/verify-deployment-candidate.mjs --mode=mock
- NEXT_PUBLIC_APP_NAME=Tanduna PERSISTENCE_MODE=file GITHUB_MODE=mock BILLING_MODE=mock STORAGE_MODE=local pnpm --filter @multiplayer/web build
- pnpm --filter @multiplayer/config exec vitest run tests/billing-config.test.ts
- Scenario: validate a synthetic live-provider environment containing placeholder values and verify only missing variable names are reported.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t105"></a>

### T105 · Run the approved staging operations acceptance

**W4 · Root · PLANNED · DEFERRED**

**Dependencies:** T095, T098, T103, T104. **Owned resource:** root-integration. **Route:** root integrator.

**Current evidence:** Vercel, Supabase, Lemon Squeezy, and PostHog are selected providers, but no current staging deployment, domain binding, hosted migration, provider delivery, backup restore, monitoring, or cost evidence exists; tanduna.com registration alone is not deployment proof.

**Owned paths / expected outputs:**

- `docs/operations/deployment.md`
- `docs/operations/backups.md`
- `docs/operations/database-migrations.md`
- `docs/operations/webhook-reconciliation.md`
- `docs/operations/cost-controls.md`
- `docs/operations/staging-acceptance.md`

**Acceptance:**

- An approved staging Vercel project and Supabase project deploy the exact candidate after migrations succeed, with the configured Lemon test integration and optional PostHog integration.
- The staging URL, database/pool mode, provider callback destinations, domain-binding status, and rollback target are read back from their actual surfaces.
- A disposable backup/restore drill recovers billing lifecycle, internal analytics delivery state, webhook deliveries, grants, and ledger entries, then reconciliation converges provider-backed state.
- Operational checks record restore time, reconciliation lag, database usage, serverless execution, provider delivery failures, and current cost against approved thresholds.
- Any tanduna.com DNS or domain binding change occurs only with point-of-action approval and is reported separately from a successful staging deployment.

**Tests and runtime proof:**

- Scenario: apply all migrations to an empty disposable staging database, deploy the exact web candidate, and read back the deployed revision and environment mode.
- Scenario: seed disposable commercial and analytics records, take a staging backup, restore to another disposable database, run reconciliation, and compare exact record and entitlement counts.
- Scenario: redeploy the previous known-good staging candidate and verify the rollback procedure and schema compatibility.
- Scenario: read Vercel, Supabase, Lemon Squeezy, PostHog, DNS, and monitoring surfaces after the drill and report verified, failed, and untested checks separately.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Decision / boundary:** Requires point-of-action approval for cloud project creation or mutation, deployment, credentials, DNS/domain changes, provider test traffic, backup/restore, and any paid usage.

<a id="t106"></a>

### T106 · Project capacity allowance contract and persistence

**W6 · Astra · PLANNED · DEFERRED**

**Dependencies:** None. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** The investor allowance preview is in-memory. The real integrated allowance journey is not proven.

**Owned paths / expected outputs:**

- `packages/domain/src/`
- `packages/server/src/`
- `packages/db/migrations/`

**Acceptance:**

- One contributor can dedicate bounded capacity to one project with explicit units, time bounds and execution environment.
- The record distinguishes allowed capacity from provider credits transferred and measured usage.

**Tests and runtime proof:**

- Future local file/PostgreSQL create-read-update lifecycle using disposable data; no test runs while deferred.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Decision / boundary:** Execution-dependent work remains deferred under the owner's no-security/no-runner instruction; resume only after explicit scope change.

<a id="t107"></a>

### T107 · Contributor allowance and initiative allocation interface

**W6 · Fable · PLANNED · DEFERRED**

**Dependencies:** T106. **Owned resource:** frontend-workspace. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** Crowdfunding scenario is being implemented; no authoritative contribution control is integrated.

**Owned paths / expected outputs:**

- `apps/web/app/projects/`
- `apps/web/components/tanduna/`

**Acceptance:**

- A contributor understands the selected project, initiative, limits and environment before confirming.
- The screen reports a saved allowance only after persistence and distinguishes a scenario from a real allocation.

**Tests and runtime proof:**

- Future browser ordinary save, correction, retry, mobile and keyboard journey; frozen backend contract required first.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Decision / boundary:** Depends on the deferred allowance and execution boundary.

<a id="t108"></a>

### T108 · Project contribution totals with attributable usage

**W6 · Astra · PLANNED · DEFERRED**

**Dependencies:** T106. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** No integrated authoritative project capacity meter; existing treasury balance is a different internal unit.

**Owned paths / expected outputs:**

- `packages/server/src/`
- `packages/domain/src/`

**Acceptance:**

- Project totals separately show allowance, reserved capacity and provider-reported consumption.
- Unknown or estimated usage is never counted as measured contribution or silently converted to voting weight.

**Tests and runtime proof:**

- Future file/PostgreSQL aggregation with unknown, estimated and measured fixtures; reconcile totals to source records.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Decision / boundary:** Requires deferred execution/usage provenance work.

<a id="t109"></a>

### T109 · Task reservation against project allowance

**W6 · Astra · PLANNED · DEFERRED**

**Dependencies:** T106. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** Existing pledges and leases do not complete the new standing project-allowance contract.

**Owned paths / expected outputs:**

- `packages/server/src/`
- `packages/domain/src/`

**Acceptance:**

- Eligible immutable task revisions reserve capacity against the selected project allowance.
- A reservation is not reported as completed work or consumed provider tokens.

**Tests and runtime proof:**

- Future local reservation lifecycle and multi-task balance reconciliation after execution work is authorized.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Decision / boundary:** Execution work is deferred.

<a id="t110"></a>

### T110 · Automatic eligible-task dispatch

**W6 · Astra · PLANNED · DEFERRED**

**Dependencies:** T109. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** Real automatic execution remains disconnected according to the existing handoff.

**Owned paths / expected outputs:**

- `packages/server/src/`
- `apps/edge/`

**Acceptance:**

- Maintainers can dispatch eligible tasks within a contributor's saved allowance without another per-launch interaction.
- A dispatch produces a traceable queued work item and honest status.

**Tests and runtime proof:**

- Future real ordinary dispatch acceptance scenario; the current isolated tests do not establish the integrated path.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Decision / boundary:** Do not inspect, change or test the gateway while execution/security scope is deferred.

<a id="t111"></a>

### T111 · Simple installable computer connector interface

**W6 · Fable · PLANNED · DEFERRED**

**Dependencies:** T106. **Owned resource:** frontend-workspace. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** Owner chose a small connector; existing desktop shell does not prove this new journey.

**Owned paths / expected outputs:**

- `apps/runner-desktop/`

**Acceptance:**

- The installed connector exposes connection, status and local pause/stop with a simple interface.
- Project collaboration and governance stay in the website; it is not a second full desktop product.

**Tests and runtime proof:**

- Future installed-device usability and status/recovery scenarios on the supported target after scope approval.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Decision / boundary:** Runner work remains deferred; supported first device target requires confirmation before distribution.

<a id="t112"></a>

### T112 · Connector and website status continuity

**W6 · Astra · PLANNED · DEFERRED**

**Dependencies:** T111. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** Known CLI pairing continuity and dispatch-loop gaps remain deferred.

**Owned paths / expected outputs:**

- `apps/runner-desktop/`
- `crates/runner-cli/`
- `apps/edge/`

**Acceptance:**

- The website and installed connector describe the same machine and current connection state.
- Restarting the connector restores the documented ordinary workflow without inventing online state.

**Tests and runtime proof:**

- Future installed-device restart and website status comparison; no runner tests now.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Decision / boundary:** Runner/security-dependent integration is not authorized.

<a id="t113"></a>

### T113 · Offline machine queue and reconnect journey

**W6 · Astra · PLANNED · DEFERRED**

**Dependencies:** T110, T112. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** Only the separate investor simulation exercised this outcome; real platform evidence is absent.

**Owned paths / expected outputs:**

- `apps/edge/`
- `crates/runner-core/`
- `packages/server/src/`

**Acceptance:**

- Work for an offline machine visibly queues and can resume after the same machine reconnects.
- A disconnected machine is not falsely described as having stopped or completed its task.

**Tests and runtime proof:**

- Future ordinary disconnect/reconnect/restart end-to-end run on a disposable repository.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Decision / boundary:** Execution work remains deferred.

<a id="t114"></a>

### T114 · Build room with real execution evidence

**W6 · Fable · PLANNED · DEFERRED**

**Dependencies:** T110, T113. **Owned resource:** frontend-workspace. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** Build and run routes remain outside the accepted community UI batch and depend on deferred execution.

**Owned paths / expected outputs:**

- `apps/web/app/p/[projectSlug]/builds/`
- `apps/web/app/p/[projectSlug]/runs/`

**Acceptance:**

- The build room presents real task, machine, progress and returned checks with clear pending/failed/completed states.
- Simulated output is identified and never promoted to a real completion claim.

**Tests and runtime proof:**

- Future browser live/reconnected/failed run states against the approved real event contract.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Decision / boundary:** No build-room execution wiring or testing until the deferred scope resumes.

<a id="t115"></a>

### T115 · Real Codex task adapter

**W6 · Astra · PLANNED · DEFERRED**

**Dependencies:** T110, T112. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** Existing simulated completion metadata is not a real Codex contribution.

**Owned paths / expected outputs:**

- `crates/codex-adapter/`
- `crates/runner-core/`

**Acceptance:**

- One bounded task executes actual repository work with the approved local Codex route.
- Reported checks and changed files correspond to real process results; provider-limit state is honest.

**Tests and runtime proof:**

- Future disposable real repository run and provider-limit/restart acceptance after scope and usage authority.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Decision / boundary:** Execution and provider-consuming runs are deferred.

<a id="t116"></a>

### T116 · Real Claude Code task adapter

**W6 · Astra · PLANNED · DEFERRED**

**Dependencies:** T110, T112. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** Using Claude Code to develop Tanduna is separate from implementing the product's Claude adapter.

**Owned paths / expected outputs:**

- `crates/`
- `packages/runner-protocol/`

**Acceptance:**

- The product supports the approved Claude Code route through the contributor-controlled runtime.
- The adapter preserves actual output, interruption and provider-limit status without fabricated work.

**Tests and runtime proof:**

- Future disposable real repository scenario, using explicitly approved included or paid capacity.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Decision / boundary:** Execution work and provider eligibility validation remain deferred.

<a id="t117"></a>

### T117 · Returned contribution through GitHub draft review

**W6 · Astra · PLANNED · DEFERRED**

**Dependencies:** T115, T116, T074. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** No real end-to-end task-to-draft-contribution proof exists in the current milestone.

**Owned paths / expected outputs:**

- `packages/github/`
- `crates/`
- `packages/server/src/`

**Acceptance:**

- A real execution returns attributable branch, changes, checks and a draft contribution for human review.
- GitHub remains source authority and no protected branch is automatically merged or deployed.

**Tests and runtime proof:**

- Future exact disposable-repository end-to-end acceptance; remote mutations require explicit destination authority.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Decision / boundary:** Deferred execution plus separate remote-write approval.

<a id="t118"></a>

### T118 · Team and dedicated hosted execution scope

**W6 · Root · PLANNED · DEFERRED**

**Dependencies:** T106. **Owned resource:** root-integration. **Route:** root integrator.

**Current evidence:** Team and dedicated hosted environments are product intent; no hosted service was provisioned.

**Owned paths / expected outputs:**

- `docs/product/2026-09-04-capacity-direction.md`

**Acceptance:**

- The owner selects the supported team/hosted pilot environment and its operating-cost boundary.
- Personal, team and hosted execution claims remain separate until individually demonstrated.

**Tests and runtime proof:**

- Decision review only now; any future environment acceptance must use its actual target.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Decision / boundary:** Infrastructure, spending and execution scope must be authorized before implementation.

<a id="t119"></a>

### T119 · Known deferred security work disposition

**W6 · Root · PLANNED · DEFERRED**

**Dependencies:** None. **Owned resource:** root-integration. **Route:** root integrator.

**Current evidence:** The owner twice explicitly stopped all cyber/security work.

**Owned paths / expected outputs:**

- `docs/security-future-work.md`

**Acceptance:**

- The existing deferred items remain explicitly unresolved in release claims.
- Only a fresh owner instruction can reactivate their investigation, implementation or tests.

**Tests and runtime proof:**

- No security tests or investigation authorized; retain the existing future-work document as the sole detailed list.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Decision / boundary:** Explicit owner scope change required; this roadmap does not reopen the work.

<a id="t120"></a>

### T120 · Integrated public governance acceptance journey

**W5 · Root · PLANNED · DEPENDENCY**

**Dependencies:** T001, T002. **Owned resource:** root-integration. **Route:** root integrator.

**Current evidence:** The individual current flows have local evidence; the new integrated crowdfunding journey is pending.

**Owned paths / expected outputs:**

- `apps/web/`
- `packages/server/`

**Acceptance:**

- A person discovers a project, opens a capacity scenario, joins an ordinary conversation and understands the saved proposal estimates.
- An eligible author updates analysis before voting; participants open, vote and see the saved result without manual feedback repair.

**Tests and runtime proof:**

- Browser desktop/390/320 ordinary journey using disposable local fixtures, keyboard and error recovery; exact related form and governance suites only.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t121"></a>

### T121 · Private-team planning acceptance journey

**W5 · Root · PAUSED · PAUSED**

**Dependencies:** T051, T054, T055, T087. **Owned resource:** root-integration. **Route:** root integrator.

**Current evidence:** PAUSED by owner public-crowdfunding pivot on2026-09-05. Preserve prior evidence/candidates; private pricing and implementation do not continue.

**Owned paths / expected outputs:**

- `apps/web/`
- `packages/server/`

**Acceptance:**

- A private team compares token ranges, expected provider charges and developer effort and records a decision.
- The journey distinguishes Tanduna fees from inference charges and does not claim executed work.

**Tests and runtime proof:**

- Future ordinary private-team browser scenario on disposable local data after its estimate and planning tasks are integrated; no access-control tests in this scope.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- Owner: focus100%on publiccrowdfunding; private work and landing marketing paused.

<a id="t122"></a>

### T122 · Owner validation of crowdfunding and workspace quality

**W5 · Root · PLANNED · DEPENDENCY**

**Dependencies:** T120. **Owned resource:** root-integration. **Route:** root integrator.

**Current evidence:** Linear was chosen, but the newest community/discovery work has no owner visual acceptance.

**Owned paths / expected outputs:**

- `docs/design/FABLE-UI-REBUILD-HANDOFF.md`

**Acceptance:**

- Lucas reviews the exact current rendered discovery, project story, scenario and workspace and gives explicit feedback.
- Material feedback is converted to owned correction tasks; agent approval is not labeled user acceptance.

**Tests and runtime proof:**

- Observed user review of the running preview with concrete task prompts; no inferred satisfaction score.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t123"></a>

### T123 · Exact local release candidate and reproducible build

**W7 · Root · PLANNED · DEPENDENCY**

**Dependencies:** T030, T120, T121, T122, T117, T119, T099, T103, T105, T141. **Owned resource:** root-integration. **Route:** root integrator.

**Current evidence:** Current local builds and selected runtime checks pass; the complete v1 journey is unfinished.

**Owned paths / expected outputs:**

- `.planning/`
- `docs/operations/`
- `package.json`

**Acceptance:**

- The candidate is identified by ordinary branch/commit and diff with all required local product journeys and unresolved release gates listed.
- A clean documented setup produces the same runnable application without treating a preview as release verification.

**Tests and runtime proof:**

- Exact candidate build, relevant package/integration/runtime acceptance and recovery checks; excluded work cannot be silently marked passed.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t124"></a>

### T124 · Approved Vercel and Supabase production rollout

**W7 · Root · PLANNED · DECISION**

**Dependencies:** T123, T104, T105. **Owned resource:** root-integration. **Route:** root integrator.

**Current evidence:** Lucas authorized the public beta and dedicated Supabase project at +$10/month. Production deployment dpl_EYSuevRASja7x2ccNZajm9imFgBB is READY at tanduna.com; eight ordinary live routes returned 200 and Chrome reached GitHub identity consent. Email SMTP handoff, completed sign-in and real-owner campaign import remain pending. Full-product rollout acceptance and a concrete rollback runbook are not closed by this initial beta.

**Owned paths / expected outputs:**

- `docs/operations/`
- `supabase/`

**Acceptance:**

- Lucas approves the exact candidate, destination, configuration and production effects before rollout.
- Deployment is verified at the actual Vercel/Supabase target and rollback remains a concrete documented operation.

**Tests and runtime proof:**

- Actual-target deployment and persistence smoke checks for the authorized candidate; distinguish the initial public beta from the full-product rollout and its remaining prerequisites.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Decision / boundary:** Initial public-beta deployment and its Supabase/GitHub configuration are authorized. GitHub's app-access consent and the Computer Use SMTP credential handoff remain pending; full-product release scope remains separate.

<a id="t125"></a>

### T125 · Live product and service acceptance

**W7 · Root · PLANNED · DECISION**

**Dependencies:** T124, T099, T103, T117. **Owned resource:** root-integration. **Route:** root integrator.

**Current evidence:** No production, live billing, live analytics or complete real-execution acceptance claim is supported.

**Owned paths / expected outputs:**

- `docs/operations/`
- `.planning/STATE.md`

**Acceptance:**

- The deployed public and private ordinary journeys use the intended providers and persist their results.
- Payment, analytics, source-control and execution claims each have matching target evidence; local mocks are not promoted.

**Tests and runtime proof:**

- Future actual-target acceptance scenarios with authorized disposable data and separately approved spending/provider mutations; cleanup and remaining limitations reported.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Decision / boundary:** Actual provider actions, test spending and production fixture cleanup require matching authority.

<a id="t126"></a>

### T126 · Design notification preferences and project mutes

**W1 · Fable · PLANNED · DEPENDENCY**

**Dependencies:** T059. **Owned resource:** frontend-workspace. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** No notification_preferences model, contract, or /app/settings/notifications route exists in the frozen candidate.

**Owned paths / expected outputs:**

- `apps/web/app/app/settings/notifications/page.tsx`
- `apps/web/components/tanduna/NotificationPreferencesForm.tsx`
- `apps/web/tests/notification-preferences-form.test.ts`

**Acceptance:**

- Users can persist in-app category preferences, project mutes, and digest frequency through the settings route.
- Ordinary validation, rejected writes, and transport failures retain every checkbox, select value, and project selection; success appears only after persistence.
- Muted categories suppress future in-app notification creation without deleting existing inbox history.
- Email and web-push delivery remain disabled until separately configured and are described as unavailable rather than silently accepted.
- Consume the accepted backend contract; do not add a second persistence model or change unowned server code.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/notification-preferences-form.test.ts
- Browser: at /app/settings/notifications, change categories, digest frequency, and one project mute; verify retained controls after a failed save and persisted values after reload.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t127"></a>

### T127 · Design paginated channel history and unread navigation

**W1 · Fable · PLANNED · DEPENDENCY**

**Dependencies:** T060. **Owned resource:** frontend-workspace. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** ScopedChannelView currently returns every MessageSummary as one array; there is no cursor, read-state model, unread divider, or history control.

**Owned paths / expected outputs:**

- `apps/web/app/p/[projectSlug]/channels/[channelId]/page.tsx`
- `apps/web/components/tanduna/ChannelHistory.tsx`
- `apps/web/tests/channel-history.test.ts`

**Acceptance:**

- Channel history pages backward by createdAt and id without gaps or duplicates when new messages arrive.
- Per-user last-read state yields an exact unread count and first-unread marker and advances only after the user reaches confirmed messages.
- The channel supports load-older and jump-to-present controls while preserving author text and line breaks.
- File and PostgreSQL implementations return identical page boundaries and read-state results.
- Consume the accepted backend contract; do not add a second persistence model or change unowned server code.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/channel-history.test.ts
- Browser: open a channel with more than two pages, load older messages, receive a new message, use jump to present, reload, and verify the unread divider and count.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t128"></a>

### T128 · Design organization metadata settings

**W1 · Fable · RUNTIME_VERIFIED · READY**

**Dependencies:** T068. **Owned resource:** frontend-workspace. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** Fable R4 editor is integrated after independent closure of stale confirmation and newline recovery findings. Root650 web tests/build/types/lint pass; four actual Next/actions/PostgreSQL R3 failures become four R4 passes, plus39 general browser passes at1440/390/320. Independent9component cases and5 native boundary probes pass with meaningful old-source failures. Owner/dirty-fieldCAS/draft/focus/legacy behavior and concise labels are verified locally.R28/0048 is deployed after exact readback and18hydration/63public/3anonymous checks; hosted authenticated organization writes and Lucas visual acceptance are NOT TESTED.

**Owned paths / expected outputs:**

- `apps/web/app/o/[orgSlug]/settings/page.tsx`
- `apps/web/components/tanduna/OrganizationSettingsForm.tsx`
- `apps/web/lib/organization-settings-form.ts`
- `apps/web/tests/organization-settings-form.test.ts`

**Acceptance:**

- Organization owners can update display name, description, and public website while the durable organization ID and existing project associations remain unchanged.
- Slug changes are excluded until redirect and namespace behavior is decided; the current slug is shown as fixed.
- Validation, rejected writes, and transport failures retain author text and focus, and success appears only after persistence.
- The overview renders saved metadata and exact empty states without adding membership or role controls.
- Consume the accepted backend contract; do not add a second persistence model or change unowned server code.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/organization-settings-form.test.ts
- Browser: update organization name, multiline description, and website; force one failed save, retry, reload overview/settings, and verify the slug and project/member lists did not change.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- docs/handoffs/remote-review/20260906-organization-settings.md
- docs/handoffs/remote-review/20260906-r28-production-release.md

<a id="t129"></a>

### T129 · Design organization project creation and member links

**W1 · Fable · RUNTIME_VERIFIED · READY**

**Dependencies:** T069. **Owned resource:** frontend-workspace. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** Fable R2 plus reviewed R3 one-word labels is locally accepted. Root705web/build/types/lint,6 actual callback/storage regressions,9 supplemental PG browser cases and exact-ID lost-response/no-auto-retry proof pass. General22PASS/1 mistaken repository-name assertion is retained and resolved by exact-ID proof; independent13healthy probes and11SSR checks pass with meaningful old-source failures. No hosted authenticated write or user acceptance claim; final release is recorded separately. R29 is deployed through PR10/mainace1a72 with18 hydration/63 public/6 anonymous production checks; authenticated hosted writes remain NOT TESTED.

**Owned paths / expected outputs:**

- `apps/web/app/o/[orgSlug]/projects/new/page.tsx`
- `apps/web/app/o/[orgSlug]/projects/page.tsx`
- `apps/web/app/o/[orgSlug]/members/page.tsx`
- `apps/web/components/tanduna/OrganizationMemberList.tsx`
- `apps/web/components/tanduna/ProjectCreateForm.tsx`
- `apps/web/tests/organization-project-form.test.ts`

**Acceptance:**

- The organization project route can start project creation with a fixed organization association and returns to that organization's real projects list after persistence.
- Ordinary validation, rejected writes, and transport failure retain all project form controls and never silently fall back to a personal project.
- Organization member projections include username when a public profile exists, and member rows link to the exact /u/[username] route; rows without a verified username remain plain text.
- Existing organization visibility and role behavior remain unchanged.
- Consume the accepted backend contract; do not add a second persistence model or change unowned server code.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/organization-project-form.test.ts
- Browser: from /o/[orgSlug]/projects create a project after one failed submit, reload the organization list, and open every available member profile link at desktop, 390 px, and 320 px.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- docs/handoffs/remote-review/20260906-organization-workspace.md
- docs/handoffs/remote-review/20260906-r29-production-release.md

<a id="t130"></a>

### T130 · Design provider-confirmed pull review submission

**W3 · Fable · PLANNED · DEPENDENCY**

**Dependencies:** T076. **Owned resource:** frontend-workspace. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** The current reviewAction writes a boolean through app.reviewPullRequest and saveApp; the page has no comment form, request-changes distinction, provider-confirmed response state, or transport recovery.

**Owned paths / expected outputs:**

- `apps/web/app/p/[projectSlug]/pulls/[repositoryId]/[pullNumber]/page.tsx`
- `apps/web/components/tanduna/PullReviewForm.tsx`
- `apps/web/lib/pull-review-form.ts`
- `apps/web/tests/pull-review-form.test.ts`

**Acceptance:**

- Comment, approve, and request-changes actions submit the exact draft to the source-control adapter and show success only after the provider response is normalized and cached.
- Provider rejection, stale head, rate limit, and transport-unknown outcomes retain comment text, decision choice, and inline thread position and provide a safe retry path.
- Retry uses a stable request identity so a transport-unknown response cannot duplicate a review or comment.
- Mock-mode verification covers all outcomes; live GitHub mutation verification is performed only after explicit point-of-action approval.
- The mutation does not change task, pledge, run, or execution state; any such automation remains outside this task.
- Consume the accepted backend contract; do not add a second persistence model or change unowned server code.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/pull-review-form.test.ts
- Browser mock mode: draft an inline comment and request changes, force provider rejection and transport-unknown, retry with the same request identity, and verify one persisted review plus retained form state.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t131"></a>

### T131 · Design release authoring and detailed public release presentation

**W3 · Fable · PLANNED · DEPENDENCY**

**Dependencies:** T078. **Owned resource:** frontend-workspace. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** The accepted release list and public detail render local title, tag, body, and created time only; AppContract.createRelease does not demonstrate a provider-confirmed GitHub write or retry identity.

**Owned paths / expected outputs:**

- `apps/web/app/p/[projectSlug]/releases/new/page.tsx`
- `apps/web/app/p/[projectSlug]/releases/page.tsx`
- `apps/web/app/projects/[projectSlug]/releases/[releaseId]/page.tsx`
- `apps/web/components/tanduna/ReleaseForm.tsx`
- `apps/web/components/tanduna/ReleaseDetail.tsx`
- `apps/web/lib/release-form.ts`
- `apps/web/tests/release-form.test.ts`
- `apps/web/tests/release-detail.test.ts`

**Acceptance:**

- The publish form selects a real linked repository and target, preserves authored notes and asset choices, and reports success only after GitHub confirms the release and the cache refreshes.
- Provider validation, stale target, rejection, and transport-unknown outcomes retain every field and avoid duplicate publication on retry.
- The public detail shows canonical GitHub URL, version, publication state and time, notes, assets, target, known contributors, linked ordinary tasks or proposals, license, and Jam badge when present; unavailable fields get exact empty states.
- No playable preview, reaction count, contributor credit, or evidence is shown unless backed by saved data.
- Mock-mode verification covers publish and recovery; live GitHub publication verification requires separate explicit point-of-action approval.
- Consume the accepted backend contract; do not add a second persistence model or change unowned server code.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/release-form.test.ts tests/release-detail.test.ts
- Browser mock mode: publish a prerelease with multiline notes and one asset after a forced transport-unknown response, retry, reload the project list and public detail, and verify one canonical release at desktop, 390 px, and 320 px.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t132"></a>

### T132 · Design Build Jam host management

**W1 · Fable · PLANNED · DEPENDENCY**

**Dependencies:** T079. **Owned resource:** frontend-workspace. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** The accepted host form creates name, slug, description, and dates; addJamTrack exists only as a contract method, while rules, schedule, sponsor presentation, judges, rubric, and management routes are absent.

**Owned paths / expected outputs:**

- `apps/web/app/manage/jams/[jamSlug]/page.tsx`
- `apps/web/app/manage/jams/[jamSlug]/tracks/page.tsx`
- `apps/web/app/manage/jams/[jamSlug]/participants/page.tsx`
- `apps/web/app/manage/jams/[jamSlug]/judging/page.tsx`
- `apps/web/app/manage/jams/[jamSlug]/sponsor/page.tsx`
- `apps/web/components/tanduna/JamManagementForm.tsx`
- `apps/web/lib/jam-management-form.ts`
- `apps/web/tests/jam-management-form.test.ts`

**Acceptance:**

- A host can edit challenge text and dates and manage ordered tracks, rules, schedule items, sponsor attribution, judge assignments, rubric criteria, and externally fulfilled prize text.
- Every mutation returns persisted Jam state, uses a stable retry identity where duplicate creation is possible, and retains text, order, and choices after ordinary failure.
- The public Jam projection renders only saved sponsor, rule, schedule, judge, rubric, and prize information and labels prize fulfillment as external.
- Accepted Jam creation, project registration idempotency, and capacity-grant deduplication remain unchanged and are not reimplemented.
- Consume the accepted backend contract; do not add a second persistence model or change unowned server code.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/jam-management-form.test.ts
- Browser: edit dates and challenge text, reorder tracks and rules, add a judge and rubric, force one failed save, retry, then verify the public Jam shows the exact persisted values and external-prize wording.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t135"></a>

### T135 · Design Jam team, submission and judging interactions

**W1 · Fable · PLANNED · DEPENDENCY**

**Dependencies:** T080, T132. **Owned resource:** frontend-workspace. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** JamTeam has no member or track data; submitJam exists but has no UI; the gallery exposes only title, demoUrl, and averageScore, so it cannot show project/team/release identity, partial judging, ties, or finalized results.

**Owned paths / expected outputs:**

- `apps/web/app/jams/[jamSlug]/page.tsx`
- `apps/web/app/jams/[jamSlug]/submissions/page.tsx`
- `apps/web/app/jams/[jamSlug]/submit/page.tsx`
- `apps/web/app/manage/jams/[jamSlug]/judging/page.tsx`
- `apps/web/components/tanduna/JamTeamPanel.tsx`
- `apps/web/components/tanduna/JamSubmissionForm.tsx`
- `apps/web/components/tanduna/JamJudgingForm.tsx`
- `apps/web/lib/jam-submission-form.ts`
- `apps/web/tests/jam-submission-form.test.ts`

**Acceptance:**

- A registered project can manage a named team roster, select a track, and submit or revise a title, demo URL, and real cached release link during the configured submission window.
- Submission validation, rejected writes, stale edits, and transport failures retain the selected team, track, release, text, and URL and cannot create duplicate submissions on retry.
- Assigned judges can save one score per rubric criterion with private draft state until finalization; aggregate results distinguish no scores, partial judging, ties, and finalized placement.
- The public gallery links real projects, teams, releases, and safe demo URLs and publishes placements only after the host finalizes results; it never infers a winner from an average alone.
- Accepted project registration and grant deduplication remain unchanged, and no payout or provider write is added.
- Consume the accepted backend contract; do not add a second persistence model or change unowned server code.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/jam-submission-form.test.ts
- Browser: add a team member, submit one project after a forced transport failure, retry and revise it, score from two assigned judges, finalize tied results, reload the public gallery, and verify one submission, partial/final states, real links, and no inferred winner before finalization.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t138"></a>

### T138 · Project billing activity and internal credit history queries

**W4 · Astra · PAUSED · PAUSED**

**Dependencies:** T088, T090. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** PAUSED by owner public-crowdfunding pivot on2026-09-05. Preserve prior evidence/candidates; private pricing and implementation do not continue.

**Owned paths / expected outputs:**

- `packages/server/src/query-types.ts`
- `packages/server/src/app-queries.ts`
- `packages/server/src/pg/queries.ts`

**Acceptance:**

- Return durable provider lifecycle activity and ordered internal credit-ledger entries through matching file/PostgreSQL projections.
- Keep currencies, provider amounts, internal micro-credits and inferred future costs distinct; unknown fields remain unavailable.
- No new payment, grant, subscription or ledger mutation occurs in this read-only projection task.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/billing-activity.test.ts
- TEST_PG=1 pnpm --filter @multiplayer/server exec vitest run tests/pg/billing-activity.pg.test.ts --fileParallelism=false

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Recorded evidence:**

- Owner: focus100%on publiccrowdfunding; private work and landing marketing paused.

<a id="t139"></a>

### T139 · Implement ordinary realtime conversation reconciliation transport

**W1 · Astra · PLANNED · DEPENDENCY**

**Dependencies:** T060, T061, T062, T063, T064. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** The accepted channel uses a server action and full revalidation; it has no live subscription, optimistic rendered row, reconnect backfill, typing state, presence, or durable client draft.

**Owned paths / expected outputs:**

- `packages/realtime/src/index.ts`
- `packages/realtime/tests/channel-events.test.ts`

**Acceptance:**

- Reconcile persisted message IDs and client nonces without duplicate echoes or missing messages after reconnect.
- Backfill ordinary channel history from the last confirmed cursor and expose explicit connecting/disconnected/stale states.
- Use the existing realtime transport contract; no auth, channel-isolation or security changes/tests are authorized.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/realtime exec vitest run tests/channel-events.test.ts

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t140"></a>

### T140 · Design project-default and per-poll policy selection

**W2 · Fable · PLANNED · DEPENDENCY**

**Dependencies:** T036. **Owned resource:** frontend-workspace. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** Creation currently starts from hard-coded equal-weight empty form values and already persists an explicit per-poll policy.

**Owned paths / expected outputs:**

- `apps/web/app/p/[projectSlug]/proposals/new/page.tsx`
- `apps/web/components/tanduna/PollProposalForm.tsx`
- `apps/web/lib/poll-form.ts`
- `apps/web/tests/poll-form.test.ts`

**Acceptance:**

- A new poll starts from the project's current policy and identifies it as the project default.
- The author can deliberately override allowed values for that poll without changing the project default.
- The exact effective policy is copied to the proposal and remains unchanged after the poll opens.
- Consume the accepted backend contract; do not add a second persistence model or change unowned server code.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/web exec vitest run tests/poll-form.test.ts
- Browser scenario: create one default-policy poll and one overridden poll, then reload both and compare their effective policy summaries.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

<a id="t141"></a>

### T141 · Verify approved live GitHub review and release actions

**W7 · Root · PLANNED · DECISION**

**Dependencies:** T130, T131. **Owned resource:** root-integration. **Route:** root integrator.

**Current evidence:** Local adapters and UI do not establish real GitHub write acceptance.

**Owned paths / expected outputs:**

- `packages/github/`
- `docs/operations/`

**Acceptance:**

- The exact approved disposable repository receives one review and one release through the product after provider confirmation.
- Return/recovery states and provider readback agree; no local mock is described as live GitHub acceptance.

**Tests and runtime proof:**

- Future approved ordinary provider write/readback and cleanup on one named disposable repository; no remote action is authorized by this task entry.

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Decision / boundary:** Explicit repository, mutation and cleanup authority required.

<a id="t142"></a>

### T142 · Complete deferred task revision write and query contract

**W2 · Astra · PLANNED · DEFERRED**

**Dependencies:** T119. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** The task list and detail routes read existing tasks, and the server has createTask/updateTask, but there is no task creation or edit route and the current detail is dominated by runner pledge controls.

**Owned paths / expected outputs:**

- `packages/server/src/query-types.ts`
- `packages/server/src/contract.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/app.ts`
- `packages/server/tests/task-revision-write.test.ts`
- `packages/server/tests/pg/task-revision-write.pg.test.ts`

**Acceptance:**

- Existing task revision editing and complete query fields are reconciled only after execution/security scope is explicitly resumed.
- The approved task-revision contract remains distinct from planning-only metadata; no such investigation or tests run now.

**Tests and runtime proof:**

- pnpm --filter @multiplayer/server exec vitest run tests/task-revision-write.test.ts
- TEST_PG=1 DATABASE_URL="${TANDUNA_TASK_DATABASE_URL:?Set an isolated task database URL}" pnpm --filter @multiplayer/server exec vitest run tests/pg/task-revision-write.pg.test.ts --fileParallelism=false

**Independent validation:** Different Astra critic on frozen candidate, followed by root reproduction of material evidence. UI requires rendered ordinary flow and error/recovery checks.

**Decision / boundary:** Existing execution-relevant task revision edits remain deferred. Planning-only metadata is handled independently by T053/T054.

<a id="t143"></a>

### T143 · Save campaign story and links through the existing project-edit contract

**W1 · Astra · AUTOMATED_PASS · READY**

**Dependencies:** T005. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** The earlier42501 unintegrated candidate remains historical (including the execution workspace below). Integrated0039 provides the guarded project.configure story mutation; nine core story/mutation paths match recordedR22d785c045 on currentmain2e5669e6. Both actual PR14 integration logs pass7file/7PG campaign-write cases with one backend-specific skip per run; no new test was run solely for this metadata correction. R22 migration/readback and local browser integration evidence are retained. No generic project UPDATE grant or bypass is added. Current hosted owner story mutation and actual hosted MCP client write remain unestablished by this reconciliation.

**Owned paths / expected outputs:**

- `packages/server/src/contract.ts`
- `packages/server/src/project-campaign.ts`
- `packages/server/src/project-campaign-write.ts`
- `packages/server/src/project-campaign-mutation.ts`
- `packages/server/src/pg/project-campaign-write.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/app.ts`
- `packages/server/src/index.ts`
- `packages/server/tests/project-campaign-write.test.ts`
- `packages/db/migrations/0039_project_campaign_content_write.sql`

**Acceptance:**

- A project editor can save and remove structured story sections and links through the existing project-edit capability and transaction patterns.
- Validation preserves meaningful text and order, rejects invalid ordinary-data shapes, and leaves prior content intact on failed writes.
- Both backends return the authoritative saved content; legacy null content remains supported. Media upload/serving belongs to T145.

**Tests and runtime proof:**

- File and PostgreSQL tests: save, edit, reorder, clear, invalid input and rollback preserve expected records.
- Fresh database migration/readback; server and web typechecks.

**Independent validation:** Different Astra critic on frozen candidate; root reproduces material evidence before local integration. No external effects follow automatically.

**Recorded evidence:**

- docs/handoffs/remote-review/20260906-campaign-story-backend-handoff.md
- docs/handoffs/remote-review/20260906-story-images-integration.md
- docs/handoffs/remote-review/20260906-r22-release.md
- docs/handoffs/remote-review/20260907-story-evidence-reconciliation.md

**Current worker:** astra_organizations_ui. **Critic:** Assigned after freeze. **Workspace:** `/Users/lsantana/Developer/tanduna-local-work/backend-continuation-20260904/scratch/project-campaign-write-builder`.

<a id="t144"></a>

### T144 · Implement a pure private-pricing preview calculator

**W4 · Astra · PAUSED · PAUSED**

**Dependencies:** T081. **Owned resource:** billing-pricing. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** PAUSED by owner public-crowdfunding pivot on2026-09-05. Preserve prior evidence/candidates; private pricing and implementation do not continue.

**Owned paths / expected outputs:**

- `packages/billing/src/private-pricing-preview.ts`
- `packages/billing/tests/private-pricing-preview.test.ts`
- `docs/product/private-pricing-preview.md`

**Acceptance:**

- Explicit hypothetical collaborator and extra-slot counts produce separate monthly line items; passive sponsors and existing subscribers do not incur sponsored-seat fees.
- Inference fee arithmetic preserves the exact 1/300 ratio and allocates prepayment versus uncovered consumed value without charging covered consumption twice.
- Hosting credit remains distinct from platform fees; unknown runtime remains unknown. Fractional cents remain exact rather than inventing billable rounding.
- No runtime account, existing entitlement, provider, settlement or UI behavior changes.

**Tests and runtime proof:**

- Focused billing test: owner+3 is $25, owner+9 is $55, subscriber/passive inputs do not inflate paid collaborators.
- Focused tests: zero/invalid/overflow inputs, extra slots, known versus unknown runtime, $10,000 pledge exact ratio, prepay/consumed/partial-coverage cases.
- Billing typecheck; independent exact arithmetic review.

**Independent validation:** Different Astra critic on frozen candidate; root reproduces material evidence before local integration. No external effects follow automatically.

**Recorded evidence:**

- Owner: focus100%on publiccrowdfunding; private work and landing marketing paused.
- Builder14tests/typecheck passed. Critic stopped on owner pivot before tests or final verdict. Unintegrated candidate preserved.

**Current worker:** astra_project_lists_ui. **Critic:** astra_inbox_treasury_ui. **Workspace:** `/Users/lsantana/Developer/tanduna-local-work/backend-continuation-20260904/private-pricing-preview-builder`.

<a id="t145"></a>

### T145 · Provide actual project-cover storage and serving

**W6 · Astra · PLANNED · DEFERRED**

**Dependencies:** T005. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** Independent T005 critic proved current local signedUrl emits a relative path with no serving route. No storage-serving work is authorized under the current pause.

**Owned paths / expected outputs:**

- `packages/storage/src/index.ts`
- `packages/storage/tests/project-cover.test.ts`
- `apps/web/app/api/v1/objects/route.ts`
- `packages/server/src/project-campaign.ts`

**Acceptance:**

- An existing image can be served through a real supported browser URL; missing/removed objects project null.
- Storage metadata supports existence and image checks without reading whole large images for every project listing.
- Upload and serving use the deferred storage/control contract once that work is explicitly reopened.

**Tests and runtime proof:**

- After scope reopens: actual storage upload, browser image response, removal and missing-object runtime cases.
- Focused storage/server checks against actual adapter behavior, not a mock that invents existence.

**Independent validation:** Different Astra critic on frozen candidate; root reproduces material evidence before local integration. No external effects follow automatically.

<a id="t146"></a>

### T146 · Define billable pricing settlement and allocation rules

**W4 · Root · PAUSED · PAUSED**

**Dependencies:** T081, T144. **Owned resource:** commercial-decision-prep. **Route:** root integrator.

**Current evidence:** PAUSED by owner public-crowdfunding pivot on2026-09-05. Preserve prior evidence/candidates; private pricing and implementation do not continue.

**Owned paths / expected outputs:**

- `docs/product/private-billing-settlement.md`

**Acceptance:**

- Owner chooses API rate snapshots and token categories, invoice period and fractional-cent rounding, and prepaid unused/cancelled pledge treatment.
- Included collaborator-slot reuse, hosting credit expiry/rollover, extra owned-project availability and payer changes have explicit rules.
- Worked examples distinguish promised value, measured API-equivalent value, actual provider charges, sponsor coverage, project balance and hosting spend.

**Tests and runtime proof:**

- Review cases: $10k pledge consumed partially, full sponsor prepay, mixed covered/uncovered consumption, cancellation, payer changes and month boundaries.
- Arithmetic examples reconcile without duplicate charges; unresolved choices keep affected products non-chargeable.

**Independent validation:** Different Astra critic on frozen candidate; root reproduces material evidence before local integration. No external effects follow automatically.

**Decision / boundary:** Resolve the listed settlement and allocation terms before implementing chargeable usage or provider products.

**Recorded evidence:**

- Owner: focus100%on publiccrowdfunding; private work and landing marketing paused.

<a id="t147"></a>

### T147 · Persist inference fee allocation and prepaid coverage

**W4 · Astra · PAUSED · PAUSED**

**Dependencies:** T146, T108, T088. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** PAUSED by owner public-crowdfunding pivot on2026-09-05. Preserve prior evidence/candidates; private pricing and implementation do not continue.

**Owned paths / expected outputs:**

- `packages/db/migrations/NEXT_private_inference_fees.sql`
- `packages/server/src/private-inference-fees.ts`
- `packages/server/src/pg/private-inference-fees.ts`
- `packages/server/tests/private-inference-fees.test.ts`
- `packages/server/tests/pg/private-inference-fees.pg.test.ts`

**Acceptance:**

- Use attributable measured API-equivalent usage and the approved rate snapshot; never bill commitments as consumed usage.
- A sponsor prepayment covers only its assigned contribution; covered consumption never becomes an additional maintainer fee.
- Approved period rounding, unused-prepayment and payer-transition rules survive retry and restart with file/Pg parity.

**Tests and runtime proof:**

- File/Pg fixtures: prepay, partial use, excess use, duplicate event, different sponsor contributions, reversal and month boundary.
- Additive migration/recovery and balance reconciliation.

**Independent validation:** Different Astra critic on frozen candidate; root reproduces material evidence before local integration. No external effects follow automatically.

**Recorded evidence:**

- Owner: focus100%on publiccrowdfunding; private work and landing marketing paused.

<a id="t148"></a>

### T148 · Project hosted concurrency, credit and paid-runtime balances

**W4 · Astra · PAUSED · PAUSED**

**Dependencies:** T146, T088, T118. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** PAUSED by owner public-crowdfunding pivot on2026-09-05. Preserve prior evidence/candidates; private pricing and implementation do not continue.

**Owned paths / expected outputs:**

- `packages/server/src/private-hosting-balance.ts`
- `packages/server/src/pg/private-hosting-balance.ts`
- `packages/server/tests/private-hosting-balance.test.ts`
- `packages/server/tests/pg/private-hosting-balance.pg.test.ts`

**Acceptance:**

- Saved billing projections distinguish two included slots, purchased extra slots, $5 monthly credit, actual consumed hosting value and remaining paid balance.
- Concurrency never implies unlimited runtime; credit never reduces account/collaborator fees.
- Only measured hosted runtime enters spend, with approved period and credit rollover rules.

**Tests and runtime proof:**

- File/Pg fixtures: zero usage, credit exhausted, paid overage, more slots, new month and duplicate runtime measurement.
- Readback agrees with approved invoice projection and actual measured usage fixtures.

**Independent validation:** Different Astra critic on frozen candidate; root reproduces material evidence before local integration. No external effects follow automatically.

**Recorded evidence:**

- Owner: focus100%on publiccrowdfunding; private work and landing marketing paused.

<a id="t149"></a>

### T149 · Add real campaign-cover authoring and public presentation

**W1 · Fable · PLANNED · DEPENDENCY**

**Dependencies:** T006, T145. **Owned resource:** frontend-discovery. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** Real cover UI requires actual media-serving prerequisite; story/link editor can proceed separately.

**Owned paths / expected outputs:**

- `apps/web/components/tanduna/CampaignCoverEditor*`
- `apps/web/components/tanduna/CampaignProject.tsx`
- `apps/web/components/tanduna/DiscoveryCampaigns.tsx`
- `apps/web/tests/campaign-cover-form.test.ts`

**Acceptance:**

- Editor uploads/removes a real cover with alt text and field recovery, and confirms success only after saved readback.
- Public project and discovery render the actual served image, retaining labeled concept artwork when cover is unresolved.
- Keyboard/mobile/error/reload behavior preserves story fields and never emits a broken image as accepted media.

**Tests and runtime proof:**

- Browser: upload valid image, reload, reject failed upload without data loss, remove cover and verify fallback at 320/390/desktop.
- Focused form tests, web build, console/image-network inspection.

**Independent validation:** Different Astra critic on frozen candidate; root reproduces material evidence before local integration. No external effects follow automatically.

<a id="t150"></a>

### T150 · Refocus the landing on public crowdfunding

**W1 · Fable · REVIEW · DECISION**

**Dependencies:** T003. **Owned resource:** landing-ui. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** R8 landing integrated after different-Astra review. Root 29 exact ordinary tests, web typecheck and final production build pass. Actual primary 320px first full task title y629-670, document width320; project switching and project-to-task-to-Markdown work. Four original project plans saved under Lucas Santana with distinct concept art, 24 BACKLOG tasks, 12 proposed waves and four DISCUSSION polls. Chrome3100 opened for owner visual acceptance; no public repositories, published licenses, funding or execution claimed.

**Owned paths / expected outputs:**

- `apps/web/app/page.tsx`
- `apps/web/components/tanduna/PublicCrowdfundingLanding.module.css`
- `apps/web/components/tanduna/LandingCampaignStage.tsx`
- `apps/web/components/tanduna/LandingCampaignArt.tsx`
- `docs/design/public-crowdfunding-landing.md`
- `apps/web/components/tanduna/Showcase.tsx`

**Acceptance:**

- No private-project marketing remains; the first viewport explains open-source campaigns backed by public GitHub repositories and gives a working Explore action.
- Two contribution paths—pledged capacity and task-specific agent briefs—are clearly distinguished and accurately labeled while their implementation is pending.
- Planned creator pricing states free1activecampaign, $25/month3, $10/monthperextra; archiving frees a slot. No private charges carry over.
- Use complete real project stories and initial work from saved data; identify seed examples and real projects in preparation separately. Missing public-repository evidence never becomes an active campaign. No fabricated sponsors, pledges, execution or measured capacity.
- A complete visual rework uses a clear first viewport, purposeful polished motion, responsive desktop/390/320 layouts, reduced-motion support and distinct original project art; owner assesses the actual Chrome preview.

**Tests and runtime proof:**

- Web typecheck and production build.
- Browser desktop/390/320: hero/action, both contribution paths, creator pricing, actual project links, no overflow, keyboard and console.

**Independent validation:** Different Astra reviews frozen candidate; root reproduces material evidence and integrates only owned contextual changes.

**Current worker:** Fable5.1 High session 0f96833d-ca16-4415-822b-c138bf04a063. **Critic:** astra_poll_resources_critic. **Workspace:** `/Users/lsantana/Developer/tanduna-local-work/backend-continuation-20260904/scratch/fable-public-landing-builder`.

<a id="t151"></a>

### T151 · Download exact Markdown instructions for a saved task

**W1 · Astra · AUTOMATED_PASS · DEPENDENCY**

**Dependencies:** T003. **Owned resource:** core-data. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** R2 integrated; root3file/3route/1Pg, server/web typechecks and combined production build PASS. Root actual-primary browser download and HTTP200 text/markdown/filename/body match rendered saved instructions. Temporary test DB removed remaining0.

**Owned paths / expected outputs:**

- `packages/server/src/task-work-brief.ts`
- `packages/server/tests/task-work-brief.test.ts`
- `packages/server/src/contract.ts`
- `packages/server/src/app-queries.ts`
- `packages/server/src/app.ts`
- `packages/server/src/pg/app.ts`
- `packages/server/src/pg/governance.ts`
- `packages/server/tests/pg/task-work-brief.pg.test.ts`
- `apps/web/app/p/[projectSlug]/tasks/[taskId]/brief/route.ts`
- `apps/web/tests/task-work-brief-route.test.ts`
- `docs/product/task-work-brief.md`

**Acceptance:**

- Existing scoped reads supply exact saved project/task identity, revision, goal/body, acceptance, repository/base reference and required work commands where stored.
- Markdown preserves meaningful text/code blocks; unknown model/effort/wave values are not invented. No runner, protocol, secret or lease payload enters a work brief.
- The HTTP response is a downloadable text/markdown attachment with useful filename; reads and downloads create no task claim or execution.
- A brief is instructions, not observed model use, measured tokens, passing checks or a verified contribution.

**Tests and runtime proof:**

- Focused file/Pg tests of exact saved field projection, legacy/missing metadata and stable formatting; no security tests.
- Route fixtures check Markdown body, content type/disposition, ordinary failures and zero mutation.
- Server/web typechecks; actual browser download after Fable T152 integration.

**Independent validation:** Different Astra reviews frozen candidate; root reproduces material evidence and integrates only owned contextual changes.

**Recorded evidence:**

- R1 ordinary Markdown and repository-location issues corrected by same builder; different Astra approved R2 and reproduced 3 formatter/3 route tests and typechecks.

**Current worker:** astra_organizations_ui. **Critic:** astra_jams_ui. **Workspace:** `/Users/lsantana/Developer/tanduna-local-work/backend-continuation-20260904/scratch/task-work-brief-builder`.

<a id="t152"></a>

### T152 · Design the public task brief and download journey

**W1 · Fable · RUNTIME_VERIFIED · READY**

**Dependencies:** T151. **Owned resource:** task-brief-ui. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** Runtime source d544ee83 adds the essential one-word Roadmap link for bound published provider reviews and fixes valid long model-note grid overflow without changing saved words or download transport. Actual Fable5.1Medium session4a90e095 with independent three-path review; root709web tests/types/lint/format/build pass. Local file-AppContract/HTTP exact3briefs,1frozenplan,9native denied reads and6generic404 routes pass. Browser1440/390/320 navigation/revision/criteria/prerequisite/model/effort/download and6consumed abort/503 Back/reload/manual-retry cases pass; final10PASS plus2full-note geometry checks. Original selector/model-label driver assumptions and real390overflow failure are retained separately. Synthetic local review/repository data; no hosted authenticated or deployment claim. Earlier desktop process gap is superseded by this local evidence.

**Owned paths / expected outputs:**

- `apps/web/app/projects/[projectSlug]/tasks/[taskId]/page.tsx`
- `apps/web/components/tanduna/PublicTaskBrief.tsx`
- `apps/web/components/tanduna/PublicTaskBrief.module.css`
- `docs/design/public-task-brief.md`
- `apps/web/components/tanduna/TaskModel.tsx`
- `apps/web/tests/public-task-roadmap.test.ts`

**Acceptance:**

- Public task detail explains objective, acceptance, current status/revision and saved prerequisites with direct work-plan navigation.
- An ordinary user can download the server-generated Markdown brief; no simulated launch, claimed reservation, or execution verification appears.
- Saved model/effort requirements are explicit when present and not configured when absent; public does not imply repository license.

**Tests and runtime proof:**

- Browser: open publictask, downloadbrief, compare savedrevision/criteria, reload and recover ordinary downloadfailure atdesktop390/320.
- Webbuild andfocusedhelpertests for any formatting/inputstate introduced.

**Independent validation:** Different Astra reviews frozen candidate; root reproduces material evidence and integrates only owned contextual changes.

**Recorded evidence:**

- docs/handoffs/remote-review/2026-09-05-ui-review.md
- docs/handoffs/remote-review/20260907-public-task-brief.md

**Current worker:** Fable5.1 Medium session4a90e095-e9b0-45ac-8540-9e799820457e; original attribution retained in prior evidence. **Critic:** onboarding_core_acceptance, root source and runtime review. **Workspace:** `/tmp/tanduna-t152-root-0015`.

<a id="t153"></a>

### T153 · Implement the confirmed public creator catalog and quote

**W4 · Astra · AUTOMATED_PASS · DEPENDENCY**

**Dependencies:** None. **Owned resource:** public-creator-pricing. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** Three-path pure public creator catalog and quote integrated. Different Astra approved; root reproduced 15/15 tests and billing typecheck. Publication counting, checkout and activation remain separate pending work.

**Owned paths / expected outputs:**

- `packages/billing/src/public-creator-pricing.ts`
- `packages/billing/tests/public-creator-pricing.test.ts`
- `docs/product/public-creator-pricing.md`

**Acceptance:**

- USDmonthlycatalog: free1activecampaign, creator$25includes3, extraactivecampaign$10each; no participant/private/inference/hosting charges.
- Explicit activePublishedCampaignCount produces quote/upgrade information with exact integercents; no automatic charge or account mutation.
- Caller counting contract distinguishes publishedactivecampaigns fromdrafts/archived; current Project ACTIVE is not silently treated as publication proof.

**Tests and runtime proof:**

- Focusedtests free1/2,paid3/4/10, zero/invalid/overflow, overlimit/downgradequote and separated price lineitems.
- Billingtypecheck; independent arithmetic review.

**Independent validation:** Different Astra reviews frozen candidate; root reproduces material evidence and integrates only owned contextual changes.

**Recorded evidence:**

- Root actual-primary 15/15 public-creator-pricing tests and billing typecheck PASS; no provider/account/plan mutation.

**Current worker:** astra_project_lists_ui. **Critic:** astra_poll_resources_critic. **Workspace:** `/Users/lsantana/Developer/tanduna-local-work/backend-continuation-20260904/public-creator-pricing-t153`.

<a id="t154"></a>

### T154 · Align the core product UI with public crowdfunding

**W1 · Fable · RUNTIME_VERIFIED · NONE**

**Dependencies:** T003. **Owned resource:** public-product-ui. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** R6 core UI and full saved-story follow-up integrated after different-Astra source review. Root exact three ordinary files29tests, web typecheck and final build pass. Public project/task pages distinguish declared license from missing repository confirmation and BACKLOG from READY. Actual primary renders nine stored story sections per project in exact order, including roles and three proposed waves;320px nooverflow and seed description fallback pass. Prior form response-key correction retained; its earlier independent invalid-submit check is distinct from current root runtime.

**Owned paths / expected outputs:**

- `apps/web/components/tanduna/labels.ts`
- `apps/web/components/tanduna/ProjectListItem.tsx`
- `apps/web/lib/project-create-form.ts`
- `apps/web/components/tanduna/ProjectCreateForm.tsx`
- `apps/web/app/app/projects/new/page.tsx`
- `apps/web/tests/project-create-form.test.ts`
- `apps/web/tests/public-product-labels.test.ts`
- `apps/web/app/app/page.tsx`
- `apps/web/app/p/[projectSlug]/page.tsx`
- `apps/web/app/projects/[projectSlug]/page.tsx`
- `apps/web/components/tanduna/CampaignProject.tsx`
- `apps/web/components/tanduna/CampaignProject.module.css`

**Acceptance:**

- Public visibility, kind and license are distinct; creator-plan status is never inferred from project facts.
- Remove old private paid/open-source free marketing; concise upcoming creator catalog uses confirmed prices and separates free participation.
- Preserve create/join server actions and excluded runner/execution regions. Ordinary public projects remain readable, but only verified open-source/public-GitHub projects can be presented as crowdfunding-ready. Explain preparation when repository facts are missing.

**Tests and runtime proof:**

- Focused project-create-form, public-product-labels and campaign-discovery tests; web typecheck/build.
- Desktop/390/320 creation and campaign links, public non-open-source record, keyboard and empty/error copy.

**Independent validation:** Different Astra reviews frozen source and runtime; root reproduces and integrates only owned changes.

**Current worker:** Fable5.1 High session 38e2a7b1-be57-47af-afc5-02d0e02afc18. **Critic:** astra_campaign_repo_contract; story follow-up astra_project_lists_ui. **Workspace:** `/Users/lsantana/Developer/tanduna-local-work/backend-continuation-20260904/scratch/fable-public-product-builder`.

<a id="t155"></a>

### T155 · Distinguish open-source crowdfunding eligibility from public project visibility

**W1 · Fable · RUNTIME_VERIFIED · NONE**

**Dependencies:** T003. **Owned resource:** discovery-ui. **Route:** claude-fable-5-1 / medium / verified included Claude Max route; owner-authorized Astra frontend fallback when unavailable.

**Current evidence:** Current OSS/public-GitHub direction integrated through core-product R6. Public records remain readable projects in preparation, not active crowdfunding campaigns; no readiness inferred from kind/visibility/declared license. Root29 exact ordinary tests/typecheck/build pass; different-Astra Explore/project/task desktop320 checks pass. Observed repository/license metadata remains a future prerequisite before any campaign can be marked ready.

**Owned paths / expected outputs:**

- `apps/web/app/explore/page.tsx`
- `apps/web/components/tanduna/DiscoveryCampaigns.tsx`
- `apps/web/lib/campaign-discovery.ts`
- `apps/web/tests/campaign-discovery.test.ts`

**Acceptance:**

- Crowdfunding requires a public open-source project with verified public GitHub repository and open-source license facts. Public visibility, a user-entered link or a declared kind alone is insufficient; missing facts remain preparation.
- Ordinary readable projects remain discoverable without being counted or advertised as active crowdfunding campaigns.
- Preserve accepted discovery layout, art, search/filter behavior, exact estimates and null versus zero; no invented funding or plan data.

**Tests and runtime proof:**

- Focused campaign-discovery tests and web typecheck/build.
- Desktop/390/320 public kinds, search/filter, first-screen project and capacity actions, keyboard and console.

**Independent validation:** Different Astra reviews frozen source and runtime; root reproduces and integrates only owned changes.

**Current worker:** Fable5.1 High session 38e2a7b1-be57-47af-afc5-02d0e02afc18. **Critic:** astra_campaign_repo_contract; story follow-up astra_project_lists_ui. **Workspace:** `/Users/lsantana/Developer/tanduna-local-work/backend-continuation-20260904/scratch/fable-public-product-builder`.

<a id="t156"></a>

### T156 · Let MCP agents discuss work, check feedback and wait for critical decisions

**W1 · Astra · IN_PROGRESS · INTEGRATION**

**Dependencies:** None. **Owned resource:** mcp-community. **Route:** gpt-6-astra / high / native Codex subagent.

**Current evidence:** Bounded conversation reads/guidance and five revision-bound task-question MCP operations are implemented in both AppContract backends; reviewed0050 is applied and native source remains deployed. Public32-tool catalog reads pass. The task-local web consumer is locally runtime verified atde12008 (retained in5f3fcd5): scoped roles/history, exact retries and account binding, early hydration/no-JS, decided-poll citation and intentional successive submissions. Root904web/types/lint/format/build, independent native file/PostgreSQL boundary closure, scheduling controls and18release-tool tests pass; exact471source/258file package is built and byte-verified. InitialPR24head2ddb has16passingchecks and both666file/928PG/separate24RLS logs. FinalheadCI, merge and task-question deployment remain pending. Original fixture/text-comparison failures and successful-action POST cancellation signals are preserved with their scoped disposition. Authenticated hosted Codex/Claude question/decision calls remain NOT_TESTED; full T156 acceptance and agent wakeups are not claimed.

**Owned paths / expected outputs:**

- `apps/web/lib/mcp-tools.ts`
- `apps/web/lib/docs-reference.ts`
- `docs/product/tanduna-mcp.md`
- `packages/server/src/contract.ts`
- `apps/web/lib/task-question-form.ts`
- `apps/web/lib/task-question-web.ts`
- `apps/web/app/p/[projectSlug]/tasks/[taskId]/question-actions.ts`
- `apps/web/app/p/[projectSlug]/tasks/[taskId]/page.tsx`
- `apps/web/components/tanduna/TaskQuestions.tsx`
- `apps/web/components/tanduna/TaskQuestionForms.tsx`
- `apps/web/tests/task-question-web.test.ts`
- `apps/web/tests/task-question-page.test.ts`

**Acceptance:**

- Post scoped questions/progress with task and PR context; safe nonce retry after an uncertain response.
- Read conversations/replies incrementally with bounded results and actual message IDs. Document polling; stateless MCP does not itself wake an agent.
- Pause dependent work for unresolved critical decisions; independent work may continue. A maintainer explicitly records the decision, optionally citing a decided poll; replies and poll outcomes do not resolve questions automatically.
- Preserve existing capabilities and GitHub authority for PRs, reviews, issues and commits; require provider confirmation for write claims.
- Document proactive updates, follow-up cadence, waiting and chat/poll/GitHub choices in the copyable agent setup and detailed guide.
- Focused ordinary tests plus actual supported client calls and browser/database readback before release claims.

**Tests and runtime proof:**

- Exact owned ordinary MCP conversation tests, named before execution.
- Actual Codex/Claude calls and ordinary browser/database readback for the accepted slice.

**Independent validation:** Different Astra reviews frozen consequential changes; root reproduces material client/runtime evidence.

**Decision / boundary:** Owner confirmed explicit maintainer-recorded resolution on 2026-09-07. WAIT/CONTINUE/STOP coordinate work; they do not grant execution, task acceptance, leases or provider authority.

**Recorded evidence:**

- docs/handoffs/remote-review/20260906-roadmap-continuity.md
- docs/handoffs/remote-review/20260907-task-questions-and-workspace-performance.md
- docs/handoffs/remote-review/20260907-r35-production-release.md
- docs/handoffs/remote-review/20260907-task-question-workspace.md

Duplicate inventory entries were consolidated before dispatch: T022 → T061; T024 → T053; T025 → T054; T026 → T056; T058 → T027; T072 → T053; T004 → T120.
