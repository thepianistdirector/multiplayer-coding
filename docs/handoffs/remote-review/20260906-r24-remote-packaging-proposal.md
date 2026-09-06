# R24 remote packaging feasibility

**Result: FEASIBLE for anonymous exact-byte media reconstruction, subject to final package/build verification.** Ten frontier PNGs have verified immutable public GitHub sources. The four original PNGs are anonymously available from the existing public `tanduna.com` URLs and compare exactly with R24 source. Pin their expected SHA-256 and byte length in the build materializer; fail on any mismatch. Their exact R23 deployment hostname remains protected, but is unnecessary for this alternative. No source/package/deployment/configuration was changed.

## Verified ten-asset mapping

On 2026-09-06, anonymous HTTP GET of each URL below returned 200, no redirect, and bytes exactly equal (direct byte comparison, not only length) to `/home/codex/tanduna-work/release-r24-source/apps/web/public/project-references/{slug}-concept.png`. All 14 release-source PNGs also compare byte-for-byte equal to the current primary's corresponding PNGs. In the flat upload package, reconstruct each destination as `public/project-references/{slug}-concept.png`.

The commits come from `Tanduna-Frontier-Projects-2026-09-06/repository-docs-verification.json`; the asset path comes from `cover-content.json`. Its mutable `main` URLs were replaced with those observed full commit IDs before GET.

| Destination filename | Exact anonymous source | Bytes | Result |
| --- | --- | ---: | --- |
| `compute-commons-concept.png` | [34b46b41e31d1371b757a513fa681d6763eb66e4](https://raw.githubusercontent.com/thepianistdirector/compute-commons/34b46b41e31d1371b757a513fa681d6763eb66e4/assets/vision-concept.png) | 2,016,120 | 200; exact byte match |
| `context-harbor-concept.png` | [0c819a7494881f6bb9f792096bb4a0ad837b69a2](https://raw.githubusercontent.com/thepianistdirector/context-harbor/0c819a7494881f6bb9f792096bb4a0ad837b69a2/assets/vision-concept.png) | 1,953,200 | 200; exact byte match |
| `drift-concord-concept.png` | [9c33d1f588ae2d30f0554158858ed72321f81073](https://raw.githubusercontent.com/thepianistdirector/drift-concord/9c33d1f588ae2d30f0554158858ed72321f81073/assets/vision-concept.png) | 2,572,053 | 200; exact byte match |
| `folio-commons-concept.png` | [5106bd3eb7d85bb41e145256d9c9d6783dc8ad0e](https://raw.githubusercontent.com/thepianistdirector/folio-commons/5106bd3eb7d85bb41e145256d9c9d6783dc8ad0e/assets/vision-concept.png) | 1,724,695 | 200; exact byte match |
| `intent-relay-concept.png` | [7e97ea3af469bfabe6bd4b5791b64cc448a839c0](https://raw.githubusercontent.com/thepianistdirector/intent-relay/7e97ea3af469bfabe6bd4b5791b64cc448a839c0/assets/vision-concept.png) | 1,994,629 | 200; exact byte match |
| `manyfold-lands-concept.png` | [1d8e0b7cbabe0516f2a54ce8ab48f6d463e947f5](https://raw.githubusercontent.com/thepianistdirector/manyfold-lands/1d8e0b7cbabe0516f2a54ce8ab48f6d463e947f5/assets/vision-concept.png) | 2,869,786 | 200; exact byte match |
| `matter-commons-concept.png` | [778607d04e95fc2228fd4a08059aa652792f9124](https://raw.githubusercontent.com/thepianistdirector/matter-commons/778607d04e95fc2228fd4a08059aa652792f9124/assets/vision-concept.png) | 2,084,317 | 200; exact byte match |
| `rehearsal-worlds-concept.png` | [efd4adfd2d2756cdd18b70ce2b4abaf3b67e3de5](https://raw.githubusercontent.com/thepianistdirector/rehearsal-worlds/efd4adfd2d2756cdd18b70ce2b4abaf3b67e3de5/assets/vision-concept.png) | 2,051,711 | 200; exact byte match |
| `renewal-engine-concept.png` | [f434e00913f5df6c78721300ca68625401d87a41](https://raw.githubusercontent.com/thepianistdirector/renewal-engine/f434e00913f5df6c78721300ca68625401d87a41/assets/vision-concept.png) | 2,089,493 | 200; exact byte match |
| `wonder-relay-concept.png` | [4259163429c2a33becd7525137dc821799f1b9c7](https://raw.githubusercontent.com/thepianistdirector/wonder-relay/4259163429c2a33becd7525137dc821799f1b9c7/assets/vision-concept.png) | 2,605,870 | 200; exact byte match |

## Original four: unavailable immutable-source alternatives

The original-four `repository-docs.json` records documentation commits and only six text files per repository. Their transferred README files reference the mutable `https://tanduna.com/project-references/{slug}-concept.png` URLs. No PNG asset location inside those public repositories was observed. Their documentation commits alone are not evidence of a PNG at an invented raw path.

| Slug | Observed documentation commit (not an asset pin) | Original PNG bytes |
| --- | --- | ---: |
| commonwild | `572bd128a60d9a6f2397e1eaa08f3869a7910b8e` | 2,703,210 |
| lore-commons | `c72c5fe6c8d94167c8d97419a5ac63266d2d80a4` | 1,495,479 |
| motion-foundry | `74fce4bd74ed1726e97b29a5122a200c70a94213` | 1,820,328 |
| patchwork-studio | `e1c143891f1f46e6cca17f4ce6710d16fe82725b` | 1,114,766 |

As separately requested, anonymously fetched all four exact deployment URLs under `https://tanduna-oiiq1owcg-lucassanbarin-7854s-projects.vercel.app/project-references/{slug}-concept.png`. Each redirected and ended as `text/html`, not equal to the PNG. A no-redirect GET for commonwild explicitly returned **302 to `vercel.com/sso-api`**. No login, bypass token, cookie, or credential was requested or used. This immutable deployment hostname is therefore not an available anonymous build source in the tested configuration.

## Upload-size feasibility

- Four original PNGs: **7,133,783 raw bytes**; gzip totals **7,082,044 bytes**. These four alone exceed the stated 4 MB inline total. Splitting only solves a per-file limit; recompressing PNGs does not solve the total.
- All 14 PNGs: **29,095,657 bytes**. The verified frontier ten account for **21,961,874 bytes**.
- Existing R22b package, excluding static asset parts/manifest: **2,875,643 raw bytes**, approximately **3,834,500 bytes** if every file is base64. `workspace-sources.json` is 1,291,430 bytes. Existing `package-r22b-workspace.cjs` packs workspace files as uncompressed JSON/base64; it does not itself compress them.
- In-memory gzip of that workspace JSON gives **339,906 bytes**. Replacing only that upload entry with compressed bytes yields an illustrative base64 total **2,565,800 bytes**, excluding asset mapping, materializer changes and JSON request overhead. This is a historical size estimate, not a measured final R24 upload or tested materializer. R24 changes and connector serialization must be measured on the final exact package.

The ten pinned GitHub sources plus the four verified public alias sources with strict resource integrity checks remove all PNG bytes from the inline upload. This closes the identified media-size/source gap without a provider write or new runtime dependency. The precise final R24 serialized upload must still be measured.

## Concrete proposed packaging

1. Keep every executable source, manifest, lockfile, migration and required configuration in the reviewed inline source allowlist. Reuse the established flat workspace mapping; do not fetch or execute code from the public media repositories. If compression is used, Node's built-in `zlib` is sufficient; no production dependency is needed.
2. Add an explicit allowlist mapping only the 14 PNG destination paths to the observed exact source URLs and original byte sizes. Validate destination containment, uniqueness, exact HTTPS host/path, fixed GitHub commit IDs and expected media SHA-256/length. The original four use the explicitly enumerated existing public alias URLs below, protected by strict content integrity; never accept alias content on length alone. Avoid branches, directory traversal and arbitrary remote locations.
3. Materialize the static files during deployment build preparation, before `next build`. Bound fetch concurrency, timeout and response size; reject non-200 responses, redirects to login, HTML, wrong PNG signature, wrong size or other failed integrity verification. Failure must stop the build; do not fall back to another image, stale cache or a mutable URL. Keep the existing public request paths and UI references unchanged, so there is no image-fetch dependency at application runtime.
4. In an isolated local reconstruction, run this exact materializer and compare every reconstructed PNG byte-for-byte with the final reviewed source files. Also compare every restored executable source against the source allowlist. Only after those comparisons should root run the build and determine final upload serialization size. Enforce each original-source SHA-256 and byte length during remote materialization before writing files. These are standard asset integrity checks, not an orchestration or approval identifier.
5. Independently inspect the final materializer and upload package, then use the existing connector only under root's existing release authorization. Verify remote build output and all 14 returned image bytes on the deployed candidate before any matching target-surface claim.

## Risks and remaining evidence

Build-time public downloads add an availability dependency on GitHub and, if eventually usable, retention of the exact deployment. Commits are stable content identifiers while repositories remain available; repositories can be deleted/private and deployments can be removed. A frozen deployment URL would still need anonymous access and retention. Build failure must preserve the currently serving release. This proposal grants no permission to publish a new media repository, change existing public assets, remove deployment protection, access bypass credentials, alter provider settings, or deploy.

Still missing: final R24 package and serialized size; reviewed compression/download implementation; local full reconstruction/build; remote provider build and image evidence. No Vercel connector or deployment API was called by this reviewer. Anonymous GETs only accessed the ten exact GitHub asset URLs, four exact deployment PNG routes and four existing public alias PNG routes supplied by root.

## Verified alias alternative and resource integrity values

After root explicitly proposed this alternative, anonymous GET of each existing original-four public alias returned **200 `image/png`, no redirect, exact byte-for-byte equality** with R24 source. No cookies or authorization were sent. Thus the source need not be immutable if the expected media bytes are strictly pinned: an alias update can make a rebuild fail, but cannot silently change the reconstructed deployment content.

| Original-four source | Bytes | Expected SHA-256 |
| --- | ---: | --- |
| [https://tanduna.com/project-references/commonwild-concept.png](https://tanduna.com/project-references/commonwild-concept.png) | 2,703,210 | `2d82759e60031373f1af4631dcfcf1c08db7729a80dae5fc864613afd3180fa6` |
| [https://tanduna.com/project-references/lore-commons-concept.png](https://tanduna.com/project-references/lore-commons-concept.png) | 1,495,479 | `6594ca9c4f1f660190f5429db0551dfed0f62eef8f99a75f9389f10d680921a7` |
| [https://tanduna.com/project-references/motion-foundry-concept.png](https://tanduna.com/project-references/motion-foundry-concept.png) | 1,820,328 | `1efe9452286b7540c9eea250c14aa61c5aa463f2e9bd986b9dab4cd1f5e0f82c` |
| [https://tanduna.com/project-references/patchwork-studio-concept.png](https://tanduna.com/project-references/patchwork-studio-concept.png) | 1,114,766 | `ed5a6d6c9b95ae855e8832455197a1d4a23ccf5b286e2dbe0cb9b7eed82c3fd6` |

Apply the same integrity checks to the ten commit-pinned assets above:

| PNG slug | Expected SHA-256 |
| --- | --- |
| compute-commons | `259bed06a785e5c29d52c17b60920670ccbaf06067f0857dc19ee752ad6b0b5f` |
| context-harbor | `ba5914e92387ea081cb4c549a80e080c574ed08502f50db454175e7124e2d802` |
| drift-concord | `9984ce8dfaefe03f55a5b51772443d249417e817e9f759c3a91c62a743f8a76f` |
| folio-commons | `dc734e5862e8f29b4f9b9cec2b3d02432f1a7563ed548c232f9f63d97245ac34` |
| intent-relay | `195d0b4eae970157ef0235ec365c6eb8bddb45c2ed41c3070614a0b0496479bd` |
| manyfold-lands | `6e55fdea29735478ba2875196c1d5d93001aeb33b082751b5545837def51f125` |
| matter-commons | `ae3fdd9150b3ebbef659d6750558d0d0b11c3443e366cd2932a70271746e06d7` |
| rehearsal-worlds | `b401b03aa5466798beafe30038de81cae2d3fbdddd0fb484a4a2de5e31028e73` |
| renewal-engine | `6be3a2d473d06930fd767b845d7aaf01db3a6342e6a40ccee5124f7612d3dc8d` |
| wonder-relay | `57133a03b31f2691eeb34442a6d8f54489e7ce137f53c9b947f33317d334659b` |

The public alias is a build availability dependency only: if its old image bytes disappear or change, a future build must stop until the same reviewed bytes are available through an authorized route. Existing Git retains source bytes; a future authorized CLI archive deployment is an alternative. Do not weaken integrity, publish content elsewhere, or change protected deployment access to make a build pass. The application keeps serving its own unchanged static files after successful reconstruction.
