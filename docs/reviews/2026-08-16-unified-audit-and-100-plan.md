# MULTIPLAYER — Auditoría unificada y plan de cierre a 100%

**Fecha:** 2026-08-16  
**Autoridad de producto:** `MULTIPLAYER_COMPREHENSIVE_CODEX_BUILD_PROMPT.md` (secciones 0–49)  
**Fuentes fusionadas:**

- [Fable 5](./2026-08-16-architect-review-fable-5.md) — ~18–22%
- [GPT 5.6 Sol](./2026-08-16-architect-review-gpt-56-sol.md) — 24%

**Regla de fusión:** si un auditor marca un ítem peor que el otro, gana el peor. Un unit test en memoria no cuenta como aceptación. Una ruta que compila no cuenta como pantalla. Un adapter `live` que no llama al proveedor es `FAKE`.

**Destino de este plan:** 100% del master plan v1 (94 requisitos, fases 0–10, escenarios A–G como producto, Definition of Done §48). Recortar alcance **no** es el destino. Recortar **secuencia** sí: primero un slice confiable, después el resto, sin teatro.

---

## 0. Veredicto unificado

| Métrica | Valor |
|---|---|
| Completitud honesta | **~20%** (rango 18–24) |
| Aseguramiento | **REVISE AND RESUBMIT.** No desplegar. No presentar como v1. |
| Qué es hoy | Prototipo file-backed: dominio + crates Rust reales, demo teatral encima |
| Qué no es | App multi-tenant Supabase, Auth real, GitHub App, runner integrado, UI de producto |

Tres islas desconectadas: web (`MultiplayerApp` + `.data/app.json`), edge Durable Objects, runner Rust. ~65 rutas web; ~45 generadas por `scripts/write-remaining-pages.mjs` y varias **sin autorización**. `docs/implementation-status.md` y `docs/completion-report.md` son materialmente falsos.

### Taxonomy de claims (Sol, adoptada)

Un ítem solo puede marcarse `[x]` cuando alcanza el nivel exigido. Niveles, de menor a mayor:

1. `implemented` — código existe y typecheckea
2. `integrated` — conectado a otro sistema real (no in-process fake)
3. `persisted` — Postgres/RLS o store durable correcto
4. `security-tested` — tests negativos de authz/RLS/crypto
5. `E2E-tested` — browser → API → DB → (edge/runner) ejercitado
6. `production-proven` — live adapter + runbook verificado

El master plan §48 exige el nivel 5 para aceptación y el 6 para release.

---

## 1. Decisiones de fusión (conflictos resueltos)

| Conflicto | Fable | Sol | Decisión unificada |
|---|---|---|---|
| % | 18–22 | 24 | **~20%** para planning |
| Escenario A | PARTIAL | FAIL | **FAIL** como producto. Vara: browser→DB→edge→runner→draft PR |
| Escenario F | PARTIAL | FAIL | **FAIL** como producto. Sequenciar *después* del slice, no recortar del 100% |
| `MultiplayerApp` | Portar 1:1 a Postgres | Extraer modular monolith | **Ahora:** portar métodos como contrato. **Después del slice:** extraer módulos `identity/projects/work/execution/integrations/billing/trust` |
| Riesgo #1 | IDOR UI generada | Edge fail-open | **Ambos P0.** Ni uno espera al otro |
| UI nueva | Congelar hasta `packages/ui`+i18n | Reducir a 7 superficies profundas | **Congelar UI nueva** hasta tokens+i18n+6 pantallas canónicas. El resto del inventario §28 se construye en olas 6–8, no se abandona |
| Jams / billing UI / admin | Recortar a v1.1 | Congelar hasta tenancy+execution | **Congelar, no borrar del 100%.** Olas 7 y 9 |
| File-store | Matar, ir a Postgres | Runtime Postgres-only | **Postgres es la única autoridad de producto.** JSON solo fixture de unit test, no concurrente |
| Reputation score | Ausente | Borrar `computeReputation` | **Borrar el score lineal.** Reputación = grafo de evidencia (§24) en ola 8 |

---

## 2. Qué no tocar

Construir alrededor. No reescribir.

- `packages/domain`: visibilidad, capabilities, entitlements aditivos, state machines §39, lease hash + timing-safe, invalidación de pledge por revisión
- TypeScript `strict` / `noUncheckedIndexedAccess` / `exactOptionalPropertyTypes`
- `crates/runner-core`, `sandbox`, crypto Ed25519, canonicalización, replay, kill/timeout, deny-by-default
- Pairing del edge: hash, TTL, single-use, rate limit (`apps/edge/src/pairing.ts`, `crypto.ts`)
- `PLAN_DEFINITIONS` + `resolveEffectiveEntitlements` (migrar a datos sin perder pureza)
- Tokens §27.3, geometría de rails, dark/light
- Formato de tests A–G (re-apuntar a Postgres + UI; dejar de llamarlos aceptación)
- ADRs 0001–0009
- Out-of-scope §9: no Git nativo, no auto-merge/deploy, no equity/withdrawal, no managed compute, joining free, local-first (cero credenciales de modelo en el host)

---

## 3. Apuestas fuertes (obligatorias)

1. Borrar `scripts/write-remaining-pages.mjs` y las ~45 páginas teatrales. Reintroducir solo slices terminados.
2. Matar el runtime file-backed del producto. `PERSISTENCE_MODE=file` solo test.
3. Único runner = binario Rust. Borrar `apps/runner-cli` TS y `executeSimulatedRun` / `simulate_completion` como path de producto.
4. Edge control plane **fail-closed**. No parches locales.
5. `packages/contracts` (JSON Schema/Zod/OpenAPI) como única fuente de Pledge/Manifest/Lease/EventEnvelope. Generar TS y Rust. Breaking change autorizado.
6. Modos `live` que no son live → `unsupported`. Production fail-closed (`assertProductionConfig` en boot).
7. Release gates no negociables: cero `continue-on-error` en Rust/DB/security/audit.
8. Primer commit git con esta matriz como contrato.
9. ADR-0010: destino = master plan 100%; secuencia = slice A+B+C+D+G antes de amplitud (Jams/admin/billing UI).
10. Claims: prohibido `[x]` sin test citado del nivel exigido.

---

## 4. Matriz unificada master plan §0–49

Leyenda: DONE / PARTIAL / MISSING / FAKE / DIVERGED / FAIL. Estado = peor de los dos.

| § | Área | Estado | Gap que cierra el 100% |
|---|---|---|---|
| 0 | DoD / honestidad | FAKE | Reescribir status; gates reales |
| 1 | Definición / naming | PARTIAL | Branding en email, runner desktop, templates |
| 2.2 | Joining free | PARTIAL | UI sponsored/upgrade |
| 2.3 | Local-first creds | PARTIAL | E2E: runner nunca sube secretos |
| 2.4 | Approval-native | FAKE | Ed25519 + manifest firmado + lease integrado |
| 2.5 | GitHub SoT | PARTIAL | App, sync, reviews confirmadas |
| 2.6 | No auto-merge/deploy | DONE | Conservar |
| 2.7 | No investment | DONE | Ledger derivado; regex → tipo explícito |
| 2.8 | Accepted outcomes | MISSING | Reputación por evidencia |
| 3 | PUBLIC/UNLISTED/PRIVATE | PARTIAL | RLS + cero fugas UI + UNLISTED usable |
| 4 | Project kinds / términos | FAKE | SPDX elegido; CLA; acknowledgement comercial |
| 5 | Roles / caps | PARTIAL | Toda mutación + toda lectura + RLS |
| 6 | Entitlements | PARTIAL | Quotas aplicadas; meters; planes en DB |
| 7 | Flujos core | FAKE | A–G como producto |
| 8 | V1 scope | PARTIAL | Inventario §28 real, no headings |
| 9 | Out of scope | DONE | Conservar |
| 10 | Arquitectura | DIVERGED | Postgres + edge fino + runner Rust |
| 11 | Monorepo | PARTIAL | `contracts`, `db`, eslint/tsconfig packages, test-utils |
| 12 | Web baseline | DIVERGED | Zod, RHF, Query, Virtual, editor, diff, next-intl |
| 13 | DB + RLS | FAIL | ~80 tablas, policies, tests de matriz |
| 14 | Search / trending | MISSING | FTS multi-entidad + score auditable |
| 15 | Realtime | FAKE | Chat + Build Room con backfill |
| 16 | Jobs / outbox | MISSING | Outbox + drainer + dead-letter |
| 17 | Object storage | DIVERGED | R2 signed URLs, quota, MIME, checksum, quarantine |
| 18 | Auth | DIVERGED | OAuth, magic link, onboarding, revoke, reauth, delete/export |
| 19 | GitHub App | FAKE | Installations, webhooks con efecto, reconcile |
| 20 | Local runner | PARTIAL | WSS daemon, keychain, worktree, TLS, desktop |
| 21 | Pledge / lease | DIVERGED | Un protocolo; auto-start real |
| 22 | Seguridad | FAIL | Threat model con control+test+owner |
| 23 | Billing / Treasury | FAKE | LS live, idempotencia, cancel revoca, ledger derivado |
| 24 | Reputación | FAKE | Borrar score; proyectar evidencia |
| 25 | Moderación | MISSING | Report/block/mute/ban/queue/freeze + REQUEST_TO_BUILD |
| 26 | Notificaciones | PARTIAL | Filtros, prefs, digest, email |
| 27 | Dirección visual | PARTIAL | Densidad, motif, estados §27.5 |
| 28 | Rutas | FAKE | Cada ruta = pantalla spec §29 |
| 29 | UX por pantalla | FAKE | 19 pantallas al spec |
| 30 | Image Gen | PARTIAL | 8 canónicas + mobile + runner + hero + loop QA |
| 31 | Componentes | MISSING | 60+ familias / mínimo 15 + Storybook |
| 32 | Performance | MISSING | Budgets, virtualización, evidencia |
| 33 | Cost | PARTIAL | Meters, retention, rate limits |
| 34 | A11y | MISSING | WCAG 2.2 AA + axe + keyboard |
| 35 | i18n EN+ES | FAKE | next-intl, todas las strings v1 |
| 36 | Observabilidad | MISSING | Logs JSON, traceId, Sentry/OTel, metrics |
| 37 | Email copy | MISSING | Templates §37 + Resend |
| 38 | API | PARTIAL | OpenAPI, `/api/v1/runner/*`, idempotency, errores |
| 39 | State machines | PARTIAL | Transacciones + evidencia; writes solo por máquina |
| 40 | Seed | PARTIAL | Profundidad §40 por proyecto + assets |
| 41 | Testing | PARTIAL | DB/RLS/E2E/a11y/visual/load/protocol |
| 42 | CI/CD | FAIL | Gates §42, Rust blocking, audit, CodeQL |
| 43 | Env | PARTIAL | Production fail-closed; modos honestos |
| 44 | Local dev | FAIL | `pnpm dev` one-command; SQL real |
| 45 | Docs | PARTIAL | Documentar lo construido; status honesto |
| 46 | Fases 0–10 | DIVERGED | Cada fase cumple su success criteria |
| 47 | A–G | FAIL | E2E de producto |
| 48 | DoD | FAIL | Product/UI/Architecture/Quality/Docs |
| 49 | Judgment | PARTIAL | Privacidad/autorización primero, siempre |

---

## 5. Requisitos AUTH-01 … OPS-04 (94, no 88)

Estado unificado = peor veredicto. `Ola` = dónde se cierra.

| ID | Estado | Ola | Cierre |
|---|---|---|---|
| AUTH-01 | MISSING | 2 | GitHub OAuth (Supabase Auth) |
| AUTH-02 | MISSING | 2 | Magic link |
| AUTH-03 | PARTIAL | 0 | Demo local con hash real (scrypt/argon2), no `local:`+plaintext |
| AUTH-04 | MISSING | 2 | Onboarding + `reserved-usernames.ts` |
| AUTH-05 | PARTIAL | 2 | Lista dispositivos + revocación |
| AUTH-06 | MISSING | 2 | Reauth en ops sensibles |
| AUTH-07 | MISSING | 8 | Delete/export scaffolding |
| AUTH-08 | MISSING | 2 | Callback real; redirect allowlist; OAuth ≠ GitHub App |
| PROF-01 | FAKE | 6 | Avatar, bio, skills, links, appearance/timezone |
| PROF-02 | FAKE | 6 | `/u/[username]` con GitHub verificado + evidencia |
| PROF-03 | MISSING | 7 | Badges privados con consentimiento |
| PROF-04 | MISSING | 8 | Block/mute |
| PROJ-01 | PARTIAL | 2 | Create persistido + validación Zod |
| PROJ-02 | PARTIAL | 2+7 | Discoverability + UNLISTED invite/link |
| PROJ-03 | FAIL | 0+1 | Anónimo → 404 genérico; OG/search/autocomplete sin leak |
| PROJ-04 | PARTIAL | 1 | 3 proyectos, transaccional |
| PROJ-05 | PARTIAL | 2 | Join social libre persistido |
| PROJ-06 | PARTIAL | 5+7 | Builder gated + sponsor org |
| PROJ-07 | FAIL | 3 | SPDX obligatorio antes de contribución externa |
| PROJ-08 | MISSING | 7 | Acknowledgement comercial |
| PROJ-09 | DONE | — | Conservar mapa; usarlo en RLS |
| PROJ-10 | FAIL | 0+1 | Caps en toda mutación y lectura |
| ORG-01 | PARTIAL | 7 | Org dueña de billing, policies, repos, runners, treasury |
| ORG-02 | PARTIAL | 7 | Asignar todos los roles org, no solo OWNER |
| ORG-03 | PARTIAL | 7 | Invitees sin pagar, persistido |
| ORG-04 | FAIL | 0+1 | Billing admin sin `channel.read`; RLS |
| DISC-01 | PARTIAL | 6 | 11 secciones §29.1; headline `Build wild things together.` |
| DISC-02 | PARTIAL | 6 | Filtros, sort, needs, cursor, activity rail |
| DISC-03 | MISSING | 6 | FTS proyectos/perfiles/needs/tasks/proposals/releases/jams |
| DISC-04 | MISSING | 6 | Conectar `trending.ts` + eventos auditables |
| DISC-05 | PARTIAL | 6 | Overview/release/profile/pricing/security al spec |
| CHAT-01 | PARTIAL | 6 | ⌘K, ⌘P, collapse, context rail contextual |
| CHAT-02 | MISSING | 6 | Threads, reactions, mentions, attachments, presence, typing, authorType |
| CHAT-03 | PARTIAL | 6 | Client nonce, tombstone, edit history, markdown sanitizado, keyset |
| CHAT-04 | FAIL | 0+1 | Imposible suscribirse sin RLS |
| CHAT-05 | MISSING | 6 | Bottom nav, sheets, fullscreen |
| PROP-01 | FAKE | 3 | 4 dimensiones accionables, no copy |
| PROP-02 | DONE | — | Conservar |
| PROP-03 | PARTIAL | 3 | `proposal_revisions`; voto/decisión con hash exacto |
| TASK-01 | PARTIAL | 3 | Deps, labels, assignments, list/board |
| TASK-02 | PARTIAL | 1+3 | Invalidación en transacción + fila inmutable |
| TASK-03 | FAKE | 4 | DONE solo con evidencia GitHub o razón autorizada |
| SLOT-01 | DONE | — | Conservar |
| SLOT-02 | PARTIAL | 1+5 | 5/6 en transacción + UI meter |
| SLOT-03 | FAIL | 1 | Quota + activate en una transacción |
| RUNR-01 | DIVERGED | 4 | Pairing web→edge; keychain OS |
| RUNR-02 | PARTIAL | 7 | Project Runner org daemon |
| RUNR-03 | PARTIAL | 4 | Capability report al web, sin secretos |
| RUNR-04 | PARTIAL | 4 | Policy conservadora enforced en lease |
| PLED-01 | FAKE | 0+4 | Firma Ed25519 verificada vs publicKey registrada |
| PLED-02 | PARTIAL | 4 | Audit + manifest firmado plataforma + lease al DO |
| PLED-03 | FAKE | 4 | `canAutoStart` call-site real |
| EXEC-01 | PARTIAL | 4 | Lease opaco durable, runner-bound |
| EXEC-02 | PARTIAL | 4 | Replay/mismatch en endpoint integrado |
| EXEC-03 | FAKE | 4 | Stream normalizado; sin hidden reasoning |
| EXEC-04 | PARTIAL | 4+4b | Provider limit Codex→gateway→Build Room |
| EXEC-05 | FAKE | 4b | Tests, branch, draft PR reales (git/gh) |
| EXEC-06 | PARTIAL | 4 | Simulado **vía binario Rust**, no server action |
| GHUB-01 | MISSING | 4b | GitHub App + installations |
| GHUB-02 | PARTIAL | 0+4b | Delivery IDs + idempotencia + side effects |
| GHUB-03 | MISSING | 4b | git/gh local; token nunca al host |
| GHUB-04 | MISSING | 7 | Installation token efímero in-memory |
| GHUB-05 | FAIL | 4b | Review pending hasta confirmación GitHub/mock |
| GHUB-06 | PARTIAL | 4 | Fixtures install/repos/webhook |
| GHUB-07 | DONE | — | Conservar |
| BILL-01 | PARTIAL | 5 | Firma alineada al plan; planes en DB |
| BILL-02 | PARTIAL | 5 | Attachments/retención/flags |
| BILL-03 | PARTIAL | 5 | Downgrade + grace + resolution UI |
| BILL-04 | FAKE | 5 | LS live: portal, cancel, failed payment, reconcile |
| BILL-05 | PARTIAL | 5 | Mock lifecycle completo |
| TRES-01 | PARTIAL | 5 | Append-only; balance derivado |
| TRES-02 | DONE | 5 | Tipo explícito, no solo regex |
| TRES-03 | FAIL | 0+5 | `treasury.manage` + reason + audit |
| JAM-01 | FAKE | 9 | Create autorizado + campos §29.17 |
| JAM-02 | PARTIAL | 9 | Teams/workflow completo |
| JAM-03 | MISSING | 9 | Submission → release/demo/repo/activity |
| JAM-04 | FAKE | 9 | Jueces + rúbrica estructurada |
| JAM-05 | PARTIAL | 9 | Expiry grants + prize fuera de Treasury |
| NOTF-01 | PARTIAL | 8 | Filtros por categoría §26 |
| NOTF-02 | MISSING | 8 | Prefs, mute, digest, archive |
| NOTF-03 | MISSING | 8 | Email templates; sin contenido privado no opt-in |
| REPU-01 | FAKE | 8 | Evidencia; anti-gaming; sin score global |
| MODR-01 | MISSING | 8 | Report, block, mute, ban, slow mode |
| MODR-02 | MISSING | 3 | Default `REQUEST_TO_BUILD` |
| MODR-03 | MISSING | 8 | Queue, freeze, tombstone, audit |
| SEC-01 | FAIL | 1 | RLS toda tabla tenant + matrix CI |
| SEC-02 | FAIL | 0+8 | HMAC+idempotencia+rate+CSP+sanitize+redaction |
| I18N-01 | FAKE | 6 | EN+ES todas las strings; timezone |
| ACCS-01 | MISSING | 8 | axe + keyboard docs |
| PERF-01 | MISSING | 8 | Budgets + virtualización + medida |
| OPS-01 | FAIL | 0 | `pnpm install && dev:services && db:reset && seed && dev` |
| OPS-02 | FAIL | 4 | `pnpm runner:dev` + `cargo run -p runner-cli -- pair` integrados |
| OPS-03 | PARTIAL | 6+9 | Seed §40 profundo + assets |
| OPS-04 | PARTIAL | 8 | Runbooks verificados contra infra real |

---

## 6. Escenarios A–G (vara de producto)

| Esc | Unit (hoy) | Producto unificado | Criterio 100% |
|---|---|---|---|
| A | PASS memoria | **FAIL** | Browser: join → builder → pledge firmado → accept → Rust sim runner vía edge → eventos WS → draft PR mock → review confirmada → DONE + evidencia |
| B | PASS dominio | **PARTIAL** | Igual que A + `updateTask` transaccional invalida pledge/lease; claim falla; UI; race runner cubierta |
| C | PASS arrays | **FAIL** | Aster invisible en search, OG, autocomplete, `/o/*`, chat, PR, billing, analytics. Invitee entra sin pagar |
| D | PASS dominio | **PARTIAL** | Límites 3/3/5 con UI de resolución; 4º bloqueado bajo concurrencia; Capacity Pass; cancel revoca; joins sociales libres |
| E | PASS libs | **PARTIAL** | Codex real o fixture JSONL → `BLOCKED_PROVIDER_LIMIT` + checkpoint en Build Room; no bypass |
| F | PASS arrays | **FAIL** | Jam autorizado, tracks, team, grant temporal, submission con evidencia, jueces+rúbrica, gallery, expiry sin borrar |
| G | PASS silos | **FAIL** | RLS matrix, forged webhook, lease replay, IDOR anónimo 404, attachments policy, sandbox enforced, edge fail-closed |

---

## 7. Inventario de seguridad unificado

Cerrar **todos** en ola 0–1 salvo S12/edge (ola 0) y sandbox OS (ola 4b).

| ID | Hallazgo | Fuente | Sev | Cierre |
|---|---|---|---|---|
| S1 | `/o/[orgSlug]/*` filtra Aster a anónimos | Fable | Crítica | `getOrganization` + 404; test anónimo |
| S2 | Chat por `channelId` sin membership | Fable | Crítica | `requireView` / `getScoped*` |
| S3 | Proposal/build/PR/release/thread sin check | Fable | Alta | Igual |
| S4 | Passwords `local:`+plaintext en JSON | Fable | Alta | scrypt/argon2; nunca en file de producto |
| S5 | Pledge sin verify; `pk-`+userId | Ambos | Alta | Ed25519 vs key registrada |
| S6 | Oráculo `PRIVATE_PROJECT` vs `NOT_FOUND` | Fable | Media | Mapear a NOT_FOUND en borde |
| S7 | `creditTreasury` / `scoreSubmission` / `createJam` / `addJamTrack` / `applyPlan` sin cap | Ambos | Alta | `requireCap` + tests negativos |
| S8 | Sin rate limit sign-in | Fable | Media | Throttle IP/email |
| S9 | Billing replay duplica grants; cancel no revoca | Ambos | Alta | Delivery unique + expire `bill_*` |
| S10 | Cookie sin secure/maxAge/CSRF | Fable | Media | Cookie firme + origin check |
| S11 | Sin CSP / security headers | Ambos | Media | `next.config` headers |
| S12 | WS/DO sin auth; CORS `*`; Authorization opcional; `/v1/leases` público; pair `ownerId` arbitrario | Sol+Fable | Crítica | Fail-closed bearer/JWT; CORS scoped |
| S13 | PairingHub ≠ RunnerGateway stores | Sol | Alta | Un store / reconstruct indexes |
| S14 | Seed de signing en `wrangler.toml` | Sol | Alta | Fail si production default |
| S15 | Next 15.5.2 RCE + 60 vulns (2 crit, 27 high) | Sol | Crítica | Patch + audit gate |
| S16 | `createGitHubAdapter({mode:'live'})` y billing/R2 no son live | Sol | Alta | `unsupported` + fail production |
| S17 | GitHub webhook HMAC sin efecto ni delivery ID | Ambos | Alta | Persist + reconcile |
| S18 | Review local marca DONE | Ambos | Alta | Pending hasta confirmación |
| S19 | Sandbox = validador, no enforcement | Sol | Alta | OS/container en 4b |
| S20 | Identidad runner en disco | Ambos | Media | Keychain/DPAPI/libsecret |
| S21 | HTTP plano sin TLS en CLI | Fable | Alta | reqwest + TLS salvo `--insecure-dev` |
| S22 | `assertProductionConfig` sin call-site | Ambos | Alta | Boot hook |
| S23 | `app.db` público / lecturas directas | Ambos | Alta | Quitar acceso; solo commands/queries |
| S24 | Ledger balance mutable | Ambos | Media | Derivado + constraint |
| S25 | Billing `custom_data` sin mapear `variant_id` | Sol | Alta | Map server-side |
| S26 | RLS enabled sin policies = deny-all futuro | Ambos | Alta | Policies + tests antes de conectar |

---

## 8. Hallazgos de calidad / UI (aplicados)

### Código — eliminar o consolidar

- Borrar generador y stubs (Fable §8.1, Sol §8.2)
- Borrar `apps/runner-cli` TS y executor TS (ambos)
- Borrar packages-cáscara hasta API real: `auth`, `notifications`, `observability` vacíos — o llenarlos en su ola, no dejar 1–13 líneas (Fable R5.5, Sol §8.4)
- Consolidar sesión en `requireActor()`; matar el copy-paste de cookies (Fable §8.2)
- Conectar o borrar dead code: `trending.ts`, `reserved-usernames.ts`, `canAutoStart`, quotas, `assertPledgeHashMatches`, `publicSafeProjectProjection`, `assertProductionConfig`, `PLATFORM_SIGNING_KEY` (conectar: ola correspondiente)
- Borrar `computeReputation` lineal (Sol)
- Unificar 3 protocolos (Sol P0-6, Fable R5.3)
- `advanceTaskTo(status)` en vez de 4 ifs (Fable §8.7)
- Zod en todos los boundaries (Sol §5.9)
- ESLint package + edge typecheck (imports `.ts`, `exactOptionalPropertyTypes`)
- `.gitignore` efectivo + primer commit; no commitear `.next`, `target`, `tsbuildinfo`, `test-results`
- No añadir métodos a `MultiplayerApp`; extraer módulos post-slice (Sol)

### UI/UX — 100% = spec §29, no “parecido”

Pantallas que hoy son FAKE/MISSING y deben llegar a spec: Landing, Explore, project overview, canal, proposals, tasks, pledge sheet (8 pasos), build overview, Build Room (flight recorder), agents, runners, PR review, releases/preview, resources/treasury, members, org dashboard, jam, profile, runner desktop.

Dirección (ambos): 6–7 superficies profundas primero (Explore, canal, task+pledge, Build Room, PR, landing). Luego el resto del inventario. Componentes mínimos: Button, Input, Dialog/Sheet, Tabs, Badge, Avatar, Menu, CommandPalette, Skeleton, EmptyState, Toast, Message, EventTimeline, TaskRow, PledgeCard, ProjectRail, ProjectNav, ContextRail, DiffViewer, EvidencePanel, PermissionSummary.

`packages/ui` hoy = 8 tokens + `cx`. Storybook obligatorio antes de declarar UI done.

---

## 9. Plan de ejecución a 100%

Once olas. Cada ola tiene: objetivo, ítems (todos los findings mapeados), evidencia de salida, fase master plan que desbloquea.

Esfuerzo: S < 2d · M ~1 sem · L ~2–3 sem · XL ≥ 4 sem. Paralelo marcado.

### Ola 0 — Honestidad, fugas, toolchain, fail-closed

**Objetivo:** dejar de mentir y dejar de filtrar. El repo arranca.  
**Fase:** 0 (reabrir) + seguridad urgente.  
**Salida:** `pnpm dev` funciona; anónimo no ve Aster ni chat privado; CI bloquea; audit high limpio o waivers documentados.

| ID | Ítem | Fuente | Esf |
|---|---|---|---|
| U0-01 | Reescribir `implementation-status.md`, `completion-report.md`, `.planning/STATE.md`, README claims. Taxonomy de 6 niveles. Prohibir `[x]` sin test. | Ambos P0-1 | S |
| U0-02 | ADR-0010: destino 100% master plan; secuencia slice-first. | Fable §14.5, Sol §14.9 | S |
| U0-03 | Cerrar S1–S3: toda página por `getOrganization` / `getPublicProject` / `getScoped*`. Tests web anónimo→404. | Fable P0-2 | M |
| U0-04 | Borrar `scripts/write-remaining-pages.mjs` + ~45 stubs. `notFound()` o `NotBuiltYet`. Nav solo a slices reales. | Ambos | S |
| U0-05 | Añadir `turbo`, `typescript`, `eslint`, `prettier` como devDeps. `packages/eslint-config`. Scripts raíz vivos. | Ambos P0-4 | S |
| U0-06 | CI: typecheck (web+edge+packages), lint, format, unit, integration, web build, `cargo test` **sin** `continue-on-error`, `pnpm audit --audit-level high`. | Sol P0-8 | M |
| U0-07 | Fix edge typecheck (imports `.ts`, `exactOptionalPropertyTypes`). | Sol | S |
| U0-08 | Patch Next y vulns high/critical. | Sol P0-3 / S15 | M |
| U0-09 | Hash passwords scrypt/argon2; throttle sign-in; cookie `secure`+maxAge+httpOnly; CSRF/origin. | Fable P0-5 / S4 S8 S10 | S |
| U0-10 | Edge fail-closed: bearer obligatorio; no `/v1/leases` anónimo; cancel/events autorizados; WS JWT/runner token; CORS scoped; pair no acepta `ownerId` arbitrario; fail si signing seed default en prod. Tests negativos. | Sol P0-2 / S12–S14 | L |
| U0-11 | `requireCap` en `creditTreasury`, `scoreSubmission`, `createJam`, `addJamTrack`, `applyPlan`. Tests negativos. | Ambos P0-8/9 / S7 | S |
| U0-12 | `PRIVATE_PROJECT` → `NOT_FOUND` en todo borde HTTP/JSON. | Fable P0-9 / S6 | S |
| U0-13 | Idempotencia webhooks + `subscription_cancelled` revoca grants `bill_*`. GitHub webhook persiste delivery id (aunque efecto aún mock). | Ambos P0-7 / S9 S17 | S |
| U0-14 | Call-sites `assertConcurrentRunQuota` + `assertPersonalRunnerQuota` + tests. | Fable P0-10 | S |
| U0-15 | `assertProductionConfig` en boot. Modos `live` no implementados → `unsupported`. | Sol P0-10 / S16 S22 | S |
| U0-16 | CSP y security headers en `next.config.ts`. | S11 | S |
| U0-17 | `requireActor()` único. Quitar lecturas `app.db` de páginas. | Fable §8, S23 | S |
| U0-18 | Primer commit git. `.gitignore` cubre `.next`, `target`, `tsbuildinfo`, `.data`, `test-results`. | Fable §14.6 | S |
| U0-19 | Borrar `computeReputation` o dejarlo unused-forbidden. | Sol §14.7 | S |
| U0-20 | Borrar `apps/runner-cli` TS. | Ambos | S |

**No hecho todavía = no 100%.** Esta ola no cierra el producto; cierra la mentira y las fugas.

### Ola 1 — Postgres + RLS + contrato de datos

**Objetivo:** una autoridad. SLOT-03 posible.  
**Fase:** 1 (núcleo).  
**Salida:** `PERSISTENCE_MODE=postgres` es el runtime web. File adapter solo test. RLS matrix en CI. Escenarios A–G corren contra Postgres (aún sin browser/edge).

| ID | Ítem | Fuente | Esf |
|---|---|---|---|
| U1-01 | `packages/db` + Drizzle. | Ambos | L |
| U1-02 | Migración completa del slice: profiles, orgs, projects, members, invites, channels, messages, proposals+options+votes+revisions, tasks+revisions, slots, runners, pledges, manifests, leases, runs+events, grants, credit accounts+ledger, notifications, emails, audit, outbox, webhook_deliveries. | Fable R5.2, Sol P0-5 | XL |
| U1-03 | RLS en **toda** tabla tenant + helpers. Policies de SELECT/INSERT/UPDATE/DELETE. UNLISTED no enumerable. | SEC-01 | XL |
| U1-04 | Tests de matriz RLS con roles reales (anon, member, billing-admin, outsider). Incluye Aster. | Ambos | L |
| U1-05 | Portar cada método público de `MultiplayerApp` a command/query + transacción. JSON = `InMemoryTestRepository` no concurrente. | Fable R5.1, Sol P0-4 | XL |
| U1-06 | Outbox table + drainer desde el día 1. | Fable R5.4, Sol | L |
| U1-07 | Quota slot + activate en una transacción. Ledger append + balance derivado (vista/trigger). | SLOT-03, TRES-01 | M |
| U1-08 | `db:reset` aplica SQL. `dev:services` levanta Postgres/Supabase local. | OPS-01 | S |
| U1-09 | Docs architecture: “Postgres is SoT” deja de ser ficción. | Sol §5.5 | S |

### Ola 2 — Auth + tenancy real

**Objetivo:** identidad productiva.  
**Fase:** 1 resto.  
**Salida:** AUTH-01..06, AUTH-08, PROJ-01/02/05, join/invite persistidos.

| ID | Ítem | Esf |
|---|---|---|
| U2-01 | Supabase Auth: GitHub OAuth + magic link | L |
| U2-02 | Onboarding username case-insensitive + reserved list | M |
| U2-03 | Sessions: listar, revocar, persistir refresh | M |
| U2-04 | Reauth para ops sensibles | S |
| U2-05 | Create/join/invite/roles persistidos; UNLISTED por link/approval | L |
| U2-06 | Redirect validation en callback | S |

### Ola 3 — Governance / work persistido

**Objetivo:** propuestas y tasks de verdad.  
**Fase:** 3.  
**Salida:** PROP-01/03, TASK-01/02, MODR-02, PROJ-07.

| ID | Ítem | Esf |
|---|---|---|
| U3-01 | Proposal options, ventana, revisiones inmutables, decisión+condiciones, panel recursos real | L |
| U3-02 | Tasks: deps, labels, assignments, list/board, DONE evidence gate | L |
| U3-03 | Default `REQUEST_TO_BUILD`; pledge bloqueado si no | M |
| U3-04 | SPDX selection obligatoria; bloquear contribución externa sin licencia | S |

### Ola 4 — Slice de ejecución (el producto)

**Objetivo:** el diferenciador, integrado.  
**Fase:** 5 (+ contrato 21).  
**Salida:** A (simulado) E2E; B race-safe; EXEC-06 vía Rust; PLED-01..03; S12 cerrado en flujo real.

| ID | Ítem | Fuente | Esf |
|---|---|---|---|
| U4-01 | `packages/contracts`: Pledge, Manifest, Lease, EventEnvelope. Golden files TS↔Rust | Ambos | L |
| U4-02 | Verify Ed25519 en `offerPledge`; reject key no-hex-64; sign manifest `PLATFORM_SIGNING_KEY`; runner verify | Fable R6.1 | M |
| U4-03 | Flujo: web pairing code → edge → `runner-cli pair` → WSS auth → accept publica lease → claim → adapter **simulado Rust** → eventos → Build Room WS | Fable R6.2, Sol P1-2 | XL |
| U4-04 | Edge fino: auth, fanout, seq/ack, forward. No autoridad de lease duplicada | Sol §5 | L |
| U4-05 | `canAutoStart` call-site | Fable | S |
| U4-06 | CLI: reqwest + TLS; no HTTP artesanal | Fable R6.4 | M |
| U4-07 | OpenAPI `/api/v1/runner/*` en web que habla con edge | §38 | M |
| U4-08 | Build Room: stream, reconnect, eventos normalizados (aún sin diff rico) | EXEC-03 | L |
| U4-09 | Borrar `executeSimulatedRun` / `simulate_completion` del path web | Ambos | S |
| U4-10 | E2E Playwright: escenario A simulado + B | §41.5 | L |

### Ola 4b — GitHub + Codex + git real

**Objetivo:** EXEC-05, GHUB-01..06, E.  
**Fase:** 4 y 6.

| ID | Ítem | Esf |
|---|---|---|
| U4b-01 | GitHub App: install, repos, least privilege | XL |
| U4b-02 | Webhooks: verify, store delivery, idempotent side effects, reconcile job (outbox) | L |
| U4b-03 | PR UI: cache only; review pending hasta confirmación | L |
| U4b-04 | Runner: clone/worktree/base SHA/git/gh; draft PR; nunca token al host | XL |
| U4b-05 | Codex adapter: quitar `simulate_completion` final; provider-limit → Build Room | L |
| U4b-06 | Sandbox enforcement OS/container (dejar de llamar “sandbox” al validador) | XL |
| U4b-07 | Keychain OS para identidad | M |
| U4b-08 | Mock GitHub fixtures deterministas para local/CI | M |

### Ola 5 — Billing + Treasury productivos

**Objetivo:** D completo.  
**Fase:** 7.

| ID | Ítem | Esf |
|---|---|---|
| U5-01 | Planes en DB; `resolveEntitlements` puro sigue | M |
| U5-02 | Lemon Squeezy live + mock lifecycle: checkout, portal, cancel/grace, failed payment, reconcile | L |
| U5-03 | Mapear `variant_id` server-side; ignorar `custom_data` cliente como autoridad | M |
| U5-04 | Capacity Pass stacking persistido; meters UI; resolution flow | M |
| U5-05 | Ledger append-only; balance derivado; `treasury.manage` + audit; tipo no-withdrawal | M |
| U5-06 | Attachments GB / retención como flags de plan | S |

### Ola 6 — Red pública + design system + i18n

**Objetivo:** se siente el producto.  
**Fase:** 2 + 27–31 + 35.  
**Congelar UI ad-hoc antes de esta ola.** Introducir next-intl **al empezar**.

| ID | Ítem | Esf |
|---|---|---|
| U6-01 | `packages/ui` 15+ componentes Radix+tokens + Storybook | XL |
| U6-02 | next-intl EN+ES; extraer strings al escribir cada pantalla | L |
| U6-03 | Landing §29.1 completa | L |
| U6-04 | Explore: FTS, filtros, sort, cursor, trending, activity rail | L |
| U6-05 | Shell 4 col + ⌘K + ⌘P + context contextual + mobile nav/sheets | L |
| U6-06 | Canal completo CHAT-02/03 + realtime (Supabase Realtime o RunRoom) | XL |
| U6-07 | Perfil PROF-01/02 | M |
| U6-08 | Pricing/security/public project/release al spec | M |
| U6-09 | Seed profundo §40 + covers reales (no raster como UI) | M |
| U6-10 | Image Gen: 8 canónicas + mobile + runner + hero; loop visual-QA | L |
| U6-11 | Zod + RHF + TanStack Query/Virtual + markdown sanitizer + diff viewer | L |

### Ola 7 — Private orgs + Project Runners

**Objetivo:** C + ORG-* + RUNR-02 + GHUB-04 + PROJ-08.  
**Fase:** 8.

| ID | Ítem | Esf |
|---|---|---|
| U7-01 | Org portfolio, policies, audit export | L |
| U7-02 | Privacy proofs: search/OG/autocomplete/analytics | L |
| U7-03 | Sponsored builder slots | M |
| U7-04 | Contribution terms acknowledgement | M |
| U7-05 | Project Runner + installation token in-memory | L |
| U7-06 | PROF-03 badges consentidos | M |

### Ola 8 — Trust, a11y, perf, observability, email

**Objetivo:** fase 10 núcleo.  
**Salida:** MODR, REPU, NOTF, ACCS, PERF, SEC-02 resto, AUTH-07, OPS-04.

| ID | Ítem | Esf |
|---|---|---|
| U8-01 | Moderación: report, block/mute, ban, slow mode, queue, freeze, tombstone, audit | L |
| U8-02 | Reputación: proyecciones por evidencia, anti-gaming, sin score global | L |
| U8-03 | Inbox filtros + prefs + digest + archive | M |
| U8-04 | Email §37 + Resend detrás de interfaz | M |
| U8-05 | axe + keyboard tests + landmarks + live regions | L |
| U8-06 | Bundle budgets, virtualización, medición §32 | L |
| U8-07 | Logs JSON, traceId web→outbox→edge→runner→GitHub, Sentry/OTel, metrics gateway | L |
| U8-08 | Rate limits, markdown sanitize, attachment policy, redaction robusta | M |
| U8-09 | Delete/export account scaffolding | S |
| U8-10 | Observability package deja de ser 7 líneas | M |
| U8-11 | Runbooks verificados (backup restore drill, webhook reconcile, incident) | M |
| U8-12 | Threat model: columnas control / test / residual / owner | S |

### Ola 9 — Build Jams + admin

**Objetivo:** F + JAM-01..05 + admin §28.6.  
**Fase:** 9.

| ID | Ítem | Esf |
|---|---|---|
| U9-01 | Create jam autorizado: dates, tracks, rules, branding, grants, rubric, prizes | L |
| U9-02 | Teams, registration, temporary entitlements | L |
| U9-03 | Submissions con release/demo/repo/activity | M |
| U9-04 | Judging rúbrica + gallery | L |
| U9-05 | Expiry sin borrar; prize fulfillment fuera de Treasury | S |
| U9-06 | Admin: users, projects, moderation, jams, billing, jobs, flags, health | L |
| U9-07 | Seed Agentic Game Jam 2026 profundo | M |

### Ola 10 — Desktop, E2E total, DoD §48

**Objetivo:** 100%.  
**Fase:** 10 cierre + §20.1 desktop + §41–42.

| ID | Ítem | Esf |
|---|---|---|
| U10-01 | Tauri desktop §29.19: overview, pause/kill, pairing, policy, logs, update signature | XL |
| U10-02 | Playwright: 25 flujos §41.5 + A–G como E2E | XL |
| U10-03 | Visual regression 4 viewports + canonical refs | M |
| U10-04 | k6 load §41.8 | L |
| U10-05 | Property/concurrency: slots, leases, ledger, RLS, protocol fuzz | L |
| U10-06 | CI completo §42: secret scan, CodeQL, dependency review, visual, e2e, clippy | L |
| U10-07 | Pantallas restantes §29 al spec (agents, resources, members, settings, audit) | XL |
| U10-08 | Light theme QA, OG images por código, email expansion tests | M |
| U10-09 | Completion report **nuevo**, solo con flujos ejercitados | S |
| U10-10 | DoD §48 checklist firmado: Product, UI, Architecture, Quality, Docs | S |

---

## 10. Mapa ola → fase master plan → % estimado

| Ola | Fases que cierra | % acum. (honesto) |
|---|---|---|
| 0 | Reabre 0; para hemorragia | 22% |
| 1 | Fase 1 persistencia/RLS | 35% |
| 2 | Fase 1 auth/tenancy | 42% |
| 3 | Fase 3 governance | 50% |
| 4 | Fase 5 slice ejecución | 62% |
| 4b | Fases 4 + 6 | 72% |
| 5 | Fase 7 | 78% |
| 6 | Fase 2 + UI/i18n | 86% |
| 7 | Fase 8 | 90% |
| 8 | Fase 10 núcleo | 94% |
| 9 | Fase 9 + admin | 97% |
| 10 | Desktop + DoD + E2E | **100%** |

El salto 62%→100% es amplitud (UI, jams, desktop, a11y, load). El salto 20%→62% es el producto. No invertir el orden.

---

## 11. Definition of Done — 100%

Tomado de master plan §48. **Nada de esto es opcional.**

### Product

- [ ] A–G pasan como E2E de producto, no como `MultiplayerApp` in-memory
- [ ] Joining is free; builder/ownership gated
- [ ] Private project no enumerable por ninguna superficie
- [ ] Execution requiere revision + criteria + signed pledge + manifest hash + acceptance + single-use lease + policy
- [ ] Default result = branch + checks + draft PR; nunca merge/deploy
- [ ] Treasury no-withdrawable; cancel revoca grants

### UI

- [ ] 6 canónicas al nivel de `design/generated/*` + resto §29 completo
- [ ] `packages/ui` + Storybook
- [ ] ⌘K / ⌘P / mobile
- [ ] EN+ES
- [ ] Empty/loading/error/offline/permission states

### Architecture

- [ ] Postgres + RLS autoridad
- [ ] Edge fino autenticado
- [ ] Un protocolo generado TS/Rust
- [ ] Runner = solo Rust
- [ ] Outbox + adapters honestos (`mock` \| `live` \| `unsupported`)

### Quality

- [ ] format, lint, typecheck, clippy, unit, integration, RLS matrix, E2E, axe, visual, load
- [ ] CI blocking; audit high limpio
- [ ] Threat model con control+test

### Documentation

- [ ] Status honesto con taxonomy
- [ ] Runbooks verificados
- [ ] Completion report solo de lo ejercitado

---

## 12. Orden de trabajo inmediato (próximos 10 tickets)

Ejecutar en este orden, sin saltar a features:

1. U0-01 status honesto  
2. U0-18 primer commit  
3. U0-05 + U0-06 toolchain/CI  
4. U0-03 + U0-04 fugas + borrar stubs  
5. U0-09 + U0-11 + U0-12 + U0-14 caps/passwords/oráculo/quotas  
6. U0-10 edge fail-closed  
7. U0-08 + U0-15 + U0-16 deps + production fail-closed + CSP  
8. U0-13 webhooks  
9. U0-02 ADR-0010  
10. U1-01…U1-05 Postgres (inicio de la palanca real)

---

## 13. Trazabilidad: ningún finding huérfano

| Recomendación origen | Ticket |
|---|---|
| Fable P0-1…P0-10 | U0-01, U0-03, U0-04, U0-05, U0-09, U0-02/U4-02, U0-13, U0-11, U0-12, U0-14 |
| Sol P0-1…P0-10 | U0-01, U0-10, U0-08, U1-*, U1-03, U4-01, U4-02, U0-06, U0-11, U0-15 |
| Fable P1-1…P1-11 | U1, U2, U4, U6-06, U4b, U4b-04, U3, U8-03/04, U8-01, U6-02, U6-09 |
| Sol P1-1…P1-10 | U2, U4, U6-06, U3, U4b, U4b-04, U5+storage, U5, U8-01, U9 |
| Fable P2-1…P2-10 | U6-01, U6-05, U6-04, U4-01, U1-06, U8-07, U10-02, U6-05, U4b-07, U10-01 |
| Sol P2-1…P2-8 | post-slice modules, U6-01, U4-08, U4b-03, U6-05, U8-02, U8-07, U10-05 |
| Fable/Sol P3 | U8, U10 |
| Fable R5.1–R5.5 | U1-05, U1-02, U4-01, U1-06, packages en su ola |
| Fable R6.1–R6.5 | U4-02, U4-03, U4b-04, U4-06, U0-20 |
| Sol §5 modular monolith | Extraer módulos al cerrar ola 4 (no antes) |
| Sol §7 seven surfaces | Ola 6 orden: Explore, canal, task+pledge, Build Room, PR, landing, jam |
| Ambos “qué no tocar” | §2 de este documento |

---

## 14. Cómo se usa este documento

1. Este archivo es el **plan de cierre**. Las auditorías individuales quedan como evidencia.
2. `docs/implementation-status.md` debe reflejar solo lo ejercitado (U0-01).
3. No marcar una ola done si falta un ID de esa ola.
4. 100% = §11 + tabla §5 toda en DONE (no PARTIAL) + A–G E2E PASS.

*Unificado 2026-08-16 a partir de las auditorías Fable 5 y GPT 5.6 Sol. Destino: master plan v1 completo.*
