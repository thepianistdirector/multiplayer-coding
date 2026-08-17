# Auditor 20 — Route/API inventory + fake-vs-real

**Area:** Route/API inventory + fake-vs-real  
**Overall:** Every section 28 route has a `page.tsx`. None 404. That is not a complete product. About **50 of 81** pages are title-only or deceptive shells. All **16** section 38.2 HTTP paths are missing at spec URLs. The completion docs treat this inventory as shipped.

Source of the theater: `scripts/write-remaining-pages.mjs` generated most remaining pages as headings plus unused queries. A later pass wired a minority of core flows.

No `TODO` / `FIXME` / “coming soon” / lorem / disabled buttons / fake charts in app code. The fakes are empty screens and copy that claims persistence.

## Classification

- **REAL_WIRED** — loads server data and/or a mutation that writes the file-backed store
- **SHELL** — page exists; little/no displayed data, static copy, or unused queries
- **DEAD** — linked route 404s (none)
- **MISSING** — no page (none)

**Counts:** 81 pages exist. **~31 REAL_WIRED** (many thin vs §29). **~50 SHELL**. **0 DEAD. 0 MISSING.**

## 28.1 Public marketing and discovery

| Route | Class | Evidence |
| --- | --- | --- |
| `/` | REAL_WIRED (thin) | `searchProjects(null).slice(0,4)`. Missing §29.1 |
| `/explore` | REAL_WIRED (thin) | Live list + first jam banner. No chips/filters/sort/cursor |
| `/search` | REAL_WIRED (thin) | Projects only. Unlinked |
| `/projects/[projectSlug]` | REAL_WIRED | `getPublicProject` + `joinCommunity` |
| `/projects/.../releases/[releaseId]` | REAL_WIRED (thin) | Title/body only. No 404 |
| `/jams` | REAL_WIRED | Lists `app.db.jams` |
| `/jams/[jamSlug]` | REAL_WIRED | Tracks + `registerJamTeam` |
| `/jams/[jamSlug]/submissions` | REAL_WIRED (thin) | `jamGallery` read. No submit UI |
| `/u/[username]` | REAL_WIRED (thin) | Name + owned public projects |
| `/pricing` | SHELL | Hard-coded 3-plan array |
| `/security` | SHELL | One paragraph |
| `/auth/sign-in` | REAL_WIRED | POST `/api/v1/auth/sign-in` |
| `/auth/callback` | SHELL | Explicit OAuth placeholder |
| `/onboarding` | SHELL | Static welcome |

## 28.2 Authenticated home

| Route | Class |
| --- | --- |
| `/app` | REAL_WIRED — memberships + inbox slice |
| `/app/inbox` | REAL_WIRED — unlinked, no mark-read |
| `/app/projects/new` | REAL_WIRED |
| `/app/organizations/new` | REAL_WIRED — unlinked |
| `/app/runners` | REAL_WIRED + FAKE_PAIR — `publicKey: 'pk-'+user.id` |
| `/app/settings/profile` | SHELL — false persistence copy |
| `/app/settings/account` | SHELL |
| `/app/settings/sessions` | SHELL — does not list `db.sessions` |
| `/app/settings/notifications` | SHELL |
| `/app/settings/billing` | SHELL — ignores `?mockCheckout=` |
| `/app/settings/appearance` | SHELL |

## 28.3 Project workspace

| Route | Class |
| --- | --- |
| `/p/[projectSlug]` | REAL_WIRED (thin) — counts only |
| `.../channels/[channelId]` | REAL_WIRED (thin vs §29.4) — `postMessage` works |
| `.../threads/[threadId]` | SHELL — renders `threadId` string |
| `.../proposals` / `new` / `[id]` | REAL_WIRED — vote/decide/create task. Resource panel static |
| `.../tasks` / `[taskId]` | REAL_WIRED — pledge + accept. No revision-edit UI |
| `.../builds` / `[buildSlotId]` | REAL_WIRED |
| `.../runs/[runId]` | REAL_WIRED — simulated start. Diff/preview static sentences |
| `.../agents` | SHELL — “Data is live from the project store.” Unused queries |
| `.../runners` | SHELL — same. Does not list `db.runners` |
| `.../repositories` | SHELL |
| `.../pulls` | REAL_WIRED — local PRs |
| `.../pulls/[repositoryId]/[pullNumber]` | REAL_WIRED + FAKE_REVIEW — local `pr.state` only |
| `.../previews` | SHELL |
| `.../releases` | SHELL — does **not** list `db.releases` |
| `.../resources` | SHELL |
| `.../treasury` | SHELL — one balance number |
| `.../members` | SHELL — roles only, no names |
| `.../audit` | SHELL — never reads `db.audit` |
| `.../settings/*` (8 pages) | SHELL — title + slug |

## 28.4 Organization workspace

| Route | Class |
| --- | --- |
| `/o/[orgSlug]` | REAL_WIRED (thin) — unlinked from home |
| `/projects` | REAL_WIRED (thin) — no links into `/p` |
| `/members` | REAL_WIRED (thin) — raw IDs |
| `/runners` `/treasury` `/billing` `/policies` `/audit` `/settings` | SHELL |

## 28.5 Build Jam management

| Route | Class |
| --- | --- |
| `/app/jams/new` | REAL_WIRED + AUTH_NOOP — any signed-in user |
| `/manage/jams/[jamSlug]` and nested (7) | SHELL |

## 28.6 Platform admin

All nine: admin cookie check + heading. `/admin`, moderation, projects, users, jams, billing, jobs, feature-flags, health. Health does not call `/api/v1/health`.

## Undiscoverable (exist, no href in `apps/web`)

`/search`, `/onboarding`, `/app/inbox`, `/app/runners`, `/app/settings/*`, `/app/organizations/new`, `/app/jams/new`, `/admin/*`, `/manage/*`, `/o/*`, `/u/[username]`. `EmptyState` unused.

## API table (section 38.2)

Next.js has only four routes: auth sign-in, health, GitHub webhook, billing webhook.

Edge implements a **different** `/v1/*` surface and does not share the web file store.

| Spec endpoint | Class | Actual |
| --- | --- | --- |
| `POST /api/v1/runner/pairing-codes` | MISSING | Edge `POST /v1/pair/start` |
| `POST /api/v1/runner/pair` | MISSING | Edge `POST /v1/pair/complete` |
| `POST /api/v1/runner/heartbeat` | MISSING | Edge `POST /v1/runners/:id/heartbeat` |
| `GET /api/v1/runner/leases` | MISSING | Edge `POST /v1/leases` + heartbeat piggyback |
| `POST /api/v1/runner/leases/:id/claim` | MISSING | Edge `POST /v1/leases/:id/claim` |
| `POST /api/v1/runner/leases/:id/reject` | MISSING | Nowhere |
| `POST /api/v1/runs/:id/events/batch` | MISSING | Edge `POST /v1/runs/:id/events` |
| `POST /api/v1/runs/:id/checkpoints` | MISSING | Domain only |
| `POST /api/v1/runs/:id/artifacts/presign` | MISSING | `signedUrl` advertises `/api/v1/objects/:key` — missing |
| `POST /api/v1/runs/:id/complete` | MISSING | UI `completeSimulatedRun` |
| `POST /api/v1/runs/:id/fail` | MISSING | — |
| `POST /api/v1/runs/:id/cancel-ack` | MISSING | Edge cancel request, not ack |
| `GET /api/v1/runs/:id/manifest` | MISSING | File DB only |
| `GET /api/v1/config/runner-min-version` | MISSING | Documented, no handler |
| `POST /api/webhooks/github` | MISSING | `POST /api/v1/github/webhook` — verify only |
| `POST /api/webhooks/lemonsqueezy` | MISSING | `POST /api/v1/billing/webhook` — REAL_WIRED at wrong path |

Extra: `POST /api/v1/auth/sign-in` REAL_WIRED; `GET /api/v1/health` REAL_WIRED; OpenAPI / `packages/contracts` MISSING.

## FAKE_OR_STUB findings

### Deceptive copy

- “Data is live from the project store” while queried rows unused: agents, runners, repositories, previews, releases, resources, treasury, members, audit (`apps/web/app/p/[projectSlug]/*/page.tsx`).
- “Settings persist through the real user record…” — no form: all six `/app/settings/*`.
- Explicit OAuth placeholder: `auth/callback/page.tsx`.
- Generator: `scripts/write-remaining-pages.mjs`.

### Static / no-op core paths

- Pricing catalog static, not `PLAN_DEFINITIONS`.
- `createJam` auth empty `if`.
- Fake runner public key.
- Thread page is the id string.
- GitHub webhook verify, no persist.
- PR Approve does not call `adapters.github`.
- Checkout URL points at billing settings shell.
- Object download URL has no route.
- Build Room diff/preview sentences.
- PR tabs conversation/commits/checks/files are copy.
- Simulated run can complete without a lease token.
- CLI: only `--simulate` implemented.

### Domain methods with no UI

`followProject`, `inviteToProject`, `requestBuilder`, `sponsorBuilder`, `applyCapacityPass`, `createCheckout`, `creditTreasury`, `addJamTrack`, `submitJam`, `scoreSubmission` — implemented on `MultiplayerApp`, used in tests/seed, **zero web callers**.

## Top 10 false-completion risks

1. Docs claim the inventory is shipped (`completion-report.md`, `implementation-status.md` Phases 2–9).
2. “Data is live from the project store.”
3. Settings persistence lie. Billing checkout lands on a shell.
4. Admin + jam-manage URL tree.
5. Two disconnected runner stacks.
6. GitHub “source of truth” is local state.
7. Channel / Build Room / PR tabs look like product chrome.
8. Landing + Explore look like a network.
9. Billing/treasury look monetized.
10. Jam lifecycle claimed end-to-end.

## Gaps for plan

1. Stop treating page existence as completion. Reclassify ~50 SHELL routes.
2. Delete or replace generator copy until a form writes the store.
3. Implement section 38.2 on one control plane (or officially change the spec and wire CLI + web to the same store).
4. Unify pairing. Replace `pk-'+user.id`.
5. Webhooks at spec paths with side effects. PR review must confirm via GitHub/mock.
6. Settings + billing that mutate. Checkout from `PLAN_DEFINITIONS`.
7. Project ops the sidebar already advertises: agents, runners, repos, releases, resources, treasury ledger, members (names, invite, grant/sponsor), audit log.
8. Jam manage + public submit/judge. Gate `/app/jams/new`.
9. Admin consoles with data. Health that reads `/api/v1/health`.
10. §29 critical UX, not more routes.
11. Discoverability + auth gates for `/app`, `/admin`, `/manage`, `/o`. Generate OpenAPI.
12. Rewrite completion artifacts. Treat them as the primary false-completion vector until the tables above are REAL_WIRED.
