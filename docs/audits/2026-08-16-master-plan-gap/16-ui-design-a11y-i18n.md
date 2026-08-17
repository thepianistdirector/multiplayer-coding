# Auditor 16 — UI / design / a11y / i18n / perf

**Area:** UI / design / a11y / i18n / perf  
**Overall:** Dark-first tokens and a four-column *shell* exist. The product UI is a route inventory of thin pages, not a design system. Storybook is correctly claimed as not shipped. I18N-01, ACCS-01, and PERF-01 are unchecked and unimplemented. Phase 10-02 is still open.

## Design system status

What exists:

- Semantic CSS variables in `apps/web/app/globals.css` match section 27.3 dark palette.
- Tailwind maps those vars and 6/8/12 radii.
- `prefers-reduced-motion` and `:focus-visible`.
- Project workspace geometry close to 56 / 232–264 / flex / 260–320.
- Hand-authored SVG mark, not a raster logo.
- Image-gen rasters are **not** used as interactive UI. No `<img>` / `next/image` in `apps/web`. ADR 0009 followed on that point.

What is claimed vs real:

| Claim | Evidence |
| --- | --- |
| Token-driven `@multiplayer/ui` | 13 lines: 8 hexes + `cx()`. **Zero web imports** |
| Storybook not shipped | True. Status marks the item done anyway |
| Isolated component environment | Only `Mark`, `Rail`, unused `EmptyState`. Section 31 families do not exist |
| Architecture stack | Docs list Radix, TanStack Virtual, next-intl, Zustand, RHF. **None** in `apps/web/package.json` |
| Canonical generated screens | Manifest lists 8 screens + covers. On disk: `01-explore.meta.json` + prompt stubs. **No rasters** |
| Fonts | CSS names IBM Plex / Geist. No `next/font`. Falls back to system UI |
| Light theme | Partial `[data-theme='light']`. Appearance settings stub. No toggle |

Many routes were bulk-written by `scripts/write-remaining-pages.mjs`.

## Screen fidelity vs §29

### Landing — missing 11 of the specified sections

Wrong h1. No Start a project. No HTML Build Room composition. `slice(0, 4)` drops Orbital Maps.

### Explore — missing filters, cards, activity rail, cursor paging

Uses internal Rail. Cards are a link + “Join for free”.

### Channel — plaintext list + input

Missing purpose, pins, search, members, date separators, author types, threads, reactions, mentions, embeds, attachments, typing, unread divider, moderation, optimistic send. Composer has no `<label>`.

### Proposal — four panels, two static

Missing revision, discussion, eligibility, real pledges, conditions, linked work, history, audit.

### Tasks — list + one-page fake-sign form

Not the 8-step pledge modal. No board, filters, drawer, dependency graph.

### Build Room — status + event list + simulated start

Diff/preview are one-line placeholders. Missing specified chrome, elapsed, pause, revoke, checkpoint request, raw-log download.

### Pricing — 3 static cards

Missing Scale $39, Capacity Pass $10, checkout, comparison.

### Adjacent stubs

Agents / runners / resources / releases / previews / repositories / audit: heading + unused queries. Members: roles only. Settings: title stubs. Admin / jam manage: headings. Auth callback: placeholder. Inbox: list, no filters. Org dashboard: not 29.16. Runner desktop: no UI. `EmptyState` never imported.

### Shell / interaction quality

Desktop shell real on `/p/*`. Missing: collapsible context rail, tablet drawer, mobile bottom nav, ⌘K/⌘P, shortcut help, `loading.tsx` / `error.tsx` / `not-found.tsx`, skeletons, offline/reconnecting.

## ACCS-01 — fail

No axe, no keyboard test docs, no visual baselines. E2E is two smokes. ARIA in the whole web app: `aria-label="Home"` and `aria-hidden` on the mark. Unlabeled search. 10px uppercase labels. `--text-muted` contrast marginal. `html lang="en"` hardcoded.

## I18N-01 — fail

Catalog is five keys. No web import. No next-intl, locale switcher, or `es` routing. No timezone display. Enums render raw. Spanish does not exist for v1 chrome.

## PERF-01 — fail

No LCP/INP/CLS, budgets, or bundle analyzer. No `dynamic()`. No TanStack Virtual. Channel/task/PR lists are full `map`. Fonts not loaded so not subsetted.

## Visual regression / generated refs

`docs/product/visual-qa.md` is HTTP 200 + string checks. Anchor `design/generated/01-explore.jpg` is missing. Prompts for 02–08, mobile, runner, hero, covers: missing. `scripts/generate-design-references.ts` does not exist. Image-gen CLI path points at missing `src/cli.ts`.

## Gaps for plan

1. Component system (31) in `@multiplayer/ui` or delete the claim. Storybook or equivalent. Stop treating status item as done.
2. Canonical screens (29): landing, explore, channel, proposal, task + pledge sheet, Build Room, pricing. Replace generator stubs.
3. Shell UX (27.2 / 27.5): collapse, drawer, mobile nav, ⌘K/⌘P, loading/error/not-found, skeletons, unused `EmptyState`.
4. I18N-01: complete EN+ES; locale switch; UTC store + user TZ; `lang` from locale.
5. ACCS-01: axe in CI; keyboard docs; skip link; labels; landmarks; live regions; contrast; touch targets.
6. PERF-01: route budgets + CI fail; dynamic-import; virtualize long lists; record LCP/INP/CLS.
7. Design refs (30): generate eight 1440×900 refs or stop claiming them. Playwright visual baselines.
8. Honesty: uncheck token-driven UI as complete. Keep I18N/ACCS/PERF/10-02 pending.
