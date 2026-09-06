# R22 existing-Git-integration source review

Disposition: **APPROVED source/configuration fit for the proposed Git-source deployment, including explicit sourceFilesOutsideRootDirectory:true. No source blocker found.** Root verified that the official SDK accepts this deployment setting and will supply it; existing project metadata omits the flag. This reviewer does not dispatch the deployment or authorize unrelated project/Git/account changes.

Proposed source: existing private GitHub repository ID1342795799, ref `codex/tanduna-release-node22`, pinned SHA `d785c04506faff6f37309cafb52a7c6476b066c9`. Repository linkage and permissions are root-provided facts, not independently queried from Vercel/GitHub in this review. The immutable local Git object exists and is the previously reviewed R22 source. Target Git SHA must remain explicit; a branch-only request would not establish the frozen candidate if that branch advances. Vercel documents deployments from a specific Git commit; root separately verified the SDK gitSource repoId/ref/sha/type shape. [Vercel Git deployment docs](https://vercel.com/docs/git).

## Proposed overrides fit the original monorepo

- framework: `nextjs`
- rootDirectory: `apps/web`
- sourceFilesOutsideRootDirectory: `true` (explicit deployment setting)
- installCommand: `corepack pnpm install --frozen-lockfile`
- buildCommand: `corepack pnpm build`
- outputDirectory: `.next`
- Node: existing22.x

Inspected frozen manifests/configuration via git show, not the moving working tree. Root package.json pins pnpm10.0.0 and defines workspace-level tooling. pnpm-workspace.yaml includes apps/* and packages/*; the root lockfile covers that workspace. apps/web/package.json defines build as next build and engines.node22.x, so the proposed build command in apps/web selects only the web build rather than root turbo build. Its dependencies use workspace:* links to the reviewed packages. No install/build command introduces test, seed, migration or provider operations. The original lockfile and manifest versions are retained, with no flattening replacements or image materializer required.

apps/web/next.config.ts preserves .js→TypeScript resolution aliases and transpilePackages for shared source packages. packages/server and packages/db export their source TypeScript, resolved under the existing monorepo build. apps/web/tsconfig.json extends ../../tsconfig.base.json; Tailwind scans ../../packages/ui/src. The fixed PNGs already reside at apps/web/public/project-references/*.png, and Next output is apps/web/.next. No tracked vercel.json, .vercelignore or .npmrc overrides were found at this commit.

## Outside-root and tracing prerequisite

The build must see repository-root lockfile/configuration and sibling packages. Vercel's official monorepo FAQ requires the existing “Include source files outside of the Root Directory in the Build Step” option for this layout; it notes the default is enabled for projects created after2020-08-27. Root initially received a request to confirm the existing flag. Its metadata omits the value, so root subsequently verified the official SDK ProjectSettings schema and will explicitly supply sourceFilesOutsideRootDirectory:true on this deployment. That resolves the source-availability prerequisite without changing the Git/account linkage. Omitting it or using false would not be this reviewed proposal. [Vercel monorepo FAQ](https://vercel.com/docs/monorepos/monorepo-faq).

There is no explicit outputFileTracingRoot in frozen next.config.ts. Next documents that outside-project files can need an expanded tracing root. This is a potential deployment verification point, not sufficient evidence for an unsolicited source patch: the available native monorepo story trace at apps/web/.next/server/app/p/[projectSlug]/story/page.js.nft.json currently includes74 existing paths, including nine ../../packages/*/package.json references, with no missing files. This local build artifact is supplementary root-build evidence, not a new independently frozen remote build. Earlier R22 packed trace verification remains separate. Root should inspect the actual Git deployment's build/runtime before claiming those external paths are packaged correctly. [Next.js output tracing](https://nextjs.org/docs/app/api-reference/config/next-config-js/output).

## Limits and next gate

Both earlier file-upload requests were rejected before creating deployments, according to root. Using the existing Git integration avoids transmitting the large files/base64 request body through that connector; it does not change the reviewed PNG bytes or browser transfer cost. No files argument, split assets, workspace materializer or temporary packaging configuration belongs in the Git-source request.

Original native-source build PASS is root-reported. This task did not rerun builds, install dependencies, read/change credentials, mutate source/settings/repository/provider state, query production, or deploy. Production migration0039 and environment readiness remain separately verified root prerequisites. After dispatch, verify resolved repo/ref/SHA, expected apps/web commands/root, build result, emitted routes/static PNGs, and actual target behavior. This note approves the source/configuration fit with the explicit true outside-root deployment setting. Provider acceptance, resolved sourceSHA/settings readback, build and live verification remain required.
