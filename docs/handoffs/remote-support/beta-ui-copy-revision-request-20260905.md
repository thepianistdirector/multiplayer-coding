# Fable UI revision request

User direction: concise landing and workspace copy; detailed explanations belong in guides. Retain meaningful state and short contextual help. Every future Fable 5.1 call, including resumed sessions, uses Medium.

The user's direct Fable session is `c611879e-bb64-43fc-a9b4-446cd038ee5e`, writing primary. It reported its UI and task-claim flows working and was awaiting its own reviewer at the last observation. Root froze the source in `beta-ui-copy-review-20260905` for an independent review. Do not overwrite the moving primary or start overlapping edits there. Compare any later changes before integration.

Production is currently `tanduna-beta-release-r3`, deployment `dpl_57ZbL4VSBs34KvXT5SgVzLzpNwUr` at tanduna.com. The four public projects are imported, and actual GitHub sign-in plus username setup now succeed for `@lucas_santana`. The production clock hotfix is included in the frozen candidate but still needs integration into primary after its writer finishes.

## Required frontend corrections from independent Astra review

1. `LandingCampaignStage.tsx:90-93` and `app/page.tsx:235-240` claim that repository and license availability automatically open crowdfunding. All four now have public repositories and AGPL licenses, but capacity pledging remains upcoming. Correct this promise with concise availability copy; do not repeat a procedural paragraph throughout the page.
2. `p/[projectSlug]/treasury/page.tsx:52-69` describes upcoming pledges, allocation and spending as active ledger behavior. Show the actual saved balance and its non-cash unit accurately. Keep future mechanics identified as upcoming or move their explanation to the guide.
3. `VotingPower.tsx:33-40,100-104,133-175` presents base plus role as an exact future vote weight before opening, while tenure and the cap can change that value. Do not show a false exact number. Existing frozen snapshot weights are authoritative after opening.
4. `TaskModel.tsx` and task controls present model instructions as enforced execution requirements. Actual execution/model verification is not implemented. Use accurate concise wording and keyboard/touch-accessible contextual help. The public task component `PublicTaskBrief.tsx:189-205` must render the saved model metadata instead of always saying it is unconfigured. The downloaded brief already contains the metadata.
5. The model form and claim/release actions must retain typed inputs and give recoverable inline errors. Current redirects for invalid input discard provider/model/note fields; unexpected action failures fall out of the page. Follow the existing resilient form patterns rather than adding a second form system.
6. BACKLOG tasks are claimable as coordination work, but the copy simultaneously says they are unready and that a claim means active execution. Describe a claim consistently; do not imply a run started or that Tanduna verified a model. Keep actual task status visible.
7. `AuthContract.tsx:243-265` maps all non-onboarding 409 responses to an existing email account. Callback/recovery conflicts need flow-aware treatment. The real production clock failure exposed this misleading error; its server cause is fixed separately.
8. Finish the visible copy pass in `CampaignProject.tsx`, public task content, pull rows/detail and Build Slot surfaces. The earlier `beta-copy-inventory-20260905.md` is a comparison aid. Keep the user-selected brand tagline in its appropriate brand placement; remove repetition rather than treating the brand itself as a defect. Preserve field errors, real availability, actual states and necessary units. Guides may be detailed.

## Verification and integration

Root independently approved the ordinary task-claim backend behavior with a separate Astra: filtered file tests 5 pass and PostgreSQL 4 pass, with its disposable DB removed. New migration 0033 is not applied to hosted production yet. The GitHub connection candidate is separate and uses migration 0034; do not include it blindly with this UI release.

Root's first frozen build found the existing unused `optionalText` helper in `apps/web/lib/mcp-tools.ts`. Root removed that unused helper only in the frozen candidate. Carry this small backend cleanup and the session-clock hotfix into the eventual integrated source without overwriting the user's other changes.

After Fable corrects these points: independent source review, exact ordinary affected tests, production build, desktop and 390/320px rendered interaction proof, keyboard/focus help, invalid-input retention, and the public vs workspace view of the same task. No cyber/security investigations, remediation, broad security/auth/RLS suites, dependency installation, Tanduna Git commit/push or GitHub source publication. Public beta deployment is already authorized after verification. Verify the exact live site after migration/deployment and keep current evidence in `.planning/STATE.md`.
