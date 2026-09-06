# Ten concept covers independent review

APPROVED — no actionable source, image/alt, archive or mapping finding.

Frozen subject: `/tmp/tanduna-project-reference-assets.patch` plus `/tmp/tanduna-project-reference-assets.tar.gz`, based on `f67ee393735ec01d299910ab90c84367e6d554b9`. Isolated review checkout `/tmp/tanduna-ten-covers-review`. This is a proposed R23 asset addition, not a change to the separately frozen R22 deployment.

## Source and byte checks

Independently fetched the ten owner-designated public `https://raw.githubusercontent.com/thepianistdirector/{slug}/main/assets/vision-concept.png` URLs without credentials. All returned HTTP200/image/png; every response was byte-for-byte equal to the corresponding extracted proposed PNG at review time. No pixel transformation or recompression occurred. Complete URL/size/dimension results: `/tmp/tanduna-ten-covers-verification.json`; independent verifier `/tmp/tanduna-ten-covers-verify.py`.

Archive contains exactly the ten allowlisted regular PNG members under `apps/web/public/project-references/`, and each archive member matches its extracted file. All PNG signatures and IHDR dimensions are valid1672×941. Total new image bytes exactly **21,961,874**.

The four original map records and their actual PNG bytes match frozen f67ee39 exactly. Caption and explanatory-note constants, lookup function, and image/render function also match exactly. Patch adds ten exact-slug records and adjusts only comments that previously said four; no backend, campaign row, provider, storage, style, dependency, fallback or other component change.

Executed actual map module through TypeScript transpilation:14exact slugs resolve;28case/suffix variants and5unrelated/inherited-property/empty names return null. Existing hasOwnProperty lookup remains intact. Script: `/tmp/tanduna-ten-covers-map-review.cjs`.

## Actual visual and alt review

Opened and inspected all ten actual extracted PNGs individually with view_image. All visibly identify themselves as “VISION CONCEPT — NOT BUILT YET.” Their new alt descriptions accurately describe the visible concept and explicitly end “Planned product, not a screenshot.”

- Manyfold Lands: waterside fantasy settlement, windmills, bridges and wooden construction.
- Drift Concord: spacecraft repairs with a planet and damaged orbital structure outside.
- Wonder Relay: cloth/wood characters, wooden bridge, portal and floating islands.
- Context Harbor: personal context cards connected to imagined writing/research/planning interfaces.
- Intent Relay: supplier-order steps, proposed changes and a recovery panel.
- Rehearsal Worlds: customer-return simulation across sales/support/stockroom/delivery areas.
- Folio Commons: connected budget sheet, report editing and presentation chart.
- Compute Commons: shared computers/network and a research job board.
- Renewal Engine: old/new machinery and code, with an illustrated behavior comparison.
- Matter Commons: exploded sensor, circuit diagram, parts list and manufacturing drawing.

Illustrated completed steps, test marks, access claims, numbers and UI controls are represented only as concept-image content, not product evidence. The unchanged always-visible caption says “AI-generated reference · Planned product”; the unchanged explanatory note says no working product exists yet. Tiny text within full images will not be legible at mobile card size, but the actual HTML caption/alt maintains the concept distinction independently of image cropping.

## Checks and limits

`pnpm --filter @multiplayer/web exec tsc --noEmit --incremental false` — PASS in isolated checkout, existing Node22 with frozen offline dependencies and install scripts ignored.

`git diff --check` — PASS.

Independent byte/archive/map checks — PASS. All ten visual/alt comparisons — PASS.

No additional build or browser rollout performed by this reviewer; author build evidence remains separate. Root owns exact combined release packaging and rendered/live verification. The existing raw-img renderer has no responsive derivatives: new PNGs are roughly1.7–2.9MB each and together21.96MB. This acknowledged mobile-transfer cost is preserved, not claimed optimized; lazy loading only defers some downloads. No redesign or image edits were made.

No primary/author source edits, provider writes, production mutations, credentials, deployment, broad suites, or delegation.
