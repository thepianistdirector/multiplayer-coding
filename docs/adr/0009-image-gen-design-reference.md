<!-- generated-by: gsd-doc-writer -->
# ADR 0009 — Image Generation as Design Reference, Not Raster UI

- **Status:** Accepted
- **Date:** 2026-08-16

## Context

A coherent visual system helps implement a dense social-developer product. Image models can produce exploratory screens and cover art. Shipping those rasters as the application would fail accessibility, i18n, responsiveness, and interactivity, and would make production depend on a paid image API.

## Decision

Image generation is a **development/design workflow only**.

- Prompts and manifests live under `design/`
- Generated PNG/WebP files are references and supplemental art (covers, banners, empty-state illustrations, hero atmosphere)
- The implemented UI is React + CSS tokens
- The logo is a hand-authored SVG, not an AI raster
- `IMAGE_GENERATION_ENABLED` defaults to false
- Missing `OPENAI_API_KEY` must not block the product build
- Never generate an image per page view or per message
- Never rely on generated image text as product copy

Visual QA compares Playwright screenshots to references for structure and density, not pixel-perfect matching that harms accessibility.

## Consequences

- Canonical screen set can be incomplete while the product still ships UI from the token system.
- Cover art in seed data may be generated files already in `design/generated/`.
- Production cost is unaffected by Image Gen.
- Designers/engineers treat tokens as the source of truth when a generated image disagrees.
