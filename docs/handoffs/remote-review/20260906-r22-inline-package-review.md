# Independent R22 source/package review

Disposition: **APPROVED for the frozen R22 package; no packaging finding.** All requested byte, inventory, reconstruction and new-story route checks pass. This review performs no production verification or deployment action.

## Exact subject

Source `d785c04506faff6f37309cafb52a7c6476b066c9` (root identifies primary integration `f67ee39`). Read `/home/codex/tanduna-handoff/r22-flat-mapping.json` and `r22-packed-mapping.json`; subjects `/home/codex/tanduna-work/release-r22-flat` and `release-r22-packed`. Compared with R21 mapping/source40da7fe and its flat/packed configuration artifacts. The current primary had later work; all source comparisons used immutable `git show d785c04:path`, never that moving worktree.

Independent executable check `/tmp/tanduna-r22-release-review.py`; full result `/tmp/tanduna-r22-release-review.json`. Reconstructed allowlist-only copy `/tmp/tanduna-r22-release-review-reconstructed`. No source/primary edits, production requests, database operations, new dependencies, provider actions or delegation. Python subprocess byte reads have no Node exec default1MB maxBuffer limit; all four large PNG comparisons completed. Root's earlier1MB script failure predates the corrected mapping and is not a package failure.

## Independent results

- **350 unique mapped Git sources:** all source/destination bytes equal the frozen commit, including four PNGs.
- **355 flat files:** exactly350 Git sources+5 configuration files, with no unexpected files or symlinks.
- **245 unique upload entries /112 packed source entries:** each packed base64 value decodes to its exact flat bytes.243 ordinary uploads+112 packed sources=355 reconstructed application/configuration files; the extra2 uploaded files are materializer and source archive.
- Copied only the upload allowlist and ran the actual materializer in the owned directory. Resulting355 application/configuration paths and all bytes exactly match flat. Root build dependencies/.next output in the packed working directory are outside the upload allowlist.
- All5 packaging configurations (`package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `tsconfig.json`, `tailwind.config.ts`) and `materialize-workspace.mjs` are byte-identical to R21. Install remains `node materialize-workspace.mjs && corepack pnpm install --frozen-lockfile`; build remains `corepack pnpm build`.
- R21→R22 apps/packages Git delta has34 paths. Exactly27 product paths are represented in the flat-package delta. Six test files and migration0039 intentionally remain outside web uploads; no changed runtime path is accidentally omitted.
- No `.git`, `.next`, `node_modules`, `.data`, `.env*`, `.vercel`, `.planning`, test directories/files, SQL files or logs appear in uploaded/reconstructed application path sets.
- Frozen0039 migration, campaign validator/file mutation/PG wrapper, and MCP tool implementation exactly match the independently approved backend/MCP source. All four PNGs match the independently viewed and approved image assets; Commonwild alt contains the corrected “season bell”. Combined story UI remains covered by its separate review and root integration evidence, not a newly claimed UI review here.

The four PNGs total7,133,783 bytes (~6.80MiB), unchanged. Their full-source transfer cost remains the limitation documented in `/tmp/tanduna-fable-images-independent-review.md`; no transformation or optimized-source claim is introduced by packaging.

## Story route and packed build

Root packed build log `/home/codex/tanduna-handoff/r22-packed-build.log` reaches the completed route summary and lists `/p/[projectSlug]/story` (route4.3kB, first load110kB); build ID exists. Independently inspected `.next/server/app-paths-manifest.json`: `/p/[projectSlug]/story/page` resolves to `app/p/[projectSlug]/story/page.js`. Its actual `.nft.json` lists73 dependencies, all present. Traced server chunks contain `update_project_campaign_content_guarded` and the conflict handling text; the route client-reference manifest includes ProjectStoryForm. This establishes emitted route/dependency inclusion, not authenticated route/runtime success. Root performed the build; reviewer inspected the resulting artifact rather than rerunning it.

## Exact mapped product delta

- `app/p/[projectSlug]/page.tsx`
- `app/p/[projectSlug]/story/actions.ts`
- `app/p/[projectSlug]/story/page.tsx`
- `app/projects/[projectSlug]/page.tsx`
- `components/tanduna/CampaignProject.tsx`
- `components/tanduna/DiscoveryCampaigns.tsx`
- `components/tanduna/GeneratedCover.module.css`
- `components/tanduna/GeneratedCover.tsx`
- `components/tanduna/LandingCampaignArt.tsx`
- `components/tanduna/ProjectOverviewPresentation.tsx`
- `components/tanduna/ProjectStoryForm.tsx`
- `components/tanduna/PublicCrowdfundingLanding.module.css`
- `lib/agent-setup-brief.ts`
- `lib/docs-reference.ts`
- `lib/mcp-tools.ts`
- `lib/project-story-form.ts`
- `packages/server/src/app.ts`
- `packages/server/src/contract.ts`
- `packages/server/src/index.ts`
- `packages/server/src/pg/app.ts`
- `packages/server/src/pg/project-campaign-write.ts`
- `packages/server/src/project-campaign-mutation.ts`
- `packages/server/src/project-campaign-write.ts`
- `public/project-references/commonwild-concept.png`
- `public/project-references/lore-commons-concept.png`
- `public/project-references/motion-foundry-concept.png`
- `public/project-references/patchwork-studio-concept.png`

## Evidence and release boundary

Root reports final combined build,16 local Postgres browser groups and21 image layouts PASS. Root also reports production0039 applied with exact function-body and `_migrations` readback. These are attributed root observations; this reviewer made no production/database call and does not independently certify that external state. The SQL is correctly omitted under the existing external-migration packaging mode, so that reported deployment prerequisite remains significant.

Prior independent backend/MCP/image reports: `/tmp/tanduna-campaign-content-independent-review.md`, `/tmp/tanduna-mcp-project-story-independent-review.md`, `/tmp/tanduna-fable-images-independent-review.md`. Root retains responsibility for matching the reviewed upload allowlist to the actual release and verifying the deployed target. No production-ready, universal hydration, new content publication or provider-success claim is made by this packaging approval.
