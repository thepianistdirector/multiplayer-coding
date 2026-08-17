# MULTIPLAYER — Auditoría arquitectónica (Claude Fable 5)

**Fecha:** 2026-08-16
**Alcance:** repositorio completo (`/Users/lsantana/Developer/multiplayer-coding`) contra el master plan `MULTIPLAYER_COMPREHENSIVE_CODEX_BUILD_PROMPT.md` (secciones 0–49, 4072 líneas, leído íntegro).
**Regla de evidencia:** ningún checkbox de `docs/implementation-status.md` fue aceptado sin verificar el código. Todo veredicto cita rutas y símbolos.

---

## 0. Veredicto ejecutivo

### Porcentaje honesto de completitud vs master plan v1

**≈ 18–22 %.**

No es 0 % (como afirma `.planning/STATE.md`) ni "Runnable local v1 / fases 0–10 completas" (como afirman `docs/implementation-status.md` y `docs/completion-report.md`). La verdad:

- Existe un **núcleo de dominio real y probado** (`packages/domain`: visibilidad, capabilities, entitlements, máquinas de estado, hash de revisión de tarea, leases single-use) — esto es genuino y es la mejor pieza del repo.
- Existe un **backend de demo**: una clase única `MultiplayerApp` (`packages/server/src/app.ts`, 1117 líneas) sobre **arrays en memoria persistidos a un archivo JSON** (`.data/app.json`). No hay Postgres, no hay Supabase, no hay Drizzle, no hay RLS ejecutándose. La migración SQL (`supabase/migrations/0001_init.sql`, 181 líneas) **no está conectada a nada**.
- Existe una **web de ~65 rutas** donde el ~70 % de las páginas fue generado por un script de plantillas (`scripts/write-remaining-pages.mjs`) y son cascarones de 5–15 líneas. Varias de ellas **saltan la autorización por completo** (fugas reales de datos privados, ver §9).
- Existen **crates Rust coherentes y testeados** (`runner-core`, `runner-protocol`, `sandbox`, `codex-adapter`) y un **edge worker con pairing criptográfico correcto** (`apps/edge`) — pero son **tres islas desconectadas**: la web, el edge worker y el runner Rust no se hablan entre sí en ningún flujo real.
- El comando raíz `pnpm dev` / `pnpm typecheck` / `pnpm build` **falla**: los scripts invocan `turbo` y `turbo` no está instalado como dependencia (`package.json` raíz no tiene `devDependencies`). El "producto runnable" solo arranca con comandos filtrados manuales.

### Veredicto de calidad de producto (un párrafo)

Lo construido es un **prototipo de dominio con una demo teatral encima**, no un producto. Las decisiones del núcleo (dominio puro, máquinas de estado centralizadas, leases hasheados single-use, invalidación de pledges por cambio de revisión) son correctas y están bien testeadas a nivel unitario; pero todo lo que el master plan define como no negociable — persistencia real con RLS, firma Ed25519 de pledges verificada, runner conectado por WebSocket, GitHub App real, realtime de chat, UI con calidad de diseño, i18n ES completo, moderación, notificaciones, a11y — está ausente, stubbeado o simulado dentro de un server action síncrono. El mayor pecado no es la falta de features: es que **la documentación de estado miente** (checkboxes "shipped, tested behavior" para cosas que no existen) y que las páginas generadas **rompen el modelo de seguridad** que el dominio sí implementa.

### Top 10 riesgos

1. **Fuga de tenant privado por rutas generadas.** `apps/web/app/o/[orgSlug]/*/page.tsx` lee `app.db.organizations` y lista `app.db.projects.filter(p => p.organizationId === org.id)` **sin ninguna verificación de sesión**: cualquier visitante anónimo ve el nombre, visibilidad y billing account de *Project Aster* en `/o/aster-labs`. Escenario C roto en la UI real aunque el test unitario pase.
2. **Lectura de chat sin autorización.** `apps/web/app/p/[projectSlug]/channels/[channelId]/page.tsx` busca el canal y los mensajes directamente en `app.db` sin `requireView`; conocer/adivinar un `channelId` da acceso de lectura a canales de proyectos privados.
3. **Firma de pledge falsa.** El "signed pledge" es el string `` `sig:${user.id}:${taskId}` `` construido en el server action (`tasks/[taskId]/page.tsx:24`); `MultiplayerApp.offerPledge` guarda `signature` sin verificarla jamás contra la `publicKey` del runner. El pilar "approval-native + firmas Ed25519" (§2.4, §21.2) es teatro.
4. **Contraseñas en claro.** `hashPassword = (p) => 'local:' + p` (`packages/server/src/app.ts:1110`) y se persisten en `.data/app.json` junto con tokens de sesión.
5. **Sin transaccionalidad ni concurrencia.** `saveApp()` reescribe el JSON completo por acción; dos server actions concurrentes pierden escrituras. SLOT-03 ("quota check + activación en una transacción") es imposible de cumplir con este diseño.
6. **Estado engañoso institucionalizado.** `docs/implementation-status.md` marca `[x]` en "RLS", "Storybook not shipped (pero check)", "Simulated runner E2E", "Rust compile still being hardened (pero check)". Cualquier decisión de negocio tomada sobre ese documento es una decisión desinformada.
7. **Webhooks sin efectos ni idempotencia.** `/api/v1/github/webhook` verifica el HMAC y responde `{ok:true}` sin almacenar el delivery ni producir ningún efecto; el webhook de billing aplica grants sin dedupe (replay = grants duplicados) y `subscription_cancelled` **no revoca nada** (`entitlementsFromBillingEvent` devuelve `[]`).
8. **Cuotas declaradas pero no aplicadas.** `assertConcurrentRunQuota` y `assertPersonalRunnerQuota` (`packages/domain/src/entitlements.ts:139,152`) no tienen ningún call-site: runs concurrentes y runners personales son ilimitados (el test G empareja 2 runners con plan free max 1 sin fallar).
9. **Mutaciones sin capacidad.** `creditTreasury` no exige `treasury.manage` (cualquier id de actor sirve), `scoreSubmission` no verifica que el actor sea juez, `createJam` tiene un `if` de autorización con el cuerpo vacío (`app.ts:985-987`).
10. **Oráculo de enumeración.** `assertCanViewProject` lanza código `PRIVATE_PROJECT` para proyectos privados vs `NOT_FOUND` para inexistentes (`packages/domain/src/visibility.ts:45`); cualquier superficie que serialice `error.code` (p.ej. el patrón del route handler de sign-in) distingue "existe pero es privado" de "no existe".

### Top 10 oportunidades para llevar el producto a otro nivel

1. **Portar `MultiplayerApp` a Postgres/Supabase manteniendo la API.** La clase ya concentra toda mutación con capabilities; es un blueprint casi 1:1 para repositorios Drizzle + RLS. Es la migración de mayor palanca del repo.
2. **Cerrar el triángulo runner ↔ edge ↔ web.** Las tres piezas existen con protocolos compatibles a medias; conectar el pairing del edge (`apps/edge/src/pairing.ts`, que ya es correcto: códigos hasheados, TTL, rate limit) con `pairRunner` de la web y con `crates/runner-cli pair` produce la primera demo *verdadera* del producto.
3. **Verificación Ed25519 real de pledges.** `crates/runner-protocol/src/crypto.rs` y `packages/domain/src/pledge.ts` ya definen el payload canónico firmable; falta solo el `verify` en `offerPledge` y el `sign` en el runner. Semanas, no meses.
4. **Un solo flujo E2E impecable antes que 65 rutas.** Explore → proyecto → task → pledge → accept → Build Room con eventos por WebSocket → draft PR mock → review. Eso es el Escenario A honesto y es vendible.
5. **Borrar `scripts/write-remaining-pages.mjs` y sus 45+ páginas.** Reemplazarlas por `notFound()` o por 6 páginas reales. Menos superficie = menos fugas + honestidad de alcance.
6. **Sistema de diseño real.** Los tokens (`globals.css`) coinciden exactamente con §27.3 del plan; falta todo lo demás: componentes, command palette, cuatro columnas reales, estados vacíos/carga/error. Un `packages/ui` real con 15 componentes transformaría la percepción del producto.
7. **Realtime de chat con Supabase Realtime** (o el `RunRoom` DO ya escrito que hace broadcast) en lugar de recarga de página tras server action.
8. **Aprovechar el motor Rust.** `RunnerEngine` (794 líneas con 18 tests: kill-switch, timeout, replay de lease, política conservadora) es mejor que la simulación TS; conviene que el camino "simulado" del producto pase por el binario Rust real ejecutando el adaptador simulado.
9. **CI que diga la verdad:** añadir turbo/typecheck/lint/format, quitar `continue-on-error: true` de `cargo test`, añadir Playwright con browsers instalados y el smoke existente.
10. **Búsqueda y trending sobre Postgres FTS** una vez migrado: `trending.ts` y `reserved-usernames.ts` ya existen como funciones puras sin call-sites; conectarlas es barato.

---

## 1. Método y evidencia

**Leído completo:** el master plan (4072 líneas); `packages/server/src/*` (app, models, seed, persist); todas las páginas web citadas; `packages/domain/src/*` (entitlements, lease, pledge, state-machines, visibility, capabilities); `apps/edge/src/*` (index, pairing, api parcial); `crates/*` (engine.rs parcial, codex-adapter completo, sandbox parcial, runner-cli completo); adaptadores (`github`, `billing`, `runner-protocol`, `i18n`, `ui`, `config`, `auth`); `supabase/migrations/0001_init.sql`; scripts; CI; tests (`scenarios.test.ts`, `smoke.spec.ts`); `.planning/*`; `docs/implementation-status.md`; `docs/completion-report.md`; `design/design-dna.md`; `.env.example`.

**Ejecutado:**
- `pnpm -r test` → **todos los suites JS pasan** (domain 17, server 12 —incluye escenarios A–G a nivel unitario—, runner-protocol 2, adaptadores 1 c/u). Total ≈ 25 tests significativos.
- `cargo test` → **35 tests Rust pasan** (runner-core 18, runner-protocol 9, sandbox 4, codex-adapter 3+1).
- `pnpm typecheck` → **falla**: `sh: turbo: command not found`. Ídem `pnpm dev`, `pnpm build`, `pnpm lint`. `turbo.json` existe pero turbo no es dependencia.
- `tsc --noEmit` directo sobre `apps/web`, `packages/domain`, `packages/server` → limpio (solo la importación side-effect de `globals.css` sin el plugin de Next).
- `git log` → **el repo no tiene ni un commit** ("your current branch 'main' does not have any commits yet"). Todo es working tree.

**No ejecutado / no ejecutable:** Playwright (browsers no instalados, confirmado también por `completion-report.md`); Supabase/Postgres (nada lo consume); el edge worker contra la web (no hay integración); Codex real.

**Resolución de la contradicción de estado:** `.planning/STATE.md` (0 %) describe la intención de proceso; `docs/implementation-status.md` (todo `[x]`) describe una aspiración. La realidad medida en código está en medio pero mucho más cerca del primero: **un vertical slice simulado en memoria, sin persistencia real, sin integración runner-plataforma, con UI esquelética.** El documento de estado debe reescribirse (ver P0-1).

---

## 2. Matriz master plan vs realidad

Leyenda: **DONE** (cumple el plan), **PARTIAL** (existe pero incompleto), **MISSING** (no existe), **FAKE** (la superficie existe pero el comportamiento es teatro), **DIVERGED** (construido distinto a lo especificado).

| § plan | Área | Estado | Evidencia | Gap principal |
|---|---|---|---|---|
| 0 | Definition of done / honestidad | **FAKE** | `docs/implementation-status.md`, `docs/completion-report.md` | Checkboxes marcados para RLS, E2E, fases 7–10 que no existen; viola "Do not claim completion for any flow that has not been exercised" |
| 1 | Definición de producto / naming configurable | PARTIAL | `NEXT_PUBLIC_APP_NAME` en `layout.tsx`, `page.tsx`, CLIs | OK en lo poco que existe |
| 2.2 | Joining is free | DONE (en memoria) | `joinCommunity`/`grantBuilder` en `app.ts:401-489`; test D | Sin UI de "sponsored/upgrade path" |
| 2.3 | Local-first credentials | PARTIAL | `assertNoSecretsInPayload` (`packages/runner-protocol`), `env_remove` en `codex-adapter/src/lib.rs:218-220` | Correcto en diseño; nunca ejercitado end-to-end |
| 2.4 | Approval-native (firma, manifest, lease) | **FAKE** a medias | Lease/manifest reales (`app.ts:786-841`); firma **nunca verificada**; manifest **sin firma de plataforma** | Verificación Ed25519 ausente en servidor |
| 2.5 | GitHub source of truth | PARTIAL | `packages/github` solo mock; `reviewPullRequest` muta estado local | No hay GitHub App, ni installations, ni sync |
| 2.6 | No auto-merge/deploy | DONE | `sandbox/src/lib.rs:74-79` rechaza deploy/auto-merge; copy en UI | — |
| 2.7 | No investment product | DONE | `assertNoWithdrawal` (`packages/domain/src/treasury.ts`) | Chequeo por regex de "reason", frágil |
| 2.8 | Accepted outcomes | MISSING | `reputation.ts` (21 líneas) sin call-sites | Ninguna proyección de reputación |
| 3 | Modos PUBLIC/UNLISTED/PRIVATE | PARTIAL | `visibility.ts` correcto; fugas en páginas generadas (§9) | Enforcement inconsistente en UI |
| 4 | Project kinds / términos | PARTIAL | Enum en `models.ts`; `createProject` **auto-asigna 'MIT'** a OPEN_SOURCE (`app.ts:349`) | Viola "SPDX selection before contributions"; sin CLA ni acknowledgement comercial |
| 5 | Roles y capabilities | PARTIAL | `capabilities.ts` (8 roles proyecto + 5 org); `requireCap` en la mayoría de mutaciones | `creditTreasury`, `scoreSubmission`, `createJam` sin check; páginas leen `app.db` directo |
| 6 | Entitlements/pricing | PARTIAL | `plans.ts`, `entitlements.ts` con stacking aditivo para pass/jam; tests | Runner/run quotas no aplicadas; sin UI de meters; precios hard-codeados en `pricing/page.tsx`, no data-driven |
| 7 | Core flows | PARTIAL | Flow 7.1 simulado en test A; 7.5 (invalidación) real | 7.2 (recursos en proposals) FAKE; 7.3 parcialmente; 7.4 esquelético |
| 8 | V1 scope | PARTIAL | ~30 % de la lista | Threads, reactions, attachments, presence, notificaciones, moderación, mobile: MISSING |
| 9 | Out of scope | DONE | Nada fuera de alcance fue construido | — |
| 10 | Arquitectura objetivo | **DIVERGED** | Sin Supabase, sin R2 real (memoria/local), edge worker aislado | El archivo JSON no es "low-cost beta", es un dead-end de concurrencia |
| 11 | Estructura monorepo | DONE | Coincide con el árbol del plan | Faltan `eslint-config`, `typescript-config`, `test-utils` reales |
| 12 | Baseline web | **DIVERGED** | Sin TanStack Query/Virtual, sin RHF, sin Zod en boundaries (los server actions hacen `String(formData.get(...))` sin validar), sin editor, sin diff renderer, sin next-intl | Solo Next + Tailwind + tokens; `strict` y `noUncheckedIndexedAccess` sí están (`tsconfig.base.json`) |
| 13 | DB + RLS | **FAKE** | `0001_init.sql`: 13 tablas de ~80 requeridas, RLS habilitado en 5, **una** policy (`projects_select`); nada lo ejecuta | Sin Drizzle, sin índices de mensajes, sin schemas private/audit poblados, sin tests RLS reales |
| 14 | Search/trending | MISSING | `searchProjects` = `includes()` sobre name/tagline (`app.ts:249-256`); `trending.ts` sin uso | Sin FTS, filtros, sort, cursor pagination |
| 15 | Realtime | **FAKE** | `createInProcessRealtime` publica a nadie; UI usa recarga de página; `RunRoom` DO hace broadcast pero ningún cliente se conecta | Sin reconciliación, unread, typing, presence |
| 16 | Jobs/outbox | MISSING | Cero implementación; `outbox_events` ni en la migración | — |
| 17 | Object storage | PARTIAL | `packages/storage` memoria (55 líneas) | Sin signed URLs, quotas, retención, antivirus hook |
| 18 | Auth | **DIVERGED** | Password local en claro + cookie (`api/v1/auth/sign-in/route.ts`); sin GitHub OAuth, magic link, onboarding, sesiones, reauth | `AUTH_MODE=supabase` es un valor de config sin implementación |
| 19 | GitHub App | **FAKE** | Adapter mock con HMAC correcto (`packages/github`); webhook route sin efectos; PR "review" muta arrays locales | Sin installations, repos, checks, releases, fork flow |
| 20 | Local runner | PARTIAL | Rust real: `RunnerEngine` (estado persistente, kill, timeout, replay-protección), `sandbox` (jail de paths, deny network), CLI con pair HTTP | Sin WebSocket, sin keychain OS (identidad a disco), sin worktree/git real, sin Tauri UI (solo scaffold), `apps/runner-cli` TS es un `console.log` |
| 21 | Pledge/lease protocol | PARTIAL | Lease single-use hasheado + replay test (G); manifest inmutable con digest | Firma no verificada; manifest sin firma plataforma; `canAutoStart` (dominio) sin call-site — el auto-start no existe: el run se dispara con un botón "Start simulated runner" |
| 22 | Seguridad | **FAIL** | Ver §9 | Threat model escrito (`docs/security/threat-model.md`) pero no implementado |
| 23 | Billing/Treasury | PARTIAL | Entitlement engine real y testeado; adapter LS mock con HMAC | Sin portal, lifecycle, grace, idempotencia; cancel no revoca; ledger con balance mutable en vez de derivado |
| 24 | Reputación | MISSING | `reputation.ts` decorativo | — |
| 25 | Moderación | MISSING | Cero: sin report/block/mute/ban/slow-mode/queue | Contribution modes (`REQUEST_TO_BUILD`) no existen |
| 26 | Notificaciones | PARTIAL | Inbox mínimo (`notify`/`inbox` en `app.ts`) | Sin preferencias, filtros, email, digest, push |
| 27 | Dirección visual | PARTIAL | Tokens exactos del plan en `globals.css`; dark+light | Nada más: sin motif SVG original (el `Mark` es genérico), densidad y jerarquía inexistentes |
| 28 | Inventario de rutas | PARTIAL/FAKE | Las ~65 rutas existen como archivos | ~45 son stubs generados; “existe la ruta” ≠ “existe la pantalla” |
| 29 | UX pantalla por pantalla | **FAKE** en su mayoría | Ver §7 | — |
| 30 | Image Gen workflow | PARTIAL | 2/8 pantallas canónicas (`01-explore.jpg`, `05-live-build-room.jpg`), 6 covers, 1 banner, 1 meta.json, 2 prompts | Sin mobile refs, sin runner ref, sin hero, sin visual-QA loop real |
| 31 | Sistema de componentes | MISSING | `packages/ui` = 8 tokens + `cx()` (13 líneas); sin Storybook | Cero componentes de las 60+ familias requeridas |
| 32 | Performance | MISSING | Sin virtualización, budgets, mediciones | — |
| 33 | Cost engineering | PARTIAL | Local-first correcto por diseño | Meters de uso inexistentes |
| 34 | A11y | MISSING | `:focus-visible` en CSS y poco más; sin axe, sin tests | — |
| 35 | i18n EN+ES | **FAKE** | `packages/i18n` = **5 strings** por locale y `t()` sin uso en la web (`lang="en"` fijo en `layout.tsx`) | El plan exige ES completo para *todas* las strings v1 |
| 36 | Analytics/observabilidad | MISSING | `packages/observability` = 7 líneas; sin logs estructurados, trazas, Sentry, health más allá de `/api/v1/health` | — |
| 37 | Email copy | MISSING | Cero templates | — |
| 38 | API design | PARTIAL | 4 route handlers; error format tipado en dominio | Sin `/api/v1/runner/*` en la web (viven solo en el edge aislado), sin OpenAPI, sin idempotency keys |
| 39 | State machines | **DONE** | `state-machines.ts` completo y fiel al plan; terminal-state protegido | La mejor sección del repo |
| 40 | Seed/demo | PARTIAL | 8 usuarios, 6 proyectos, 1 task, 1 proposal, 1 release, 1 jam (`seed.ts`) | Muy por debajo de "channels/messages/proposals/tasks/slots/runs/PRs/pledges por proyecto" |
| 41 | Testing | PARTIAL | 25 JS + 35 Rust, todos verdes; property-based: **solo** `properties.test.ts` de dominio | Sin DB integration, sin RLS matrix, sin runner-protocol E2E real, sin Playwright ejecutable, sin axe, sin visual, sin k6 |
| 42 | CI/CD | PARTIAL | `ci.yml` de 23 líneas: install, unit, integration, web build, `cargo test` con `continue-on-error: true` | Sin lint/typecheck/format (fallarían: turbo ausente), sin secret scan, CodeQL, dependency review, E2E |
| 43 | Env config | PARTIAL | `.env.example` completo; `packages/config` con `assertProductionConfig` | `assertProductionConfig` sin call-site; secretos dev con defaults inseguros silenciosos |
| 44 | Local dev | PARTIAL | Flujo file-mode funciona con comandos filtrados | `pnpm dev` roto (turbo); `dev:services` solo opcionalmente lanza un Postgres que nada usa |
| 45 | Documentación | PARTIAL | 9 ADRs, docs de producto/arquitectura/seguridad/operaciones existen y están razonablemente escritos | Documentan el sistema *especificado*, no el *construido*; status/completion mienten |
| 46 | Fases 0–10 | PARTIAL | Fase 0 ≈ done; 1–3 parciales en memoria; 4–10 esqueléticas | — |
| 47 | Escenarios A–G | PARTIAL | Ver §4 | Pasan como tests unitarios del in-memory app; fallan como producto |
| 48 | Definition of done | **FAIL** | — | Ningún bloque (Product/UI/Architecture/Quality/Docs) se cumple completo |
| 49 | Judgment rules | PARTIAL | Prioridades 3,4,5 respetadas en diseño | Prioridad 1 (proteger datos privados) violada por las páginas generadas |

---

## 3. Requisitos AUTH-01 … OPS-04

| Req | Estado | Evidencia / nota |
|---|---|---|
| AUTH-01 GitHub OAuth | MISSING | No hay Supabase Auth ni OAuth; solo password local |
| AUTH-02 Magic link | MISSING | — |
| AUTH-03 Modo local demo | PARTIAL | Funciona (`signIn`, cookie httpOnly, `seed.ts` con 8 cuentas) pero password en claro (`hashPassword` = `local:` + password) |
| AUTH-04 Onboarding + username reservado | MISSING | `/onboarding` es un placeholder de una línea; `reserved-usernames.ts` sin call-site; no existe signup |
| AUTH-05 Sesiones/dispositivos/revocación | PARTIAL | Sesión persiste (expiry 7d); sin lista de dispositivos ni revocación; `/app/settings/sessions` es stub |
| AUTH-06 Reauth sensible | MISSING | — |
| AUTH-07 Delete/export | MISSING | — |
| AUTH-08 Redirect validation / no OAuth-token-as-App | MISSING | `/auth/callback` es un placeholder textual |
| PROF-01 Perfil editable | MISSING | `/app/settings/profile` stub generado |
| PROF-02 Perfil público con evidencia | FAKE | `u/[username]/page.tsx` lista solo proyectos públicos owned; sin GitHub verificado ni evidencia |
| PROF-03 Badges privados con consentimiento | MISSING | — |
| PROF-04 Block/mute | MISSING | — |
| PROJ-01 Crear proyecto con visibilidad/kind | DONE (memoria) | `createProject` + form en `app/projects/new` |
| PROJ-02 Descubribilidad por modo | PARTIAL | `canEnumerateInSearch` correcto; pero rutas generadas lo eluden |
| PROJ-03 Not-found genérico sin fugas | **FAIL** | `/o/[orgSlug]` fuga proyectos privados a anónimos; código `PRIVATE_PROJECT` distinguible; PR page con `user = null` lee db directo |
| PROJ-04 Límite 3 proyectos | DONE (memoria) | `assertOwnedProjectQuota` + test D |
| PROJ-05 Membership libre | DONE (memoria) | Test D une a >3 comunidades sin cuota |
| PROJ-06 Builder gated + sponsor | DONE (memoria) | `grantBuilder`/`sponsorBuilder` + test D |
| PROJ-07 SPDX antes de contribuir | **FAIL** | `createProject` asigna `'MIT'` por defecto sin selección (`app.ts:349`) |
| PROJ-08 Acknowledgement comercial | MISSING | — |
| PROJ-09 8 roles → capabilities | DONE | `capabilities.ts` completo, testeado |
| PROJ-10 Toda mutación autorizada | **FAIL** | `creditTreasury`, `scoreSubmission`, `createJam` sin check; lecturas de páginas generadas sin `requireView` |
| ORG-01 Org con billing/treasury | PARTIAL | `createOrganization` crea billing account id y credit account; sin policies, runners, repos |
| ORG-02 Roles org | PARTIAL | Mapeo existe (`capabilitiesForOrgRole`); solo ORG_OWNER se asigna en el código |
| ORG-03 Invitados sin pagar | DONE (memoria) | Test C |
| ORG-04 Billing admin sin leer chat | **FAIL** | Irrelevante hoy: el chat es legible sin autorización alguna (riesgo #2) |
| DISC-01 Landing según spec | PARTIAL | Hero + 4 cards; faltan 8 de las 11 secciones requeridas (§29.1): three-step, comparativa, runner, jam, pricing, trust, footer |
| DISC-02 Explore con filtros/cursor | PARTIAL | Search por substring; sin categorías, filtros, sort, paginación |
| DISC-03 FTS multi-entidad | MISSING | Solo proyectos, por `includes()` |
| DISC-04 Trending | MISSING | `trending.ts` sin uso |
| DISC-05 Rutas públicas | PARTIAL | Existen; pricing/security son estáticas mínimas |
| CHAT-01 Shell 4 columnas + palettes | PARTIAL | Layout de proyecto tiene rail+sidebar+main+members (`p/[projectSlug]/layout.tsx`); sin ⌘K, sin ⌘P, sin colapso |
| CHAT-02 Threads/reactions/mentions/etc. | MISSING | Mensajes de texto plano únicamente |
| CHAT-03 Nonce/tombstone/edits/keyset | PARTIAL | Nonce sí (`postMessage`); tombstone campo existe sin uso; sin edits ni paginación |
| CHAT-04 Suscripción privada imposible | **FAIL** | Página de canal sin check de proyecto |
| CHAT-05 Mobile/tablet | MISSING | Solo `hidden md:block` en sidebars |
| PROP-01 4 dimensiones separadas | FAKE | 4 `<section>` estáticos con "None yet" (`proposals/[proposalId]/page.tsx` generado, además sin auth) |
| PROP-02 Votos no ejecutan | DONE | Nada conecta votos con runs |
| PROP-03 Transiciones + revisión exacta | PARTIAL | Máquina sí; `proposal_revisions` no existen; el voto no guarda revisión |
| TASK-01 Deps/labels/board | PARTIAL | Solo lista y detalle; sin deps, labels, assignments, board |
| TASK-02 Revisión invalida pledges/leases | **DONE** | `updateTask` + `invalidatePledgeOnRevisionChange` + test B; la UI muestra el motivo |
| TASK-03 DONE con evidencia | PARTIAL | Solo vía `reviewPullRequest(approved)`; sin razón manual autorizada |
| SLOT-01 Slot = workstream, quota states | DONE | `slotConsumesQuota` + `QUOTA_CONSUMING_SLOT_STATES` |
| SLOT-02 5 slots free, 6º bloqueado | DONE (memoria) | Test D con Capacity Pass |
| SLOT-03 Transaccionalidad | **FAIL** | check-then-push sobre arrays + persistencia JSON sin lock |
| RUNR-01 Pairing con código hasheado + keychain | PARTIAL | Edge lo hace bien (`pairing.ts`: hash, TTL 10m, single-use, rate limit) pero la web (`pairRunner`) crea el runner ONLINE sin código; Rust guarda identidad en disco, no keychain |
| RUNR-02 Project Runner gated | DONE (memoria) | `assertProjectRunnerAllowed` + flag `project_runner` en project_scale |
| RUNR-03 Capabilities no sensibles | PARTIAL | `CapabilityReport` Rust correcto; `assertNoSecretsInPayload` TS es una blocklist heurística |
| RUNR-04 Política conservadora + kill | PARTIAL | `RunnerPolicy::conservative` + `kill()` en Rust, testeado; sin conexión al producto |
| PLED-01 Pledge firmado por hash exacto | **FAKE** | Firma string sin verificar; hash de revisión sí es exacto |
| PLED-02 Aceptación → audit + manifest + lease | PARTIAL | Todo eso ocurre (`acceptPledge`); manifest sin firma de plataforma; sin chequeo de que el runner pertenezca al contributor |
| PLED-03 Auto-start condicionado | **FAKE** | `canAutoStart` sin call-site; el "auto-start" es un botón manual en la Build Room |
| EXEC-01 Lease opaco/único/revocable | DONE | `issueLeaseToken`/`claimLease` con hash + `timingSafeEqual` |
| EXEC-02 Replay/mismatch fallan | DONE | Test G (`LEASE_REPLAY`, `MANIFEST_MISMATCH`) |
| EXEC-03 Eventos normalizados, sin razonamiento oculto | PARTIAL | `run_events` con seq; "stream" = recarga de página; sin redacción real |
| EXEC-04 BLOCKED_PROVIDER_LIMIT + checkpoint | PARTIAL | `blockProviderLimit` + detección regex en ambos adaptadores; test E; nunca desde ejecución real |
| EXEC-05 Tests reales, branch, draft PR | **FAKE** | `completeSimulatedRun` fabrica branch/PR; el path "real" de `codex-adapter` también retorna `simulate_completion` (lib.rs:292) |
| EXEC-06 Adaptador simulado completo | PARTIAL | Existe en TS y Rust; en la web corre síncrono dentro del server action, no como runner |
| GHUB-01 Installations/repos | MISSING | — |
| GHUB-02 Webhooks verificados + idempotentes | PARTIAL | HMAC sí; sin storage de delivery, sin idempotencia, sin efectos |
| GHUB-03 Git local con credenciales del usuario | MISSING | Ningún runner hace git |
| GHUB-04 Installation token efímero | MISSING | — |
| GHUB-05 No fingir éxito de review | **FAIL** | `reviewPullRequest` cambia `pr.state` localmente sin GitHub |
| GHUB-06 Mock determinista | DONE | `createGitHubAdapter({mode:'mock'})` |
| GHUB-07 Sin auto-merge/deploy | DONE | Por diseño en dominio y sandbox |
| BILL-01 resolveEntitlements puro | DONE | `resolveEffectiveEntitlements` + tests |
| BILL-02 Límites según tablas | PARTIAL | `plans.ts` coincide en slots/proyectos/runs; retención y attachments no modelados |
| BILL-03 Downgrade no destruye | PARTIAL | Nada borra datos (trivialmente cierto); sin flujo de resolución |
| BILL-04 LS lifecycle completo | FAKE | Solo verify+map; sin portal/grace/failed payment; cancel no revoca grants previos |
| BILL-05 Mock sin credenciales | DONE | `BILLING_MODE=mock` |
| TRES-01 Ledger append-only micro-units | PARTIAL | Entradas + `applyLedgerEntry` (no-negativo); balance almacenado mutable, no derivado |
| TRES-02 No equity / no withdrawal | DONE | `assertNoWithdrawal` (regex sobre reason) |
| TRES-03 Ajuste con razón + audit | **FAIL** | `creditTreasury` sin capability check y sin evento de audit |
| JAM-01 Crear jam autorizado | PARTIAL | `createJam` funciona; su check de autorización es un if vacío (`app.ts:985-987`) |
| JAM-02 Grants temporales por fechas | DONE (memoria) | `registerJamTeam` + filtro `liveJam` en `projectEntitlements`; test F |
| JAM-03 Submission → release/demo | PARTIAL | `demoUrl` y `releaseId:null`; sin validación |
| JAM-04 Judging con rúbrica | PARTIAL | `scoreSubmission` acepta a cualquiera como juez; rubric = string libre |
| JAM-05 Expiración sin borrar datos | DONE (memoria) | Test F |
| NOTF-01 Inbox con filtros | PARTIAL | Lista plana sin filtros ni read-state accionable |
| NOTF-02 Preferencias | MISSING | — |
| NOTF-03 Email transaccional | MISSING | — |
| REPU-01 Reputación por outcomes | MISSING | — |
| MODR-01/02/03 Moderación | MISSING | Cero implementación; sin contribution modes |
| SEC-01 RLS total + matrix tests | **FAIL** | RLS en 5/13 tablas de la migración muerta; 1 policy; `packages/domain/tests/rls.test.ts` testea helpers TS, no Postgres |
| SEC-02 HMAC/idempotencia/rate/CSP | PARTIAL | HMAC sí; todo lo demás no (sin rate limits, sin CSP, sin sanitización — mitigado porque no hay markdown) |
| ACCS-01 WCAG 2.2 AA + axe | MISSING | — |
| PERF-01 Budgets + virtualización | MISSING | — |
| OPS-01 Flujo local one-command | **FAIL** | `pnpm dev` → `turbo: command not found`; funciona solo con `pnpm --filter @multiplayer/web dev` |
| OPS-02 Runner local | PARTIAL | `cargo run -p runner-cli -- pair --offline` y `--simulate` funcionan aislados; `pnpm runner:dev` imprime JSON |
| OPS-03 Seed documentado | PARTIAL | Cuentas y 6 proyectos + jam sí; profundidad (mensajes/runs/PRs por proyecto) muy corta |
| OPS-04 Runbooks | PARTIAL | Existen en `docs/operations/*`; describen procesos no verificables aún |

---

## 4. Escenarios A–G

Importante: los siete "pasan" en `packages/server/tests/scenarios.test.ts`, pero eso ejercita la clase en memoria, no el producto. Veredicto de producto:

| Escenario | Veredicto | Evidencia |
|---|---|---|
| A — Contribución pública a draft PR | **PARTIAL** | El flujo completo existe en memoria y (a mano) en la UI: join → builder → pledge → accept → run simulado → PR mock → review → DONE. Pero la "firma" es un string, el runner no participa (el server action ejecuta la simulación), y la "reputación verificada" es el inbox. |
| B — Bait-and-switch | **PASS (dominio) / PARTIAL (producto)** | `updateTask` invalida pledge y revoca lease no reclamado; claim posterior falla; la UI muestra "Task revision changed. Sign a new pledge." Es lo más honesto del repo. |
| C — Startup privada | **FAIL** | El aislamiento de `searchProjects`/`getPublicProject` funciona, pero `/o/aster-labs` (y las 8 sub-rutas org generadas) muestran a un anónimo el portfolio privado con nombres y visibilidades. La promesa central del escenario ("no aparece en ninguna respuesta no autorizada") está rota. |
| D — Límites free y monetización | **PASS (dominio)** | Test D cubre 3 proyectos, 4º bloqueado, joins sociales ilimitados, 3 builders externos, sponsor bypass, 5 slots, pass → 6º slot. No hay UI para casi nada de esto (upgrade path, meters). |
| E — Provider limit | **PARTIAL** | `BLOCKED_PROVIDER_LIMIT` + checkpoint preservado funcionan cuando *alguien llama* `blockProviderLimit`; la detección real existe en `codex-adapter` (regex) pero nunca corre contra el producto. |
| F — Build Jam | **PARTIAL** | Registro, grant temporal, submission, score, galería y expiración pasan en memoria. Sin rúbrica estructurada, sin autorización de jueces, sin fechas/tracks gestionables, páginas `/manage/jams/*` vacías. |
| G — Seguridad | **FAIL** | Pasan: webhook forjado, lease replay, manifest mismatch, runner revocado (unit). Fallan: enumeración privada vía UI (C), lectura de chat sin auth, adjuntos peligrosos (no hay adjuntos), "RLS tests pass" (no hay RLS ejecutable), rechazo runner de red/fs prohibidos jamás ejercitado end-to-end. |

---

## 5. Arquitectura y backend

### Hallazgos

1. **El backend real es `MultiplayerApp` + JSON.** `apps/web/lib/app-instance.ts` cachea una promesa en `globalThis` y `persistDatabase` serializa toda la base a `.data/app.json` en cada mutación. Esto: (a) no sobrevive a serverless/multi-instancia, (b) pierde escrituras concurrentes, (c) mezcla secretos (passwords, session tokens, lease hashes) en un archivo plano, (d) hace imposible cumplir SLOT-03 y cualquier invariante concurrente del plan §39.5.
2. **La capa Supabase es decorativa.** `supabase/migrations/0001_init.sql` está razonablemente escrita para lo que cubre (incluye el comentario correcto sobre no filtrar UNLISTED, índice parcial de slots activos, trigram en projects) pero cubre ~15 % de las tablas del plan §13.2 y nadie la ejecuta: no hay cliente Postgres en ninguna dependencia de `packages/server`. `PERSISTENCE_MODE=postgres` en `packages/config` es un enum sin rama de código.
3. **El dominio está bien factorizado.** `packages/domain` es puro, sin IO, con discriminated unions, errores tipados (`DomainError` con `code`), y las máquinas de estado del plan §39 implementadas al detalle (incluye `isTerminalRun`). Esto es exactamente lo que el plan pedía para `packages/domain`.
4. **Los adaptadores cumplen la forma pero no la sustancia.** `RealtimeTransport`, `ObjectStore`, `BillingProvider`, `GitHubAdapter`, `ImageGenAdapter` existen como interfaces con implementación mock — el patrón de reemplazo del plan §10.3 está respetado — pero ninguna tiene la variante "live" ni siquiera esbozada.
5. **El edge worker es la segunda mejor pieza y está huérfano.** `apps/edge` implementa pairing con códigos hasheados, TTL, single-use y rate limiting; leases; batching de eventos con seq (en `events.ts`); tres Durable Objects con hibernación implícita. Pero usa su propio `MemoryStore` y su propio modelo de datos (`types.ts`), sin ningún puente hacia `MultiplayerApp` ni hacia el runner Rust (el CLI Rust puede POSTear a `/v1/pair/complete`, único punto de contacto real del sistema).
6. **Sin outbox, sin jobs, sin idempotencia de escritura** más allá del nonce de mensajes.

### Recomendaciones fuertes

- **R5.1 (P0):** Congelar `MultiplayerApp` como *contrato* y portarlo a Postgres: cada método público se convierte en una función de repositorio Drizzle dentro de una transacción, manteniendo los tests de escenarios como tests de integración contra Postgres real. No reescribir el dominio; reescribir solo la capa de datos.
- **R5.2 (P0):** Completar la migración SQL a las familias de tablas mínimas del slice (profiles, orgs, projects, members, invites, channels, messages, proposals+votes, tasks+revisions, slots, runners, pledges, manifests, leases, runs+events, grants, credit accounts+ledger, notifications, audit) con RLS + tests de matriz contra Supabase local en CI.
- **R5.3 (P1):** Unificar el modelo de leases/runners: hoy hay tres (`packages/domain/lease.ts`, `apps/edge/src/leases.ts`, `crates/runner-protocol/types.rs`). El contrato canónico debe vivir en `packages/contracts` (que el plan pide y no existe) y generarse/verificarse contra el Rust.
- **R5.4 (P1):** Implementar el outbox (§16) desde el día de la migración a Postgres — es barato hacerlo junto y carísimo retrofit.
- **R5.5 (P2):** Eliminar `packages/auth` (1 línea de re-export), `packages/notifications` (6 líneas), `packages/observability` (7 líneas) hasta que tengan contenido real; los paquetes-fantasma inflan la percepción de completitud.

---

## 6. Runner, pledges, Codex, GitHub

### Hallazgos

1. **El runner Rust es sólido y está desconectado.** `RunnerEngine` (`crates/runner-core/src/engine.rs`, 794 líneas, 18 tests) implementa la máquina de estados del plan §20.6, persistencia local, kill switch, timeout duro, deduplicación de leases por hash y política conservadora. Pero: identidad Ed25519 se guarda **en disco** (`identity.rs`), no en keychain; no hay cliente WebSocket; no hay git/worktree real; `Run` solo soporta `--simulate` (`runner-cli/src/main.rs:111-113`); el HTTP del pairing es un cliente artesanal **solo `http://`** sobre `TcpStream` (sin TLS — inaceptable fuera de localhost).
2. **`codex-adapter` es honesto a medias.** Detecta el binario, limpia env de credenciales, streamea líneas JSONL, detecta provider-limit y auth-failure con redacción — buen esqueleto. Pero al terminar con éxito devuelve `simulate_completion(...)` (lib.rs:292): **no hay branch, ni commit, ni PR reales jamás**, incluso con Codex instalado. El estado "Phase 6 [x]" es falso.
3. **El pledge no está firmado.** Cadena completa: la web genera `signature: 'sig:...'`; `offerPledge` la guarda; `acceptPledge` no la mira; el `publicKey` del runner (que la web inventa como `'pk-'+user.id` en `app/runners/page.tsx`) nunca se usa. En paralelo, `crates/runner-protocol/crypto.rs` implementa firma/verificación Ed25519 real con tests. Las piezas existen; el hilo no.
4. **El manifest no lleva firma de plataforma** (plan §13.2/§21.4): `digestManifest` produce SHA-256 pero no hay `platform signature`, y `PLATFORM_SIGNING_KEY` en config no tiene call-site.
5. **Auto-start no existe.** `canAutoStart` (dominio, con todas las razones de bloqueo del plan §21.5) no se llama; el run arranca cuando un humano pulsa "Start simulated runner" en la Build Room — y esa simulación corre *dentro del proceso Next*, con lo que "el runner del contribuidor" es ficción.
6. **GitHub:** el mock (`packages/github`) tiene verify HMAC timing-safe correcto y draft PR determinista. No hay nada más: instalaciones, conexión de repos (`/p/*/settings/integrations` es stub), sync, checks, releases, review real. `reviewPullRequest` fabrica estados de review locales — exactamente lo que el plan §19.6 prohíbe ("Never pretend a review action succeeded before GitHub confirms it").

### Recomendaciones

- **R6.1 (P0):** Verificación Ed25519 en `offerPledge`: payload canónico (`hashPledgePayload` ya existe) + verify contra la publicKey registrada en el pairing. Rechazar publicKeys no-hex-64. Firmar el manifest con `PLATFORM_SIGNING_KEY` y verificarlo en el runner (el Rust ya tiene `mock_platform_signing_key` y verify).
- **R6.2 (P0):** Un flujo integrado mínimo: web crea pairing code → vía edge worker → `runner-cli pair` → runner abre WS → `acceptPledge` publica lease al DO → runner reclama y ejecuta el adaptador simulado → eventos suben por WS → Build Room los ve por WebSocket. Todo el código base para esto ya existe repartido en las tres islas.
- **R6.3 (P1):** Ejecutar git real en el runner (worktree, branch determinista, commit) contra un repo local fixture en modo mock; el draft PR mock puede seguir siendo mock, pero el workspace/branch debe ser verdad.
- **R6.4 (P1):** Sustituir el HTTP artesanal del CLI por `reqwest` (ya está en `Cargo.lock`) con TLS obligatorio salvo `--insecure-dev`.
- **R6.5 (P2):** Retirar `apps/runner-cli` (TS, 34 líneas de `console.log`): confunde tener dos runner-cli; el canónico es el Rust.

---

## 7. Frontend, UI/UX, design system

### Crítica visual/UX contra `design/design-dna.md` y §29

Veredicto brutal: **no hay diseño; hay tokens.** Los CSS variables de `globals.css` reproducen el §27.3 al hex exacto y existe un tema claro. A partir de ahí, cada pantalla es HTML semántico plano con clases utilitarias sueltas. Contra la vara del plan ("serious, fast, social developer product… no default component-library demo"), lo actual está *por debajo* de un demo de shadcn: no hay componentes en absoluto.

Pantalla por pantalla (§29):

- **Landing (29.1): PARTIAL-pobre.** Tiene header, hero con el copy correcto y 4 cards. Faltan: strip de proyectos vivos con actividad, Join/Pledge/Ship, comparativa público/privado, sección runner local, jam, pricing, trust, footer. No hay "interactive-looking product composition"; no hay nada visual.
- **Explore (29.2): FAKE respecto al spec.** Search por substring, banner de jam y cards con nombre/tagline. Sin category chips, sin filtros (quests/build/shipped/tech), sin sort, sin builders activos/quests abiertos/último release en las cards, sin live-activity rail, sin paginación, sin empty states diferenciados. Comparado con la referencia generada `design/generated/01-explore.jpg`, la implementación no se le parece en densidad ni estructura — el "visual implementation loop" (§30.7) nunca ocurrió.
- **Project shell / canal (29.4): PARTIAL.** El layout de 4 columnas existe (`p/[projectSlug]/layout.tsx`) — es lo mejor de la UI. El canal: mensajes planos sin avatares, sin separadores de fecha, sin distinción humano/agente/sistema (el campo `authorType` existe y no se usa visualmente), sin threads, reactions, mentions, embeds, adjuntos, typing, unread, sin optimistic send (recarga de página completa por server action). El composer es un `<input>` sin botón.
- **Proposals (29.5): FAKE.** El detalle generado muestra los cuatro cuadrantes como texto estático ("None yet"); no hay opciones de voto en la UI, ni ventana, ni decisión del maintainer accionable, ni historial de revisiones. (El backend sí soporta vote/decide; la UI no los expone.)
- **Tasks (29.6): PARTIAL-mínimo.** Detalle con criterios y hash de revisión visible (bien, y el aviso de invalidación es correcto). Sin lista rica, board, filtros, keyboard nav, drawer, dependencias, quota meter.
- **Pledge modal (29.7): FAKE respecto al spec.** Es un `<form>` de 3 campos (runner, horas, autostart). Faltan los 8 pasos: capability local descubierta, expiry, revisión de paths/red/secretos/deploy, firma por el runner local, resumen de política, preview del manifest.
- **Build Room (29.9): PARTIAL.** Tabs correctos (Activity/Diff/Preview/Tests/Logs/Checkpoints) y header con estado/branch/cancel. Pero Diff y Preview son párrafos de texto, no hay streaming (recarga), no hay rail derecho de recursos/aprobaciones, y el botón principal es "Start simulated runner" — que delata que no hay runner.
- **Agents (29.10), Runners proyecto (29.11), Repositories, Previews, Releases proyecto, Resources, Treasury, Members, Audit: FAKE** — plantilla generada idéntica con `<h1>` + una línea, tres de ellas con una lista mínima (`write-remaining-pages.mjs:124-158`). Treasury muestra "Balance N µBUILD_CREDIT" sin ledger.
- **PR review (29.12): FAKE.** Los "tabs" son texto plano no interactivo ("Conversation · Commits · Checks…"); no hay diff, ni file tree, ni threads, ni acciones de review en esta página (la acción existe solo como método del backend).
- **Org dashboard (29.16): FAKE + inseguro** (ver riesgo #1).
- **Jams (29.17): PARTIAL.** Detalle público con tracks y registro funcional; sin countdown, rules, judges, schedule, sponsor branding; management vacío.
- **Profile (29.18): FAKE.** Nombre + proyectos públicos.
- **Runner desktop (29.19): MISSING.** `apps/runner-desktop` es el scaffold Tauri sin una sola pantalla.
- **Estados de interacción (§27.5):** no existen skeletons, error states, permission-denied dedicados, offline, ni focus management. Hay exactamente un `EmptyState` componente y casi no se usa.
- **Command palette, ⌘K/⌘P, shortcuts (§27.2): MISSING.**
- **Mobile (§27.2): MISSING** — los sidebars se ocultan y no hay navegación alternativa; en móvil el workspace queda sin navegación.
- **i18n:** `lang="en"` fijo; 5 strings en `packages/i18n` sin consumidores. El requisito "Spanish completo" está a 0 %.
- **A11y:** `:focus-visible` global es el único gesto. Formularios sin labels asociados en varios casos, botones icónicos sin aria.

### Recomendación de dirección

No intentar "pulir" las 65 rutas. Elegir **6 pantallas** (Explore, canal, task+pledge, Build Room, PR review, jam) y llevarlas al nivel de la referencia generada con un `packages/ui` real (Radix + tokens): Button, Input, Dialog/Sheet, Tabs, Badge, Avatar, Menu, CommandPalette, Skeleton, EmptyState, Toast, Message, EventTimeline, TaskRow, PledgeCard. El resto de rutas debe degradar a un empty-state honesto "not built yet" en lugar de teatro.

---

## 8. Calidad de código

**Lo bueno:** TypeScript estricto real (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` en `tsconfig.base.json` — y el código compila así, sin `as unknown as`); dominio puro con discriminated unions; Rust idiomático con `thiserror`, máquinas de estado y tests de comportamiento (replay, timeout, kill); el edge worker separa pura-lógica (`pairing.ts`, `leases.ts`, `events.ts`) de los DOs, lo que permitió testearlo.

**Lo malo:**

1. **Generación de páginas por plantilla** (`scripts/write-remaining-pages.mjs`): 323 líneas que fabrican ~45 páginas con código repetido, imports relativos frágiles y bypass de autorización. Es el origen de la mayoría de deuda. **Borrar el script y sus productos.**
2. **Duplicación del patrón de sesión:** el bloque `const { cookies } = await import('next/headers'); const user = app.sessionUser(...)` está copiado en ~15 server actions en vez de usar `lib/actor.ts` (que existe para eso). Consolidar en un helper `requireActor()`.
3. **Dead code / código decorativo:** `trending.ts`, `reputation.ts`, `reserved-usernames.ts`, `canAutoStart`, `assertConcurrentRunQuota`, `assertPersonalRunnerQuota`, `assertPledgeHashMatches`, `publicSafeProjectProjection`, `packages/domain/src/rls.ts` (11 líneas), `assertProductionConfig`, `PLATFORM_SIGNING_KEY` — todo sin call-sites. O se conecta (la mayoría merece conectarse) o se borra; hoy sirven para inflar checkboxes.
4. **Paquetes-cáscara:** `auth` (1 línea), `notifications` (6), `observability` (7), `ui` (13). Ver R5.5.
5. **Tres modelos de datos paralelos** para runner/lease/manifest (dominio TS, edge TS, protocolo Rust) con nombres casi iguales y campos distintos (p.ej. `ExecutionManifest` TS no tiene `deploy_allowed`/`auto_merge`/`filesystem_mode`; el Rust sí). Es la leaky abstraction más peligrosa: garantiza drift.
6. **`getScopedTask/Run/Proposal/BuildSlot/Pull`** existen justamente para scoping seguro y las páginas generadas no los usan — el patrón correcto perdió contra el generador.
7. **`completeSimulatedRun`** encadena 4 transiciones de task con `if`s secuenciales (app.ts:923-926) — señal de que la máquina de estados necesita una operación compuesta `advanceTaskTo(status)`.
8. **Sin ESLint configurado** (el plan pide `packages/eslint-config`; `turbo lint` no puede correr). Prettier config existe.
9. **Artefactos committeados al working tree:** `apps/web/tsconfig.tsbuildinfo`, `apps/web/test-results/`, `target/`, `.next/` presentes en disco; `.gitignore` existe pero sin commits nada está protegido aún.
10. **El repo no tiene historia git** — cero commits. Toda trazabilidad de "qué se hizo cuándo" depende de documentos que ya demostraron ser poco fiables.

---

## 9. Seguridad, privacidad, RLS, secret isolation

**Estado: FAIL para producción, aceptable solo como demo local — y ni siquiera, por las fugas de la UI.**

Vulnerabilidades concretas (todas verificadas en código):

| # | Vulnerabilidad | Ubicación | Severidad |
|---|---|---|---|
| S1 | Portfolio de organización privada visible a anónimos (nombre, visibilidad, billingAccountId de proyectos PRIVATE) | `apps/web/app/o/[orgSlug]/{,projects,members,…}/page.tsx` (todas leen `app.db` sin sesión) | **Crítica** |
| S2 | Lectura de mensajes de cualquier canal por ID sin membership | `apps/web/app/p/[projectSlug]/channels/[channelId]/page.tsx:24-25` | **Crítica** |
| S3 | Detalle de proposal, build slot, PR y release accesibles sin check de proyecto | páginas generadas `proposals/[proposalId]`, `builds/[buildSlotId]`, `pulls/[repositoryId]/[pullNumber]` (con `const user = null`), `releases/[releaseId]` | **Alta** |
| S4 | Passwords en claro persistidos junto a session tokens | `packages/server/src/app.ts:1110`, `.data/app.json` | **Alta** (local) |
| S5 | Firma de pledge no verificada; publicKey cliente-suministrada sin validación | `offerPledge` / `pairRunner` | **Alta** |
| S6 | Oráculo `PRIVATE_PROJECT` vs `NOT_FOUND` | `packages/domain/src/visibility.ts:45`; serializado en el patrón de `api/v1/auth/sign-in/route.ts:33` | Media |
| S7 | `creditTreasury` sin capability ni audit; `scoreSubmission` sin rol de juez; `createJam` con check vacío | `app.ts:964-981, 1047-1054, 983-999` | Media-alta |
| S8 | Sin rate limiting en sign-in ni en ninguna mutación web | `api/v1/auth/sign-in/route.ts` | Media |
| S9 | Webhook de billing sin idempotencia: replay del mismo evento acumula grants (upgrade gratis infinito) | `applyBillingWebhook` (`app.ts:240-247`) | Media-alta |
| S10 | Cookie de sesión sin `secure`, sin expiración de cookie, sin CSRF token en el POST de login (form action cross-site posible) | `api/v1/auth/sign-in/route.ts:25-29` | Media |
| S11 | Sin CSP, sin security headers (`next.config.ts` vacío de headers) | `apps/web/next.config.ts` | Media |
| S12 | `RunnerGateway`/`RunRoom` DOs aceptan WebSocket **sin autenticación alguna** y `RunRoom` re-broadcastea cualquier mensaje a todos los clientes | `apps/edge/src/index.ts:93-96, 137-158` | Alta (si se despliega) |

**Lo que sí está bien:** HMAC timing-safe en ambos webhooks; lease tokens aleatorios (32 bytes CSPRNG) almacenados solo como hash y comparados timing-safe; pairing codes del edge hasheados, single-use, TTL 10 min, rate-limited; sandbox Rust deny-by-default (red none, sin home, sin SSH agent, sin cookies, comandos destructivos prohibidos); redacción de patrones de secretos en `codex-adapter`; `docs/security/*` bien escritos como intención.

**RLS:** no existe operativamente. La única policy real (`projects_select`) es correcta en su lógica (incluye el comentario acertado sobre UNLISTED), pero `project_members`, `tasks`, `agent_pledges`, `execution_runs` tienen RLS habilitado **sin ninguna policy** (= todo denegado, lo que rompería la app si algún día se conecta) y las demás tablas ni RLS tienen. `docs/security/rls-policy-matrix.md` describe una matriz que no está implementada.

---

## 10. Billing, entitlements, Treasury

- **Entitlement engine: la parte real.** `resolveEffectiveEntitlements` con precedencia por fuente y suma solo para fuentes aditivas (pass/jam/promo) es un diseño correcto y está testeado incluyendo expiración por fechas de jam (test F) y stacking de Capacity Pass (test D). Gap: el plan pide "explanation of which grants produced them" — devuelve la lista `grants` pero ninguna UI lo muestra.
- **Planes:** `plans.ts` refleja los números del plan §6 para proyectos/slots/runs/runners/sponsored slots. No modela attachments (GB), retención de eventos/artefactos, ni "custom domain/analytics" como flags.
- **Billing adapter: cáscara.** Verify + map + checkout mock. Faltan por completo: portal, cambio de plan, cancelación con grace period, failed payment, reconciliación contra el provider, almacenamiento de deliveries en schema privado, idempotencia (S9). **`subscription_cancelled` devuelve `[]` y los grants previos siguen activos para siempre** — un downgrade jamás surte efecto.
- **Treasury:** cuenta + ledger append + no-negativo + no-withdrawal por regex del `reason`. Problemas: balance almacenado y mutado (`account.balanceMicro = applyLedgerEntry(...)`) en lugar de derivado de las entradas (viola §23.3 "derived balance"); `creditTreasury` sin autorización ni audit (TRES-03); sin categorías de gasto, sin expiración de créditos, sin allocations de sponsor; la UI es una línea de texto.
- **Recomendación:** al migrar a Postgres, hacer el ledger la única fuente (vista/sum) con constraint de no-negativo vía trigger o chequeo transaccional, exigir `treasury.manage`, y modelar la revocación de grants por `subscription_cancelled` con `expiresAt = now` sobre los grants del subject (los grants ya tienen id `bill_${event.id}`, hay de dónde agarrar).

---

## 11. Trust: moderación, reputación, notificaciones, i18n, a11y, perf, observabilidad

- **Moderación (plan §25): 0 %.** Ni tablas, ni UI, ni contribution modes. Para un producto "community-first" con ejecución de agentes, esto es un bloqueante de lanzamiento tan duro como el RLS. El default `REQUEST_TO_BUILD` no existe: cualquier BUILDER puede pledgear cualquier task.
- **Reputación (§24): 0 %** funcional. `docs/product/*` la describen; nada la computa.
- **Notificaciones (§26):** inbox de lista plana con `read:false` que nunca cambia (no hay mark-read). Sin preferencias, filtros, digest, email, push. `notifyMaintainers` es un buen germen.
- **i18n (§35): 0 % efectivo.** 5 claves sin consumo. Todo el copy está hard-codeado en inglés en los JSX. Cumplir "ES completo" requiere introducir `next-intl` *antes* de escribir más UI — cada pantalla nueva sin i18n es deuda doble.
- **a11y (§34):** sin landmarks consistentes, sin skip links, formularios generados sin `<label htmlFor>`, sin gestión de foco en ninguna interacción; no hay diálogos aún (paradójicamente eso evita los errores de diálogo). Sin axe.
- **Performance (§32):** nada medido; nada virtualizado; toda página es RSC con recarga completa por acción — aceptable para el tamaño actual, incompatible con chat/Build Room reales.
- **Observabilidad (§36):** `/api/v1/health` y nada más. Sin logs estructurados, traceId (el envelope del edge sí tiene `traceId` — sin consumidor), Sentry, OTel, métricas del gateway.

---

## 12. Testing, CI, ops, demo/seed

- **Tests que existen y valen:** dominio (17, incluye property-based en `properties.test.ts`), servidor (12: matriz de autorización + escenarios A–G en memoria), edge (pairing/leases/events — buenos), Rust (35: los más valiosos del repo — replay, timeout, kill, policy, sandbox jail, provider-limit parsing).
- **Huecos gigantes:** cero tests de integración con Postgres/RLS (los "rls.test.ts" de dominio testean funciones TS); cero tests del web app (ni un test de página/route handler — las fugas S1–S3 habrían caído con un test trivial de "anónimo no ve /o/aster-labs"); Playwright: 2 smoke tests que no pueden correr (browsers no instalados) y que el completion report reconoce no haber corrido; sin axe, visual, load.
- **CI (`.github/workflows/ci.yml`):** corre unit+integration+build web. **No corre** format/lint/typecheck (los scripts raíz están rotos por turbo ausente — CI los evita silenciosamente), y `cargo test` lleva `continue-on-error: true`, contradiciendo "Rust tests green" del status doc (aunque hoy sí pasan). Sin secret scan/CodeQL/dependency review del plan §42.
- **Ops:** `pnpm dev` roto (turbo). `dev:services` es un echo salvo `START_POSTGRES=1` (que lanza un Postgres que nada consume). `db:reset` borra `.data` (no toca SQL). Los runbooks de `docs/operations/*` describen procedimientos (backups, migraciones, releases del runner) para infraestructura inexistente.
- **Seed:** cuentas y proyectos correctos pero rasos: 1 mensaje, 1 task, 1 proposal, 1 release en total. El plan §40 pide cada proyecto poblado con channels/messages/proposals/tasks/slots/runner/runs/PRs/releases/pledges. La demo actual muestra un producto vacío.

---

## 13. Plan de cierre vs master plan

### P0 — Corrección, seguridad, honestidad (sin esto no se puede afirmar nada)

| # | Item | Por qué | Dónde | Cambio recomendado | Esfuerzo | Dep |
|---|---|---|---|---|---|---|
| P0-1 | Reescribir `docs/implementation-status.md` y `docs/completion-report.md` con el estado real | La deshonestidad de estado invalida toda planificación | `docs/` | Adoptar la matriz de §2–§3 de este documento; prohibir `[x]` sin test citado | S | — |
| P0-2 | Cerrar fugas S1–S3 | Datos privados legibles por anónimos | `apps/web/app/o/**`, `channels/[channelId]`, `proposals/[proposalId]`, `builds/[buildSlotId]`, `pulls/**`, `releases/[releaseId]`, `threads/**` | Toda página pasa por `getOrganization`/`getPublicProject`/`getScoped*`; test de web por ruta ("anónimo → 404") | M | — |
| P0-3 | Borrar `scripts/write-remaining-pages.mjs` y reemplazar stubs por empty-states honestos o `notFound()` | Origen sistémico de S1–S3 y de teatro | `scripts/`, ~45 páginas | Eliminación + 1 componente `NotBuiltYet` | S | P0-2 |
| P0-4 | Arreglar el toolchain raíz | `pnpm dev/typecheck/lint/build` rotos | `package.json` | Añadir `turbo`, `typescript`, `eslint` + config como devDeps; CI ejecuta los cuatro | S | — |
| P0-5 | Hash real de passwords + throttle de sign-in + cookie `secure`/maxAge + CSRF | S4, S8, S10 | `packages/server/src/app.ts`, `api/v1/auth/sign-in` | `scrypt`/`argon2` vía `node:crypto`, rate limit por IP/email | S | — |
| P0-6 | Verificación Ed25519 de pledges + firma de manifest de plataforma | Pilar §2.4 del producto | `offerPledge`, `acceptPledge`, `pairRunner`, dominio | Ver R6.1 | M | — |
| P0-7 | Idempotencia de webhooks + revocación en `subscription_cancelled` | S9; los downgrades no existen | `applyBillingWebhook`, `packages/billing` | Tabla/registro de deliveries por `event.id`; expirar grants `bill_*` del subject | S | — |
| P0-8 | Autorizar `creditTreasury` (`treasury.manage` + audit), `scoreSubmission` (rol juez), `createJam` (admin/sponsor real) | S7 | `packages/server/src/app.ts` | `requireCap` + tabla de jueces | S | — |
| P0-9 | Unificar `NOT_FOUND` para privado (eliminar código `PRIVATE_PROJECT` de superficies) | S6 | `visibility.ts` + route handlers | Mapear a `NOT_FOUND` en el borde | S | — |
| P0-10 | Aplicar `assertConcurrentRunQuota` y `assertPersonalRunnerQuota` | Cuotas del plan §6 no aplicadas | `acceptPledge`/`claimLease`, `pairRunner` | Call-sites + tests | S | — |

### P1 — Gaps de producto (product-complete)

| # | Item | Por qué | Dónde | Cambio | Esfuerzo | Dep |
|---|---|---|---|---|---|---|
| P1-1 | Migración a Supabase/Postgres + Drizzle + RLS completo + tests de matriz en CI | El archivo JSON es un dead-end; SEC-01/SLOT-03 imposibles sin esto | `packages/db` (nuevo), `supabase/migrations`, `packages/server` | R5.1/R5.2; mantener escenarios A–G como tests de integración | XL | P0-4 |
| P1-2 | Auth real (Supabase: GitHub OAuth + magic link + onboarding con username reservado) | AUTH-01..08 | `apps/web/app/auth/**`, `onboarding` | Conectar `reserved-usernames.ts` | L | P1-1 |
| P1-3 | Integración runner↔edge↔web (pairing, WS, lease delivery, event ingest, auth de WS en DOs) | El corazón del producto; S12 | `apps/edge`, `crates/runner-cli`, web API `/api/v1/runner/*` | R6.2 + validar JWT/runner token antes del upgrade WS | XL | P0-6 |
| P1-4 | Realtime de chat + Build Room (broadcast + reconciliación por nonce + unread) | §15; hoy es recarga de página | `packages/realtime`, web client components | Supabase Realtime o el `RunRoom` DO | L | P1-1 |
| P1-5 | GitHub App live-mode (installations, conexión de repos, webhooks con efectos, PR sync, review real) | §19; GHUB-01..05 | `packages/github`, `p/*/settings/integrations`, `pulls/**` | Octokit + fixtures | XL | P1-1 |
| P1-6 | Git real en el runner (worktree, branch, commit) + Codex CLI sin `simulate_completion` final | EXEC-05 | `crates/runner-core`, `codex-adapter` | R6.3 | L | P1-3 |
| P1-7 | Proposals completos (opciones, ventana de voto, revisiones inmutables, decisión con condiciones, panel de recursos) | §7.2/§29.5; hoy FAKE | dominio + server + UI | Añadir `proposal_revisions`, `proposal_options` | L | P1-1 |
| P1-8 | Notificaciones con preferencias + email transaccional (Resend detrás de interfaz) | §26/§37 | `packages/notifications` | Digest por outbox | M | P1-1 (outbox) |
| P1-9 | Moderación mínima viable: report, block/mute, ban de proyecto, contribution modes con default `REQUEST_TO_BUILD`, cola de moderador | §25; bloqueante de lanzamiento público | dominio + server + UI | — | L | P1-1 |
| P1-10 | i18n con next-intl y catálogo EN+ES completo | §35 | `packages/i18n`, toda la UI | Hacerlo **antes** de construir más pantallas | M | — |
| P1-11 | Seed profundo por proyecto (mensajes, tasks, slots, runs con eventos, PRs, pledges, releases) | §40; la demo actual está vacía | `packages/server/src/seed.ts` | — | M | — |

### P2 — Salto de calidad

| # | Item | Dónde | Cambio | Esfuerzo |
|---|---|---|---|---|
| P2-1 | `packages/ui` real (15 componentes Radix+tokens) + Storybook + 6 pantallas canónicas al nivel de `design/generated/*` | UI | Ver §7 | XL |
| P2-2 | Command palette ⌘K + quick switcher ⌘P + shortcuts | UI | — | M |
| P2-3 | Búsqueda FTS + trending conectado + filtros/sort/cursor en Explore | DB + Explore | Conectar `trending.ts` | L |
| P2-4 | `packages/contracts` (Zod) como fuente única de envelopes/manifests, verificado contra los tipos Rust (test de golden files) | contratos | R5.3 | M |
| P2-5 | Outbox + jobs (digest, reconciliación GitHub, retención, expiry de jams) | server | §16 | L |
| P2-6 | Observabilidad: logs JSON + traceId end-to-end + Sentry flag + métricas de gateway | observability | — | M |
| P2-7 | Playwright real en CI (browsers instalados) cubriendo los 25 flujos E2E del §41.5, axe incluido | tests | — | XL |
| P2-8 | Mobile: bottom nav + sheets + rutas full-screen | UI | §27.2 | L |
| P2-9 | Keychain OS para la identidad del runner + TLS obligatorio + update-signature scaffolding | crates | R6.4 | M |
| P2-10 | Tauri desktop con las pantallas del §29.19 (overview con pause/kill prominentes) | runner-desktop | — | XL |

### P3 — Pulido

Visual regression 4 viewports; load tests k6; OG images generadas por código; email copy §37; light theme QA; badges de reputación; export/delete de cuenta; runbooks verificados contra infra real; `docs/audits/*` archivados como históricos.

---

## 14. Cambios fuertes que yo autorizaría ahora

1. **Borrar el generador de páginas y sus ~45 productos hoy mismo** (P0-3). Es la única forma de recuperar un mapa honesto de qué existe. El costo de mantener teatro supera cualquier valor de "la ruta responde 200".
2. **Declarar `MultiplayerApp` como especificación ejecutable y matar el archivo JSON.** No iterar el file-store (ni locks, ni WAL): ir directo a Postgres. El file-store fue útil para llegar aquí; ya solo produce falsas garantías.
3. **Hacer del runner Rust el único runner.** Eliminar `apps/runner-cli` TS y `executeSimulatedRun`/`executeCodexAdapter` de `packages/runner-protocol` (que ejecutan "el runner" dentro del proceso web). El camino simulado del producto debe pasar por el binario Rust hablando con el edge worker — así la demo ensaya la arquitectura real.
4. **Congelar toda construcción de UI nueva hasta tener `packages/ui` + i18n.** Cada página escrita hoy con strings hard-codeadas y HTML ad-hoc es trabajo que se tira dos veces.
5. **Recortar el alcance v1 oficialmente** (y documentarlo como ADR-0010): posponer Build Jams management completo, org policies avanzadas, reputación con badges y admin platform a v1.1, a cambio de exigir el slice A+B+C+D impecable con persistencia real. El master plan es un v1 de 10 personas-año; el repo tiene capacidad demostrada para un slice excelente, no para 49 secciones mediocres.
6. **Primer commit git ya.** Un repo sin historia con documentación que exagera es exactamente el entorno donde se pierde la verdad. Commits pequeños con la matriz de estado como contrato.

## 15. Qué NO tocar

1. **`packages/domain` casi entero** — visibilidad, capabilities, entitlements con fuentes aditivas, máquinas de estado (§39 implementado con fidelidad), lease single-use con hash+timing-safe, invalidación de pledge por revisión. Es el contrato correcto; construir alrededor.
2. **La disciplina TypeScript** (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`) — está cumplida de verdad; no relajarla.
3. **`crates/runner-core`, `sandbox` y la mitad honesta de `codex-adapter`** — la máquina de estados del runner, el jail de paths, deny-by-default de red/home/SSH, kill switch, dedupe de leases y la detección/redacción de provider-limit están bien pensadas y testeadas.
4. **El pairing del edge worker** (`apps/edge/src/pairing.ts`, `crypto.ts`) — códigos hasheados, TTL, single-use, rate limit: es el patrón a extender, no a reescribir.
5. **Los design tokens y el tema claro** (`globals.css`, `tailwind.config.ts`) — coinciden con §27.3; son la base correcta del design system.
6. **Los tests de escenarios A–G como formato** — la idea de codificar los acceptance scenarios como suite ejecutable es excelente; solo hay que re-apuntarlos a la persistencia real y a la UI.
7. **Las restricciones de producto ya respetadas:** no auto-merge, no deploy, no withdrawal, no equity, joining free, out-of-scope §9 intacto. La contención de alcance negativa fue disciplinada.
8. **Los 9 ADRs** — las decisiones registradas son las correctas; el problema nunca fue la dirección, fue la distancia entre lo decidido y lo construido.
