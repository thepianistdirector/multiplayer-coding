# T027 Inbox triage on T056: Fable handoff

Author: Fable 5.1 XHigh (UI/UX owner). Date: 2026-09-05. Status: source frozen for root inspection. NOT built, typechecked, linted, tested, rendered, or reviewed by the author. Nothing below is a claim of integration, runtime verification, accessibility, production readiness, or completeness. Root integrates, runs the focused helper test and the web build, provides local fixtures, inspects the rendered flow, and arranges the independent Astra review.

Visual authority: Linear (owner selection recorded in the reference pack). The page keeps the current App sidebar, breadcrumbs, compact dark hierarchy, shared `td-*` controls, the global focus ring, and the 320px minimum layout. Inbox-only layout lives in the new CSS module. No global CSS, shared component, server contract, actor/session, persistence, or dependency file changed.

## Changed paths

| Path | Kind | Purpose |
| --- | --- | --- |
| `apps/web/app/app/inbox/page.tsx` | route + one inline server action | Reads `state`, `category`, `cursor` from the URL; calls `queryInbox`; renders filters and the triage surface; owns `inboxTriageAction`. |
| `apps/web/components/tanduna/InboxTriage.tsx` | new client component | Selection, row actions, bulk archive, retry, live regions, empty and paginated states. |
| `apps/web/components/tanduna/InboxTriage.module.css` | new CSS module | Filter row, sticky selection toolbar, row grid, live-region container, pager. |
| `apps/web/lib/inbox-triage.ts` | new pure helper | Query view, URL builders, search-param parsing, form readers, action state, reconciliation, copy. No React. |
| `apps/web/tests/inbox-triage.test.ts` | new Vitest (Node) | Helper behaviour only; no DOM shim, no framework, no auth or security tests. |
| `docs/design/fable-inbox-handoff.md` | this file | |

Nothing else in the packet was modified. The T056 files (`notification-triage.ts`, `contract.ts`, `query-types.ts`, `models.ts`, both notification tests) are byte-identical.

## What the surface does

- **Query from the URL.** `?state=unread|read|archived` (default All), `?category=review` (nine T056 categories), `?cursor=…`. The page calls `queryInbox(userId, { state, category?, cursor, limit: 25 })`. It never loads `inbox()` and never refilters on the client. Rows render in the server's order, including same-timestamp ordering.
- **Filters are links.** A `Seg` for All / Unread / Read / Archived and a wrapping chip row for Any category plus the nine categories. Every filter link drops the cursor. Pagination links keep state and category. "Next page" renders only when `nextCursor` is non-null; "First page" renders only when the current URL has a cursor. No total count and no previous-page history are shown.
- **Malformed address.** An unknown state or category, or a cursor that fails the same shape rule as the server's decoder, is dropped with a note ("Part of this address was not understood.") and a link to the default Inbox. If the server still rejects a cursor with `INVALID_INPUT`, the page re-queries without it and adds the same note. Other errors propagate as before.
- **Rows.** Checkbox (accessible name `Select: <title>`), unread dot, title, body (pre-wrap), then a muted meta line: saved category label when present, created time in UTC, and, only in the Read view, `Read <time>`, or only in the Archived view, `Archived <time>`. Legacy `category: null` rows show no category text at all. The title is a link only when `targetUrl` is non-null and is a same-site path or an http(s) address; external addresses get an external icon and an sr-only note. Any other value leaves the title as plain text. Nothing is inferred from title or body.
- **Read / unread.** One ghost button per row: "Mark read" or "Mark unread", accessible name `Mark read: <title>`. It posts `intent=read`, `notificationId`, `read=true|false` to the server action, which awaits `markNotificationRead`, then `saveApp`, then `revalidatePath('/app/inbox')`, and returns the saved record.
- **Selection and archive.** Select all on this page (indeterminate when partial), per-row checkboxes, `N selected`, "Archive N" (disabled at zero, disabled while pending), "Clear selection". The archive form posts `intent=archive` and one hidden `notificationId` per visible selected id; the server action awaits `archiveNotifications`, `saveApp`, `revalidatePath`, and returns the saved records.
- **Empty states.** Entire inbox empty; all notifications archived; active filter empty with a way back to All; caught-up message for Unread; Archived empty without implying deletion; category empty with "Show every category"; a cursor page that ran out with "Back to the first page"; and a page emptied by an action with "Next page" (server boundary, still valid), "Back to the first page", "View Archived" or the moved-to view, and "View All".

## Visual hierarchy and responsive behaviour

- Panel order: location bar (Home › Inbox, meta shows the view such as "Unread · Review"), content title "Inbox" with one line of sub-copy, optional address note, filter row, selection toolbar, alert region, status region, list, pager.
- Filter row: 8px gap, wraps. `td-seg` and `td-chip` from the shared system; the current item carries `aria-current="true"` and the shared active fill. Nothing scrolls horizontally: the module does not reuse `td-viewbar`.
- Selection toolbar: 36px, 13px label, muted count, actions right-aligned. From 768px it is sticky under the 40px location bar with the panel background and a hairline. Below 768px it is a static row with a faint fill.
- Rows: grid `20px 8px 1fr auto`; 8px padding, 6px radius, hover fill, selected rows use the accent-soft fill. Title 14px/20px weight 500 (read rows drop to weight 400 and body colour); body 12.5px/18px secondary, `white-space: pre-wrap`, `overflow-wrap: anywhere`; meta 12px muted. Below 560px the action moves to a second line under the title and the row minimum grows to 44px; below 768px checkboxes are 20px and buttons use the shared 34/38px small-screen minimums. Long titles, bodies, categories and timestamps wrap; nothing is clipped or ellipsised, so no content or action is hidden.
- Notices reuse `td-notice` with `data-tone="danger"` (rejection, nothing archived) or `"success"` (saved records). The address note uses the `accent` tone.
- Motion: a single 120ms background transition on rows, wrapped in `prefers-reduced-motion: no-preference`; the global reduce rule also disables it.

## Action-state model

`InboxActionState` (serializable, defined in the helper):

- `idle`
- `read-saved { intent, saved }` — one authoritative `InboxNotification` converted to a row view.
- `archived { intent, archived[] }` — the authoritative records returned, possibly fewer than requested.
- `rejected { reason: 'invalid' | 'server' | 'transport', message, intent | null }`.

The client wraps the server action with the existing `guardFormAction`: a rejected transport call becomes `rejected/transport` carrying the intent parsed from the submitted `FormData`, while `NEXT_REDIRECT` and friends keep propagating. The wrapper also appends `responseNumber`, which keys the notice content (so a repeated identical result is announced once more) and drives the focus effect.

Visible rows are derived, not stored: `reconcileRows(serverRows, state, query)`.

- **Authoritative read success.** The saved record replaces the row in place, or removes it when it no longer matches the state filter (Unread → read, Read → unread). Copy comes from the record: "Marked read: “Title”." plus `Read <saved readAt>` and, when removed, "It no longer appears under Unread." with a link to the view it moved to. Repeating the action yields the same sentence with the same saved timestamp; nothing is invented. Focus stays on the row button when the row remains, and moves to the status region when the row left the view.
- **Authoritative archive success.** Only returned ids change: in active views they leave the list; in Archived they stay and take the saved record. `reconcileSelectionAfterArchive` clears only returned ids; unreturned ids stay selected. Copy: "Archived 2 notifications. They moved out of All and stay under Archived. Nothing was deleted." In the Archived view: "Already archived: … It stays under Archived. Nothing was deleted." Focus moves to the status region.
- **Partial result.** "… 1 requested notification did not come back from the server and was not changed." is appended. Zero records returned is a `warning` outcome rendered in the alert region: "Nothing was archived." with a reload link to the first page of the view.
- **Typed server rejection.** The action catches the error, reads only its `code`, and returns `rejected/server` with fixed copy (`NOT_FOUND`, `INVALID_INPUT`, `FORBIDDEN`/`UNAUTHORIZED`, else generic). Rows, selection, filter and page are untouched. The alert receives focus and contains one Retry form that resubmits the same intent, so Tab from the alert reaches Retry first.
- **Transport failure.** Same as above with copy stating the outcome is unknown and that a retry is safe because both T056 mutations are idempotent. No row is removed, no read state flips, no selection clears, no success is shown.
- **Revalidation.** `revalidatePath('/app/inbox')` re-renders the page with the same URL; the reconciled result and the new server props agree, and reload shows the persisted state through server readback. The client component is keyed by the sanitized query URL, so changing filters resets selection and notices; revalidation keeps the same key and therefore the same state.

## Compile assumptions root should verify

1. `useActionState<ClientState, FormData>` generics and calling `setSelected` inside the action wrapper (React 19 allows state updates inside actions).
2. `exactOptionalPropertyTypes`: `PendingButton.ariaLabel?: string | undefined`, `Empty.actions` receives `undefined` (its type is `ReactNode`), `toInboxQuery` adds `category` by conditional spread, `InboxQuery.cursor` is passed as `string | null`.
3. A CSS module imported by both a server component (`page.tsx`) and a client component.
4. An inline `'use server'` function in `page.tsx` passed as a prop to the client component, with the unused `_previous` parameter accepted by the ESLint config.
5. `searchParams: Promise<Record<string, string | string[] | undefined>>` matches the Next 15.5 page props check.
6. `import type` from `@multiplayer/server` inside `lib/inbox-triage.ts`, which the client bundle imports; type-only imports must erase. The Vitest Node run also relies on erasure.
7. `['ALL', …] as const satisfies readonly InboxStateFilter[]` mirrors the pattern in `notification-triage.ts`.
8. `Intl.DateTimeFormat` with `hourCycle: 'h23'` in the server Node version.
9. Existing repo-wide suites (`server-actions`, `honesty`, `nav-routes`): the action uses `requireActor`; the page does not use `loadOrNotFound` because the actor's own inbox has no not-found path. Confirm the suite accepts that.
10. Behaviour of `markNotificationRead` on an already archived row and the error `code` T056 throws for another person's id; the copy assumes `NOT_FOUND` and falls back to generic wording otherwise.
11. `Icon` names `external` and `arrow-right`, and classes `td-chip`, `td-seg`, `td-notice[data-tone='accent']`, all present in the packet's globals.
12. (Correction round 1) `useCallback<RefCallback<HTMLButtonElement>>` with a callback that returns either `undefined` or a cleanup function; React 19.1 ref-cleanup semantics (the cleanup runs on unmount instead of a `null` call). `node.dataset.notificationId` typing as `string | undefined`. If the lint config includes the React Compiler ref rules, the fix deliberately touches refs only inside the callback ref and the effect.

## Local fixture matrix

Seed the signed-in person's `notifications` in the file-backed store. Timestamps are ms since epoch; `id` order matters for same-timestamp rows.

| Fixture | Rows | Purpose |
| --- | --- | --- |
| Mixed states and categories | ~12 rows: unread/read across REVIEW, TASK, PROPOSAL, MENTION, RELEASE, JAM; two with `targetUrl` `/p/<slug>/…`, one with an `https://` address | Filters, category chips, row links, external icon, read/unread toggling |
| Legacy nullable rows | 2 rows with `category`, `targetUrl`, `readAt`, `archivedAt` absent or null (one read, one unread) | No category text, plain title, no secondary time |
| Same timestamp | 3 rows sharing `createdAt`, ids `ntf_c`, `ntf_a`, `ntf_b` | Order follows the server (`ntf_c, ntf_b, ntf_a`) and survives read toggles |
| Multiple pages | ≥ 27 active rows total | "Next page" appears at 25; second page has no "Next page"; "First page" appears on page two |
| Partial archive | Select two rows, then remove one from the store before submitting (or submit from a second tab after archiving it in the first) | "… 1 requested notification did not come back…" and the unreturned id stays selected |
| Read/unread | Unread row in the Unread view; read row in the Read view | Row leaves the view, status announces, link to the moved-to view |
| Empty filters | Person with no notifications; person with only archived rows; Unread empty; Archived empty; category with none | Each empty message and its links |
| Server rejection | Open the inbox in two tabs; archive a row in tab A; in tab B press "Mark read" on the same row | `NOT_FOUND` alert, retry available, row untouched |
| Transport failure | DevTools → Network → Offline before pressing "Mark read" or "Archive N" | Transport alert, focus on alert, Retry works after going back online |
| Malformed address | `/app/inbox?state=starred`, `?category=spam`, `?cursor=bad`, `?cursor=300:` | Address note with link to the default view; list still renders |

## Checks for root

Desktop (1440 and 1512)
- Sidebar and breadcrumb unchanged; location bar meta shows the view label; title row, filter row and toolbar align with the 24px content padding.
- Toolbar sticks under the location bar while scrolling a 25-row page; rows scroll beneath it without bleed.
- Row density: 40px minimum, 14px title, 12.5px body, 12px meta; unread dot mint, read rows demoted; selected rows accent-soft.

390px and 320px
- No horizontal scrollbar on any view, including a 200-character title, a 1,500-character body, and the longest chip row.
- Filter chips wrap; Seg fits on one line at 320px.
- Row action sits on its own line under the title; checkboxes are 20px; buttons meet the shared small-screen minimums.
- Toolbar wraps: Select all, count, then Archive and Clear.

Keyboard
- Tab order: sidebar → breadcrumb → filter Seg → category chips → Select all → Archive → Clear → (alert Retry when present) → row checkbox → row title link when present → Mark read/unread → … → pager.
- Space toggles a checkbox without moving focus or announcing anything beyond the checkbox state; Select all toggles every visible row and shows indeterminate when partial.
- Enter on "Mark read" in the Unread view removes the row and moves focus to the status notice; the same in All keeps focus on the button, which now reads "Mark unread".
- Enter on "Archive N": rows leave, selection count returns to "None selected", focus lands on the status notice.
- Escape/Tab from the alert reaches Retry as the very next stop.

Focus and live regions
- Alert (`role="alert"`) receives focus on rejection and transport failure; status (`role="status"`) receives focus only when the acted-on rows left the view or after an archive.
- Repeating "Mark read" from another tab on an already-read row announces the same sentence with the same saved time.
- Pending labels ("Saving…", "Archiving…", "Retrying…") appear and the button is disabled while in flight; a double press does not send twice.
- Screen reader names: `Select: <title>`, `Select all N notifications on this page`, `Mark read: <title>`, `Archive N selected notifications`; unread rows are prefixed "Unread:" in the title.

Overflow and content
- Long category chip row, long titles and long bodies wrap; timestamps wrap onto the meta line rather than clip.
- Legacy rows show no category text and no link; `javascript:` or protocol-relative `targetUrl` values render as plain text.

Reload
- After each successful action, reload the same URL: rows, read state, archived state and view membership match what the notice said; the notice itself is gone.
- After a transport failure, reload: nothing changed unless the server had already saved, in which case the row reflects the saved state and a retry reports the same record.

Console and network
- No React key, hydration or a11y console errors on load, on filter navigation, on each action, on rejection and on transport failure.
- One POST per action; revalidation returns the RSC payload for the current URL; the Next page link is a GET with `state`, `category` and `cursor` preserved and no cursor on filter changes.

## Correction round 1 (Astra: retained-row focus)

Status: source frozen again; NOT built, typechecked, linted, tested or rendered by the author. Root's earlier bounded evidence (27 focused tests, typecheck, lint/format, production build, 320/390 overflow, partial archive selection, rejection and transport retry, empty-cursor links) predates this change and must be re-run.

**Defect reproduced by the critic.** `PendingButton` disables the focused submit while the request is pending, and Chrome moves focus to `BODY`. On a successful Mark read/unread in the All view the row stays, and the response effect only moved focus for removed rows or rejections, so focus was left on `BODY`. A successful Retry that keeps a row had the same result because the Retry form leaves the alert on success.

**File changed:** `apps/web/components/tanduna/InboxTriage.tsx` only. The helper, its test, the CSS module and the page are byte-identical to the previous freeze.

Exact source changes:

1. `react` import adds `useCallback` and `type RefCallback`.
2. New `rowActionNodes = useRef(new Map<string, HTMLButtonElement>())` and one stable `registerRowAction` callback ref (`useCallback<RefCallback<HTMLButtonElement>>`, empty deps). It reads the notification id from the node's `data-notification-id`, stores the node, and returns a React 19 ref cleanup that deletes the entry on unmount. No ref is read or written during render.
3. Row action `PendingButton` receives `buttonRef={registerRowAction}` and `notificationId={row.id}`. `PendingButton` gains the optional `buttonRef` and `notificationId` props and renders `ref` and `data-notification-id` on its `<button>`. The bulk Archive and Retry buttons pass neither, so they are not registered.
4. The response effect keeps its existing branches (first render and repeated responses ignored via `responseNumber`; rejection or nothing-archived focuses the alert) and adds: for `read-saved` with `outcome.rowRemains`, look up `rowActionNodes.get(state.saved.id)`. If the node is connected and `focusWasLost` is true, `focusWhenEnabled(node)`; if the node is connected but the person has already moved focus elsewhere, leave it. Every other success path, including the node not being on this page and every archive outcome (rows removed or retained in the Archived view, where the bulk control disables itself as selection clears), focuses the status notice.
5. Two module-level helpers: `focusWasLost(target, alert)` returns true when `document.activeElement` is null, the body, the target itself, or inside the alert (the Retry form that disappears on success). `focusWhenEnabled(node, attempts = 8)` focuses the node if it is enabled, otherwise waits a frame with `requestAnimationFrame` and retries up to eight times, since a disabled element cannot take focus. The response and the end of the form's pending state are expected to commit together, so the first attempt should normally succeed; the retry is a guard, not the design.
6. Component doc comment updated to state the three focus destinations.

Unchanged by design: pending duplicate prevention (the submit is still disabled while in flight), error focus to the alert with Retry as the next Tab stop, partial archive selection reconciliation, row-removal focus to the status notice, and ordinary checkbox navigation (the effect runs only when `responseNumber` changes).

**Browser check to reproduce and verify (Chrome, keyboard only).**

1. Sign in with a person who has at least three active notifications, one unread. Open `/app/inbox` (All view).
2. Tab to the unread row's "Mark read" button and press Enter. Before the fix: after the status notice appears, `document.activeElement` is `BODY`. After the fix: focus is on the same row's button, now labelled "Mark unread", with the focus ring visible; the polite status announces "Marked read: …". Press Enter again: the row returns to unread and focus stays on that button, now "Mark read".
3. Repeat in the Read view on a read row with "Mark unread": the row leaves the view and focus moves to the status notice (unchanged behaviour). In the Unread view, "Mark read" also moves focus to the status notice.
4. Retry that keeps a row: in the All view, DevTools → Network → Offline, press Enter on a row's "Mark read"; the alert takes focus. Go online, Tab once to "Retry: mark read", press Enter. Expected: the alert empties, the status notice announces, and focus is on that row's action button, not `BODY`.
5. Focus already moved: press Enter on "Mark read" in the All view and immediately Tab to a checkbox while "Saving…" shows. Expected: after the response, focus stays on the checkbox; the status still announces.
6. Archive in the Archived view: select one archived row, Tab to "Archive 1", press Enter. Expected: selection clears, the button disables, and focus moves to the status notice ("Already archived: …") rather than `BODY`.
7. Confirm no focus movement on initial load, on filter navigation, or while toggling checkboxes; confirm `document.activeElement` in the console after each step above.
8. Re-run the focused test, typecheck, lint/format and the production build; the helper and test did not change, so the same 27 tests apply.
