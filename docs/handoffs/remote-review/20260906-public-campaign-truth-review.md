# Independent public campaign truth review

**APPROVED**, bounded to `/tmp/tanduna-public-campaign-truth.patch` (CampaignProject.tsx and labels.ts) against committed df88266. Own isolated subject `/tmp/tanduna-public-campaign-truth-review-source`; separate frozen task-work-status helper applied as test support only. No author/primary edits.

The full diff correctly derives public ready/backlog counts and work badges from display publication state. DRAFT/SUBMITTED items remain unfinished records but no longer inflate ready/backlog counts or expose the ready-task CTA. Their separate awaiting-publication count/guidance does not imply provider review or poll approval. Existing domain statuses, claim controls and scoped task visibility are unchanged.

The connected-repository display uses existing saved scoped repository metadata. Observed repository license is separate from the existing declared project license; null reads “Not detected.” The generic capacity requirement no longer falsely says recorded repository/license observations are absent. It continues to state public GitHub/open-source prerequisites and unavailable capacity pledging; no operational billing/pledge/execution claim is introduced. The explicit repository-link underline/focus affordance is a narrow improvement. Existing render boundaries and source reads are unchanged.

## Reproduced evidence

- `pnpm --filter @multiplayer/web exec vitest run tests/campaign-discovery.test.ts -t 'campaign contribution actions|campaign discovery helpers'`:12PASS; `/tmp/tanduna-public-campaign-truth-review-tests.log`.
- Own isolated review-only `tests/campaign-truth-review.test.ts -t 'public campaign truth review'`:3focused static render checks for mixed draft/submitted/published/legacy READY counts/badges, unpublished-only no ready CTA, and observed AGPL/null versus declared MIT plus unavailable capacity wording. `/tmp/tanduna-public-campaign-truth-review-static.log`.
- Initial supplemental fixtures omitted required project.category and task.acceptanceCriteria, causing render setup failures. Both fixture omissions were corrected without changing assertions or subject; all3checks nowPASS. Historical logs retained separately.
- `git diff --check`:PASS.

No material findings. No new browser/build claim for this review-only two-file presentation delta; root handles integrated target rendering. No provider/account/production actions, broad suites, or changes to other candidates occurred.
