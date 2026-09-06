# Independent R23 frozen release integration review

Disposition: **APPROVED source integration; no finding.** Frozen R23 is exactly the reviewed early-input fix plus reviewed ten-cover addition. This is not a deployment/READY or production-behavior claim.

Source `9a9e4915acdff9d147b8ea28ec7354c50dd3a251`, local ref `codex/tanduna-release-node22` confirmed at that SHA. Root identifies primary integration `df88266`. Base is R22 `d785c04506faff6f37309cafb52a7c6476b066c9`.

## Independent reconstruction and parity

Read the prior source reviews `/tmp/tanduna-task-early-input-independent-review.md` and `/tmp/tanduna-ten-covers-independent-review.md`, then inspected their complete patches. Created isolated `/tmp/tanduna-r23-release-review` at R22, applied `/tmp/tanduna-task-early-input.patch` and `/tmp/tanduna-project-reference-assets.patch` after a successful apply-check, and extracted only the ten exact regular PNG members from `/tmp/tanduna-project-reference-assets.tar.gz` after path/type checks.

Executable evidence `/tmp/tanduna-r23-release-review.py`; result `/tmp/tanduna-r23-release-review.json`: PASS.

- Whole Git delta is exactly12 paths: TaskCreateForm.tsx, GeneratedCover.tsx and ten new public/project-references PNGs. No additional application, backend, migration, configuration or documentation change.
- All12 frozen R23 file bytes equal the reconstructed approved subject. The two source files also equal the stable independent reviewers' own source snapshots.
- Ten archive paths match the exact intended slug set. Every PNG signature and1672×941 dimensions check passes. New assets total21961874 bytes and match frozen Git blobs without recompression or transformation.
- All four original R22 PNGs remain byte-identical. Their map entries/caption/rendering behavior are unchanged by the approved patch; the map adds only ten exact-slug entries and updates comments.
- Original root package.json, pnpm-lock.yaml, pnpm-workspace.yaml, tsconfig.base.json and web package.json/next.config.ts/tsconfig.json/tailwind.config.ts/postcss.config.mjs are byte-identical to R22. `git diff --check` passes.

The early-input patch replaces the separate empty controlled field state with browser-owned defaultValue inputs; completed-response remounts retain submitted recovery values. No action, field validation or persistence path changes. The cover patch preserves the exact lookup/fallback/caption functions and explicitly labels new images as planned concepts. The prior independent review viewed the ten images and checked their public-source bytes; this integration review independently verified the artifact/Git bytes and did not repeat those external fetches or substitute a new visual review.

## Deployment and evidence boundary

Use the same approved original monorepo source/CLI deployment path and existing target linkage; no flattened replacement files, inline source payload or split-asset materializer is part of this commit. Node22, apps/web root, workspace source availability and frozen pnpm installation/build settings remain the prior reviewed configuration. No new configuration correction is indicated by this source delta. Connector4MB total-body rejection remains why inline packaging is unsuitable; it is not a source failure.

Root reports five focused tests/build PASS, actual local Postgres early typing→hydration→later typing preservation, recovery and successful save/Markdown brief proof, plus36 integrated image-layout checks PASS. Those are root-attributed runtime results, not rerun in this integration-only review. Prior reviewer noted the five helper tests alone cannot prove browser early-input preservation; root's subsequently reported actual browser proof is therefore material. No additional tests/dependencies/build were needed to establish exact frozen-source parity here.

The new full-resolution PNGs add21.96MB to the earlier7.13MB assets. Same unoptimized raw-image transfer limitation remains; lazy loading delays requests but does not shrink them. No mobile-performance optimization claim.

No primary/author edits, provider/account/Git changes, credentials, production requests or deployment were performed. Root reports R22 CLI dispatch to the Mac task; R23 is not dispatched by this review. Root must verify the actual R23 deployment resolves to the exact reviewed SHA and then record build/target behavior before an external release claim.
