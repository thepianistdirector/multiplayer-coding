# R13 packaging and service-wrapper independent review

Status: APPROVED for the reviewed packaging and wrapper scope. This is local review evidence, not deployment or timer-activation evidence.

Subject: source `bd52f0e0c4d8696b83eb82689aa7a6122054a209`; `/home/codex/tanduna-work/release-r13-packed`; `/home/codex/tanduna-handoff/r13-packed-mapping.json`; corrected `/tmp/tanduna-task-review-service-wrapper.mjs`; `/tmp/tanduna-task-reviews.service` and `.timer`.

## Packaging evidence

- The explicit upload list contains 216 unique files: 214 direct application/configuration files and two packaging helpers. The manifest holds 101 unique package-source entries. Materialization produces 315 application files, plus the two helpers.
- All 310 declared unchanged source mappings match `git show bd52f0e:<source>` byte for byte. All 315 application files match the explicit flat export byte for byte. Every packed base64 entry was strictly decoded and checked against its package source.
- The five configuration transformations preserve source dependency versions: merged web/root package configuration, relocated workspace lock importers, workspace declaration, TypeScript root/exclusions, and Tailwind shared-UI path. Parsed lockfile settings, overrides, packages, and snapshots are exactly unchanged; all 14 resulting importers equal the expected original importers with only the documented root merge/path relocation.
- Independent reconstruction from only the 216 uploaded files in `/tmp/tanduna-r13-package-review` succeeded. `node materialize-workspace.mjs` followed by `corepack pnpm install --frozen-lockfile --offline` passed using Node 22.23.2 and pnpm 10.0.0: 14 workspace projects, 297 pinned packages, no downloads. All 315 application files remained byte-identical after installation.
- The upload allowlist excludes Git metadata, build outputs, dependencies, tests, fixture data and environment files. SQL is deliberately absent under the existing external-migration deployment arrangement.
- The packed build log reports success. Independently inspected 77 Next `.nft.json` trace manifests: 802 unique resolved dependencies, zero missing and zero outside the packed root. The Next configuration itself is source-identical. This matches Next output-tracing behavior documented at https://nextjs.org/docs/app/api-reference/config/next-config-js/output.

Required deployment settings: run at the packed flat application root (rootDirectory unset or `.`), install with `node materialize-workspace.mjs && corepack pnpm install --frozen-lockfile`, build with `corepack pnpm build`. Do not set rootDirectory to `apps/web`. Actual connector settings/upload and target runtime remain root-owned verification.

## Wrapper and units

The one blocking functional finding was fixed: both queue and application database URLs now receive the dedicated-project check before environment assignment or worker import. Previously only the queue URL was checked.

A synthetic harness evaluates the reviewed wrapper body with injected filesystem/import mocks and fake `.invalid` database URLs. It confirms the valid configuration reaches the fake import, missing configuration is rejected, a mismatched queue project is rejected, and a mismatched application project is rejected. No private files or actual worker/provider were accessed. Evidence: `/tmp/tanduna-service-wrapper-review.cjs` and `/tmp/tanduna-service-wrapper-review.json`.

`node --check /tmp/tanduna-task-review-service-wrapper.mjs` passes. The corrected review subject exactly matches `/home/codex/tanduna-work/run-production-task-reviews.mjs`.

`systemd-analyze --user verify /tmp/tanduna-task-reviews.service /tmp/tanduna-task-reviews.timer` passes. `systemd-analyze calendar '*-*-* *:0/5:00'` confirms the five-minute expression. The oneshot service names the frozen service checkout, explicit Node 22 binary, 300-second service bound, control-group shutdown and restrictive file creation mask. Its batch is two sequential reviews with a 120-second review timeout. The frozen service checkout has HEAD bd52f0e and a clean status.

The wrapper selects database/review configuration without copying provider API keys or account caches. CLI child-environment filtering and worker behavior are covered by the separate independent worker review; this review does not claim an independent re-review of my own worker implementation.

## Limits and activation prerequisites

No source edits, private configuration reads, actual provider calls, production mutations, migration application, service invocation or timer activation were performed by this reviewer. Root owns external-migration prerequisites (including 0036), actual benign/malicious review evidence, deployed tracing/runtime verification and timer installation/activation. A local successful build does not establish those results.
