# R32 public image and homepage performance release

R32 is deployed on tanduna.com. Public concept images now use responsive optimized transfers, and independent homepage reads run concurrently after the existing access checks. Existing content, layout and authorization are preserved.

## Exact candidate and release

[PR #17](https://github.com/thepianistdirector/multiplayer-coding/pull/17) merged from reviewed source `b8c6a19bf68e96399b20ffe5643a071067a6a423` to main `22a6410688eb3d5462b0376b0fef11b3908b388c`. Root verified the complete merge tree equals the reviewed source. All 16 GitHub checks passed after the owner restored Actions capacity. Actual complete integration logs for jobs101716714446 and101716717805 each show625 file tests,853 PostgreSQL tests and the separate24-case RLS repetition passing;21 PostgreSQL tests are appropriately skipped.

The exact merged-main package maps432 sources and14 assets into295 transfer files (3,293,304 serialized bytes as `{files}`). Every transfer file matches the previously materialized, locked-install and production-build-tested candidate. No schema, environment or provider configuration changed.

Vercel deployment `dpl_C9R4QVaTEvyhcsLhTFHPJ3c7sDP1` became READY at **2026-09-07 11:16:36.940 UTC**. The canonical tanduna.com alias identifies this deployment, with no alias error. Its [deployment URL](https://tanduna-dirir1qlg-lucassanbarin-7854s-projects.vercel.app) is preserved alongside the exact request and provider response. Source/merge metadata supplied in the request is not returned as provider Git checkout attestation. Git integration remains disconnected; merging alone does not deploy.

## Production evidence

The existing anonymous browser groups pass18 hydration,63 public surfaces,6 organization redirects,14 beta-copy and3 task-brief journeys:104 checks. They verify284 task links,23 emitted assets and three exact revision3 Markdown downloads of12,234 bytes at1440/390/320 widths. Root inspected the mobile homepage capture; the reviewer inspected representative320px roadmap/task/pricing captures. No assertion, page, console, HTTP error or attempted write occurred.

The same inherited six-step performance journey was run twice at1440 and390px. All24 steps passed and all14 images in each flow used the optimizer. At390px, observed image transfers were185,634 and185,584 bytes, versus approximately29.1MB in the earlier R31 observations (about99.36% lower). Desktop transfers were approximately450KB. Measurements occurred at different production times; they support the observed image-transfer reduction, not a controlled latency comparison or universal phone-speed guarantee. Current cold-home completion was1,037–1,261ms, clicked-page completion285–986ms and Back8–15ms on this VPS browser.

Raw network cancellations are retained. The104 checks observed344 explicitly tagged RSC-prefetch cancellations, three successful attachment cancellations and three non-prefetch Roadmap stream cancellations. Diagnostic traces show those last responses were HTTP200 text/x-component, all48 tasks rendered, and no full-document fallback occurred; their exact cancellation cause is unresolved. Performance journeys similarly retain four non-prefetch RSC cancellations each, also present in the earlier baseline. These are not described as prefetch or as a zero-failed-request result.

The exact deployment error/fatal query for11:16:36.940–11:24:00UTC returned no entries. Read-only database counts remain14 projects,520 tasks,19 publications,520 publication entries and zero organizations/memberships; latest migration is0049. No SQL write occurred.

## Recovery and remaining scope

R31 `dpl_9wGmpdqZSxHyDNLeZihFDrapjyCe` is the previous verified application on the same0049 schema. Preserve all production records and configuration. Prefer a reviewed forward correction if required.

PR18's project/proposal changes, Feedback, contact forwarding, workspace query changes and T156 are not part of this deployment. Hosted authenticated acceptance, full v1 and user validation remain unfinished. Durable source/package/request/CI/browser evidence is under `/home/codex/tanduna-unified-20260906/performance-0101/production-release/`.
