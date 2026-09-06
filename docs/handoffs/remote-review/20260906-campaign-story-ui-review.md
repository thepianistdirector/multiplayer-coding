# Public project story UI independent review

Subject: frozen `/tmp/tanduna-project-story-ui.patch` (9 web paths), base `b3e2b69`, applied over approved `/tmp/tanduna-campaign-content.patch` in `/tmp/tanduna-project-story-ui-review`. Review is of the UI only; the backend support was authored by this reviewer and is not independently reapproved here. No subject or primary source edits.

Disposition: functional action/state review APPROVED; one small visible-link correction requested before final integration.

## Finding

P2 — Give public Related links a visible link affordance (`apps/web/components/tanduna/CampaignProject.tsx:460`). The new anchor uses `td-link`, which has no CSS definition, and the `factSheet` does not style anchors. It therefore has the same color as surrounding text and no underline. Use explicit existing underline/underline-offset and hover utilities on this anchor; existing global focus presentation already works. The form's similarly named anchors are inside `.td-notice`, whose existing anchor rules provide distinct color/hover presentation, so this finding does not require a broader form/CSS change.

Independent 320px browser style fixture: `/tmp/tanduna-project-story-ui-review-style.json`; script at the same prefix with `.cjs`. It loaded the author's frozen runtime CSS and inserted the exact new Related links markup into the current public fact-sheet container, solely in the browser DOM (no saved-content mutation). Computed anchor decoration `none`, color `rgb(247, 248, 248)`, identical parent color. Keyboard focus works with a solid outline, page errors empty. This is a stylesheet/markup fixture, not a claim of independently saving a live related link.

## Verified behavior

- Actual page/action capability checks use `project.configure` and PUBLIC scope; the backend contract remains the authoritative mutation boundary. No roles, visibility rules, or repository authority changes.
- The ordinary server action is attached directly through `useActionState`, retaining native action metadata. Enhanced submissions wrap transport failure separately and disable editable fields while pending. Submitted native existing fields remain visible; structural add/move/remove controls require JavaScript.
- Complete expected content is retained across conflicts and uncertain outcomes. No automatic adoption of a newer expected snapshot. Reload is explicit, read-only, and replaces entries only after a successful read.
- Success follows update, awaited `saveApp`, revalidation, and authoritative readback. A persistence/readback failure reports uncertainty, and a different readback reports a concurrent change instead of false success.
- Null versus empty arrays, saved order, whitespace and untouched CRLF bytes are preserved through source-index tracking and line-ending comparison. New rows have no saved source. Reordering preserves each row's source identity.
- Related links come from the same existing scoped campaign read and are passed to the public presentation without an extra query. Labels/URLs retain saved order and values; empty lists invent no links.
- No frozen task/publication fields, migration, provider configuration, image/cover, identity, or source-control selection changes in this UI patch. Root's separate Fable image hunks are outside this subject.

## Independent checks

Executed in the isolated review checkout with the existing Node 22 toolchain and frozen offline dependencies:

`pnpm --filter @multiplayer/web exec vitest run tests/project-story-form.test.ts -t 'ordinary public project story form'`

10 tests PASS (2026-09-06 03:04 UTC): ordinary save sequencing/readback, stale CAS retention, uncertainty, explicit reload, invalid content, configure denial, null/order/line-ending preservation, and rendered existing form/public links.

`pnpm --filter @multiplayer/web typecheck`

PASS.

Also inspected the author's frozen scripts and reports: 12 main grouped browser checks, 5 supplemental, 4 navigation checks; 1440/390/320, native existing-field save, native invalid retry with CRLF preservation, two-tab conflict, request abort, lost response after successful write, and explicit recovery. Their reports record no page errors, and the two injected network faults are explicitly separated from unexpected console errors. These remain author evidence, not independent browser reproduction.

No production/provider access, database mutations, broad suites, dependency additions, or deployment performed. Root's combined build and independent PostgreSQL browser reproduction remain the integration gate. After the single anchor-style correction, no other actionable finding remains from this bounded review.

## Frozen style correction addendum

Reviewed `/tmp/tanduna-project-story-ui-links-affordance.patch`: exactly one Related links anchor class replacement. Explicit underline/offset, hover accent, and visible keyboard outline resolve the sole finding without global CSS or behavior changes. Applied the frozen delta only to the isolated review checkout and reran the exact ordinary form command: 10 tests PASS. The earlier web typecheck covers all unchanged types; this delta changes only a className literal.

Final source disposition: APPROVED, including the one-file correction. Author/root rendered production-build style evidence and root combined PostgreSQL browser gate remain separate evidence; no source findings remain.
