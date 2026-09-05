# Inbox and Treasury — Astra implementation handoff

Author: Astra. Date: 2026-09-04. Scope: Inbox and read-only project Treasury only. This pass follows the selected Linear product direction and is ready for a later Fable refinement pass after root verification.

## Files

- `apps/web/app/app/inbox/page.tsx`
  - Places Inbox inside the established `AppFrame` and account sidebar.
  - Preserves `app.inbox(user.id)` and adds the existing read-only project-list query needed to render truthful sidebar project links.
  - Sorts the returned notifications newest first, groups them by the stored `read` flag, and renders each stored title and body in full.
  - Renders `createdAt` as an explicit UTC `<time>` value. There are no mark-read, delete, filter, or notification-link controls because the current contract exposes none.
- `apps/web/app/p/[projectSlug]/treasury/page.tsx`
  - Preserves `getProjectTreasury` and displays its exact `balanceMicro` integer as `µBUILD_CREDIT`.
  - Uses the workspace `Bar`, `ContentTitle`, `Group`, `Tag`, and `Icon` primitives.
  - Adds no mutations, billing actions, prices, conversions, budgets, or provider claims.

No global CSS, shared primitives, backend, authorization, billing, runner, execution, migration, or provider code changed.

## Data and copy boundaries

- Inbox renders only the stored `Notification` fields: `title`, `body`, `read`, and `createdAt`.
- Treasury renders only the project and `balanceMicro` returned by `ProjectTreasuryView`.
- The product contract defines `BUILD_CREDIT` as an internal, non-cash ledger unit stored in integer micro-units, with no withdrawal endpoint. The page therefore labels the exact integer as `µBUILD_CREDIT` and does not convert it.
- The current Treasury query does not return ledger entries, allocations, expirations, spending categories, or administrators. The page states that limitation instead of manufacturing activity or empty states for data it did not load.

## Fable refinement notes

- Keep the notification rows dense and text-led. The body deliberately wraps in full because notifications do not have a detail destination in the current contract.
- Keep unread state redundant: accent dot plus the screen-reader `Unread:` prefix. Read notifications use the muted text hierarchy.
- Preserve the UTC timestamp and native `<time datetime>` semantics if the visual date treatment changes.
- Keep the Treasury balance as one strong typographic line between hairlines rather than expanding it into a dashboard of unsupported metrics.
- Preserve the literal `µBUILD_CREDIT` unit and the read-only/internal-accounting labels. Do not introduce cash, inference-token, reward, withdrawable-funds, budget, price, or provider language.
- Do not add controls until a real product action and matching authority contract exist.

## Verification boundary

The implementation requires the existing web production build. Root owns rendered desktop, 390px and 320px inspection, keyboard/focus traversal, browser console/network checks, and the independent stable-subject review. Local source or build evidence does not establish owner acceptance, deployment, or production behavior.
