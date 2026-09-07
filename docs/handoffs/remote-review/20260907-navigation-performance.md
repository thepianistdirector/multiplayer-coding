# Public-page performance candidate — September 7, 2026

**RUNTIME VERIFIED locally; production verification is pending.** Lucas prioritized fast pages and fluid navigation. Runtime commit `146c304d021befaaacca5afc6749b4d56add9d83` contains eight web source/test changes, authored through the existing first-party Max route by Claude Fable 5.1 Medium, session `97ad60ee-bc55-4dbe-a66d-ac9823fe6b80`. Root reviewed the complete source and reproduced checks. Main's subsequent R31 records merge adds no runtime difference. This packet adds no visible controls or copy.

## Change

The fourteen existing public concept covers use the installed Next.js image optimizer with layout-derived responsive widths, preserving originals, captions, alt text and crops. Existing hero callers retain preload and explicitly request high fetch priority; all other covers remain lazy. Six width hints account for actual padding, borders, grid gaps and breakpoints. Uploaded/private media, provider configuration, dependencies and shared caches are unchanged.

The four fixed featured projects load concurrently. Within each, independent task/workspace/release reads start together; at most four selected poll reads begin when their proposal list resolves. Up to four chosen-project channels also load together. Output order, anonymous reads, same-project guards, warnings, rejection behavior and presentation selection remain intact. Deferred-promise tests prove starts and ordering without timing thresholds. Native navigation, useful link prefetch and history recovery remain unchanged.

## Evidence

The original production R31 baseline measured about 7.1 MB of homepage images and 29.1 MB across the swept browsing flow. Cold HTML completion was 1.4–1.8 seconds on the measured VPS. These are observations, not worldwide timings or a service-level guarantee.

A matched synthetic PostgreSQL fixture uses fourteen projects, 168 tasks, 56 polls, 56 channels and 84 messages, with the same rows and original images for both builds. Root independently verifies the actual app_user/app_service fixture reads. No hosted data or provider execution is represented.

Independent browser measurement completed twenty contexts and twenty-two Home → Explore → Manyfold → Back → Home flows (110 steps). Three interleaved samples per build at 1440/DPR1, 390/DPR1 and 390/DPR2 plus two configured mobile-network contexts preserve all 55 paired text/heading/caption/alt/image-box comparisons. Images decode; no overflow, HTTP failures, page errors or console errors. Completed image transfers for the swept mobile flow fall from a median 29,105,905 to 191,187 bytes at DPR1. The DPR2 flow is about 570 KB. Desktop homepage median TTFB is 48.2 → 17.8 ms locally; Explore/project/history timings remain broadly similar. Server and optimizer caches are warm; fresh browser contexts use desktop Chromium at the stated width/DPR.

The single 80 ms / 4 Mbps-down / 1 Mbps-up profile measures cold-home LCP 14,828 → 360 ms and warm 192 → 120 ms. It is a configured browser-network experiment, not a physical phone or a production prediction. Root independently reran four mobile contexts/twenty steps: exact paired content and image geometry, 29,105,905 → 191,215 bytes at DPR1 (99.34% reduction), and 29,114,901 → 570,459 at DPR2 (98.04%). Root inspected paired DPR2 project captures. Native local HTTP confirms the unchanged Commonwild original is 2,703,210 bytes, versus 16,292-byte WebP at384 and 58,904 at750.

The independent run retains 859 explicitly marked prefetch cancellations and 42 canceled RSC GETs without a prefetch flag (21 per build), separately from complete image transfers. They are not relabeled as a clean network or hidden. Initial driver/parser/fixture errors are preserved. A concurrent root full-suite attempt collided on the existing fixed local login-test port; isolated unchanged reruns pass. No test timeout, tolerance or assertion was weakened.

Root final checks: 723 web tests, all eighteen workspace typecheck/lint tasks, configured format check and production build pass. Independent complete-source review closes the initial oversized mobile hint; twelve final 390px/DPR1–2 source-derived image selections and 120 exact-CSS geometry checks pass. The packed candidate materializes, installs from the locked offline cache and builds. Root and independent post-build checks match all 432 mapped sources (including fourteen assets) and 295 transfers; only six runtime transfers differ from R31. Serialized files-object size is 3,293,304 bytes. No migration or environment change is required.

## Retained artifacts and limits

Durable evidence: `/home/codex/tanduna-unified-20260906/performance-0101/`, including the original baseline, actual author R1–R3 results/source binding and root checks. Matched fixture/browser results and package reviews are copied there before release. Local working artifacts: `/tmp/tanduna-perf-matched-0134`, `/tmp/tanduna-perf-root-matched-0141`, `/tmp/tanduna-perf-root-http-0135`, `/tmp/tanduna-release-r32-perf-0133`, and `/tmp/tanduna-perf-review-r3-0130.md`.

The exact final PR head still needs current CI, ordinary merge, existing Vercel dispatch and target readback before a production claim. Actual hosted authenticated performance, worldwide latency and the complete v1 contract remain unverified. The separate T008 roadmap consumer is not in this candidate; its pagination-context correction is still being verified. The owner window ends September 7 at03:49:33 UTC.
