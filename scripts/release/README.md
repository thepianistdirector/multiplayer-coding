# Prepare a committed web deployment

This tool builds the reviewed flattened deployment tree from an **explicit Git commit**. It prepares files only: it does not deploy, link a Vercel project, install dependencies, fetch images, read `.env` files, contact a database, run migrations, or obtain credentials.

## Prerequisites

Use Node 22 and the repository's locked pnpm dependencies. From the source checkout, install those dependencies through the normal reviewed process:

```sh
corepack pnpm install --frozen-lockfile
```

The preparation code uses Node built-ins and the existing locally installed `yaml` dependency. It resolves YAML only within this repository's dependency tree; it does not download a package or fall back to a system installation.

Choose the exact accepted full 40-character commit. A branch name, abbreviated SHA or implicit HEAD is refused. Use a full local clone with the commit and its objects already present. Partial/promisor clone configurations are refused so older Git versions cannot silently fetch a missing object; read commands also disable remote transports, prompts and Git replacement objects. Local replacement refs cannot substitute another tree for the requested commit. Dirty tracked files and untracked files are ignored; their contents are never substituted for the committed source. The tools themselves should be the reviewed version from your source checkout.

## Prepare

Run from anywhere inside the source checkout:

```sh
node scripts/release/prepare.mjs --commit <full40sha> --out <new-absolute-directory>
```

The script path in this example is relative to the repository root; adjust it if running from a subdirectory. Replace both placeholders with actual values. The output's parent directory must already exist. Output must be outside the source checkout and must not already exist, including an empty directory or dangling symlink. The tool refuses overlays rather than mixing candidates.

Output:

```text
<out>/
  packed/
    apps/web/
      package.json
      pnpm-lock.yaml
      materialize-workspace.mjs
      workspace-sources.json.gz
      static-assets.json
      ...web runtime files
  upload.files.json
  mapping.json
```

`packed/` is the **deployment input root**. It contains `apps/web/`, matching the existing Vercel project's Root Directory. Do not deploy the raw source checkout, the enclosing `<out>` directory, the mapping, tests, or local verification artifacts.

The connector's `files` argument can use the exact array in `upload.files.json`. Each entry has an `apps/web/` path and base64 contents. Add `--no-files-array` to omit that convenience file when deploying the directory tree instead; the same package and transfer-limit checks still apply.

## Existing Vercel project settings

Use the prepared `packed/` tree as input to the separately authorized Vercel deployment workflow, with these settings:

| Setting | Value |
|---|---|
| Root Directory | `apps/web` |
| Framework | `nextjs` |
| Node | `22.x` |
| Install Command | `node materialize-workspace.mjs && corepack pnpm install --frozen-lockfile` |
| Build Command | `corepack pnpm build` |
| Output Directory | `.next` |

Run the deployment workflow from `packed/`, not from the unflattened repository or `packed/apps/web` when that workflow also applies the configured `apps/web` Root Directory. Project linking, target selection, authorization, environment provisioning, and deployment are separate operator actions; this script performs none of them. Never copy local credentials or `.env` files into the prepared tree. The release documentation for the selected Vercel project must supply its actual project/team binding and separately approved migration/environment steps.

For a local candidate build, work inside `<out>/packed/apps/web` with the separately prepared test environment, run `node materialize-workspace.mjs`, then the frozen-lockfile install and build commands. This modifies that disposable build copy by restoring workspace sources/assets and installing dependencies. Use a separate fresh preparation for upload if you have added local configuration or other files during verification. A successful preparation is not a successful install, build, deployed runtime, or release.

## Source and assets

All current web `app`, `components`, `lib`, `public` runtime paths, required web/shared configuration, and the recursive workspace dependency closure are selected from Git. Runtime symlinks, tests, SQL, environment files, source-control metadata, local dependencies and log/data directories are refused or excluded. Product documentation routes remain runtime code; repository documentation is not uploaded. Independently of historical availability, every committed path under `apps/web` and each selected workspace package receives an explicit inventory disposition. Existing test/configuration/docs/migration tooling is excluded by narrow known rules. Unknown runtime or configuration boundaries, including a new web middleware file or a package entry outside `src`, fail before output and require an explicit mapping review; they are never silently omitted.

Exactly five flattening transformations are retained: web/root manifest merge; lockfile importer relocation; workspace paths; TypeScript config inheritance/exclusions; and Tailwind's shared-UI path. Full dependency package/snapshot maps and versions remain unchanged. Preparation reconstructs the actual inline/archive source in memory and compares every selected file to the explicit commit. `mapping.json` records mappings, the current runtime inventory, transformations and exact sizes. If the historical deployed R24 commit is present locally, its committed delta is also accounted for; missing historical objects do not require a network fetch or prevent preparation. The separate investor presentation (`pitch/index.html`, `pitch/demo-model.js`) and the historical deterministic `.codex/handoff/tanduna-2026-09-04/edge-lease-delivery-pair2.json` fixture have explicit nondeployment delta dispositions; none is uploaded.

The exact root `.env.example` has a nondeployment disposition for environment documentation. It is never uploaded; `.env`, `.env.local` and other environment paths receive no such exception.

The repository's exact `.github/workflows/ci.yml` also has an explicit nondeployment disposition: it runs repository checks on GitHub and is not web runtime or Vercel configuration. Other new workflow/configuration paths still require mapping review.

The reviewed PR #4 edge API/event files and Rust Codex adapter, runner CLI, engine and engine-test files also have exact nondeployment dispositions. They remain in Git and their separate validation evidence; a Vercel web upload does not deploy those runtimes. Together with PR #22's desktop `apps/runner-desktop/src-tauri/src/lib.rs` and `main.rs`, the allowlist names eight files, not entire directories. New adjacent source/configuration paths still require mapping review, and selected web/workspace runtime always remains subject to the full source inventory. The optional historical comparator accepts a synthetic baseline only through its test-facing library API; the preparation CLI still uses the fixed R24 baseline when locally available.

PR #22's two browser test files, `apps/web/e2e/smoke.spec.ts` and `apps/web/e2e/workspace-recovery.spec.ts`, have exact test exclusions in both current inventory and historical comparison. The needs consumer also explicitly excludes `apps/web/e2e/project-needs.spec.ts`. This does not exclude the whole `e2e/` directory: adjacent files still require review. The historical comparator also explicitly excludes the existing `apps/web/playwright.config.ts` test configuration and `crates/runner-core/README.md` documentation. None of these six PR #22 compatibility inputs is transferred, and no deployment limit or runtime-source selection rule changes.

`static-assets.json` beside this tool is the accepted provenance and content-integrity input for fourteen existing concept PNGs. Ten downloads use exact immutable public GitHub commit URLs; four use existing public Tanduna image aliases whose bytes are fixed by size and SHA-256 validation. Preparation reads the exact PNGs from the selected Git commit and verifies them against that metadata without networking.

Workspace package sources and flattened web `lib/` sources share `workspace-sources.json.gz`; `app/`, `components/`, bootstrap and configuration remain inline. The materializer accepts only the `packages/` and `lib/` source prefixes, with the existing path and entry guards. This reduces transfer file count without omitting source or changing any limit.

The runtime materializer restores those exact archived sources and fetches only those fourteen reviewed assets, without credentials or redirects. It checks exact successful PNG responses, size, signature and content integrity, with three concurrent requests and a 30-second timeout per request. No media is written until all fourteen verify. A missing/moved/changed source fails installation; no fallback URL, credential or alternate image is silently used. Asset changes require reviewing both their metadata and the materializer's fixed source allowlist.

## Limits and failure behavior

Preparation fails before creating the output if a source, asset, transformation, optional baseline disposition, or size check fails. It requires:

- Fewer than 300 transfer files.
- Less than 4,000,000 bytes for compact `{files:[...]}` JSON.
- Less than 3,000,000 bytes per encoded data field and complete file entry.
- At most 1,000 archived workspace entries, 2,000,000 compressed bytes and 8,000,000 expanded bytes.

The final deployment request may contain other fields; the operator must include them in the total request size. An I/O error while writing can leave an incomplete new output directory. Treat it as failed, preserve any useful diagnostic evidence and choose a new output path after resolving the failure; do not deploy a partial directory.

SQL migrations are intentionally absent. Apply required migrations through the project's separate approved procedure and configure external migration mode where required. Preparation, an uploaded directory, or a passing build never proves production migration state or authorizes deployment.

## Focused tests

From a source checkout with its locked dependencies installed:

```sh
node --test scripts/release/prepare.test.mjs
```

Tests create and remove a disposable local Git fixture with per-command synthetic author identity. They do not change the source checkout's Git history, remotes or global configuration. They cover committed-source equality, dependency closure, five transforms, dirty/untracked exclusion, missing commit, unsafe output, overlay refusal, optional connector JSON, changed asset bytes, transfer/materializer limits, replacement-ref substitution, and unknown committed web/package runtime boundaries without historical objects. Actual materializer subprocess tests restore both allowed source prefixes and reject traversal, forbidden prefixes and credential paths before any fetch. Their fourteen synthetic image responses are injected locally; no real network request is made. They do not use network, provider, credentials or production databases. `RELEASE_TEST_TMPDIR` optionally selects an existing temporary parent directory for those fixtures.
