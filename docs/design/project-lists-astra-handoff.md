# Project lists: Astra handoff to Fable

## Authored surface

Astra implemented the remaining project-level list surfaces against the accepted Tanduna Linear-style foundation. Fable may refine or rebuild this presentation later without treating the current UI as a permanent visual constraint.

- `apps/web/app/p/[projectSlug]/tasks/page.tsx`
- `apps/web/app/p/[projectSlug]/pulls/page.tsx`
- `apps/web/app/p/[projectSlug]/releases/page.tsx`
- `apps/web/app/projects/[projectSlug]/releases/[releaseId]/page.tsx`
- `apps/web/components/tanduna/ProjectWorkList.tsx`
- `docs/design/project-lists-astra-handoff.md`

## What the implementation preserves

- The workspace uses the accepted sidebar, content panel, location bar, content title, grouped-list, row, empty-state, tag, icon, and label primitives.
- The navigation label and page heading are both `Tasks`; the previous `Quests` heading is removed.
- Task rows display the saved status and revision. Acceptance-criteria counts only appear when criteria exist.
- Pull request links keep the existing route shape with `project.id` in the repository path segment because `PullSummary` has no repository identifier.
- Pull request draft/readiness and provider state are shown as separate saved facts. Review and merge authority remains with GitHub.
- Release rows use only saved title, tag, and body. The release detail includes public project context and a direct route back to that project.
- Release-note line breaks are retained with `white-space: pre-wrap`; long unbroken text can wrap rather than widening the page.
- Empty states describe the real population path without adding creation controls that do not exist on these routes.

## Fable refinement notes

- Check the balance of title, status tags, and revision metadata at 320px and 390px. The existing row primitive wraps metadata under long titles; Fable can tune spacing inside the shared system if the integrated product needs a different density.
- Check whether the release body should gain richer safe Markdown rendering in a future backend/content packet. This version deliberately renders the stored body as text so every line break is preserved and no HTML interpretation is introduced.
- Judge the public release header at desktop beside the public project page. Its breadcrumb and `View project` action provide real context; Fable may revise composition while keeping both paths obvious.
- Pull requests are grouped by the provider state value `OPEN`; every other saved state appears under `Merged and closed`. If the provider contract later gains more non-terminal states, update this grouping from a shared domain helper rather than adding display-only guesses.
- No filters, timestamps, ordering claims, repository names, counts beyond list lengths, or release metadata were invented. Add any future controls only after the corresponding data and behavior exist.

## Verification boundary

The implementation is ready for repository checks and integrated rendered QA. The root agent owns final browser validation at 320px, 390px, and desktop widths, including keyboard focus, overflow, console, and network inspection.
