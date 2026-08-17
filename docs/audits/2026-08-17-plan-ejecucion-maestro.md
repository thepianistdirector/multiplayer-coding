# MULTIPLAYER — Plan de ejecución maestro (documento unificado 3)

**Fecha:** 2026-08-17
**Fuentes fusionadas:**

1. `docs/audits/2026-08-16-master-plan-gap/00-informe-unificado.md` (20 auditorías Grok 4.6)
2. `docs/reviews/2026-08-16-unified-audit-and-100-plan.md` (Fable 5 + GPT 5.6 Sol)

**Autoridad de producto:** `MULTIPLAYER_COMPREHENSIVE_CODEX_BUILD_PROMPT.md`
**Propósito:** este documento es la orden de trabajo ejecutable. Cada tarea tiene: objetivo, qué hacer exactamente, archivos, cómo debe ser el código, y tests a construir. Un agente implementador debe poder ejecutar cada work package sin leer las auditorías originales.

**Regla de fusión aplicada:** si un informe marca un ítem peor que el otro, gana el peor. Ambos informes coinciden en el diagnóstico (~20–32% real) y en el orden: **primero Ola 0** (honestidad + fugas + fail-closed + toolchain), después persistencia real (Postgres/RLS), después el resto.

---

## 0. Estado real del repo (verificado 2026-08-17)

- Runtime real: `MultiplayerApp` (`packages/server/src/app.ts`, 1117 líneas, ~61 métodos públicos) + file store `.data/app.json` (`packages/server/src/persist.ts`, singleton en `apps/web/lib/app-instance.ts`).
- 81 `page.tsx` en `apps/web/app/`; **68 generadas** por `scripts/write-remaining-pages.mjs`, la mayoría shells sin datos ni autorización.
- Edge (`apps/edge`): Durable Objects `PairingHub`/`RunnerGateway`/`RunRoom`, **fail-open** (`requireRunner` solo valida si el header existe; `POST /v1/leases` sin auth; CORS `*`).
- Rust (`crates/*`): protocolo/policy/sandbox con tests reales, pero CI los corre con `continue-on-error: true`.
- Git: **cero commits**. `package.json` raíz sin devDependencies (los scripts llaman `turbo`/`prettier` que no están instalados).
- Passwords: `hashPassword = 'local:' + password` (plaintext) en `packages/server/src/app.ts:1110`.
- `assertProductionConfig`, `canAutoStart`, `assertConcurrentRunQuota`, `assertPersonalRunnerQuota`, `computeTrendingScore`, `reserved-usernames`: definidos, **cero call-sites**.
- `creditTreasury` (app.ts:964), `createJam` (app.ts:983), `applyPlan` (app.ts:666): **sin check de capability efectivo**.

## Reglas globales para todo implementador

1. **No tocar** (construir alrededor, §2 del informe Fable+Sol): `packages/domain` (visibilidad, capabilities, entitlements, state machines, lease hash), crates Rust, pairing del edge (`pairing.ts`, `crypto.ts`), tokens de diseño, ADRs 0001–0009, formato de tests A–G.
2. TypeScript `strict` se mantiene. Cero `any` nuevos, cero `@ts-ignore` nuevos.
3. Toda mutación de dominio pasa por `requireCap`/`assertCapability`. Toda lectura scoped pasa por `requireView`/`getScoped*`/`getOrganization`/`getPublicProject`.
4. Todo error de autorización visible por HTTP/JSON/página se colapsa a **404 genérico** (`NOT_FOUND`), nunca `PRIVATE_PROJECT` ni `FORBIDDEN` que actúe de oráculo.
5. Cada tarea entrega tests: mínimo el caso feliz + el caso negativo (anónimo/outsider → denegado).
6. Prohibido marcar `[x]` en cualquier doc de status sin citar el test que lo prueba (taxonomy de 6 niveles: implemented → integrated → persisted → security-tested → E2E-tested → production-proven).
7. No borrar tests existentes; si un test fija comportamiento inseguro, se actualiza el test junto con el fix y se documenta en el mensaje del cambio.
8. Ejecutar `pnpm test:unit` y `pnpm test:integration` (y `cargo test --workspace` si se tocó Rust) antes de dar por terminado un work package.

---

## OLA 0 — Honestidad, fugas, fail-closed, toolchain (ESTA SESIÓN)

Salida global de la ola: `pnpm dev` arranca; anónimo no ve nada privado por ninguna superficie; edge deniega por defecto; CI bloquea de verdad; docs dicen la verdad; primer commit git.

Se ejecuta en 5 work packages (WP). WP-1..WP-4 son paralelos con archivos disjuntos; WP-5 va después.

---

### WP-1 — Server/domain: caps, passwords, idempotencia, quotas

**Archivos:** `packages/server/**`, `packages/domain/**`, `packages/billing/**`, `packages/github/**`. **No tocar `apps/`.**

#### T1.1 (U0-09 parte server, S4): hash real de passwords

- **Qué:** reemplazar `hashPassword` (`packages/server/src/app.ts:1110`) por scrypt con salt aleatorio usando `node:crypto` (sin dependencias nuevas). Formato: `scrypt:<saltHex>:<hashHex>` (N=16384, r=8, p=1, keylen=64).
- **Cómo:** `hashPassword(password)` genera; añadir `verifyPassword(password, stored)` con `timingSafeEqual`. `signIn` usa `verifyPassword`. Mantener compat de lectura para el formato legacy `local:` **solo si `NODE_ENV !== 'production'`** (los seeds lo usan); mejor aún: migrar `packages/server/src/seed.ts` a `hashPassword` y eliminar todo path `local:`.
- **Tests:** hash distinto para el mismo password (salt); `verifyPassword` true/false; `signIn` con password incorrecto falla; el string almacenado no contiene el plaintext. Actualizar `packages/server/tests/scenarios.test.ts:111` que asume `'local:password123'`.

#### T1.2 (U0-11, S7): `requireCap` en mutaciones abiertas

- **Qué:** exigir capability en `creditTreasury`, `scoreSubmission`, `createJam`, `addJamTrack`, `applyPlan` (todas en `packages/server/src/app.ts`).
- **Cómo:** cada método recibe/usa `actorUserId` y llama `this.requireCap(...)` con la capability correcta del dominio (`treasury.manage` para creditTreasury; permisos de jam-host para createJam/addJamTrack/scoreSubmission; `applyPlan` solo el propio usuario sobre sí mismo o un admin de la org — si no existe la capability en `packages/domain/src/capabilities.ts`, añadirla allí siguiendo el patrón existente). El guard vacío de `createJam` (un `if` sin `throw`) se convierte en check real.
- **Tests:** por cada método, test negativo (outsider/miembro sin cap → throw con code de autorización) y positivo (actor con cap → funciona). Ampliar `packages/server/tests/authorization.test.ts`.

#### T1.3 (U0-13, S9, S17): idempotencia de webhooks + cancel revoca

- **Qué:** (a) `applyBillingWebhook` idempotente por delivery/event id: el replay del mismo evento no apila otro Capacity Pass ni duplica grants; (b) `subscription_cancelled` revoca (expira, no borra) los grants `bill_*`; (c) el webhook de GitHub persiste el delivery id y descarta duplicados.
- **Cómo:** tabla/colección `webhookDeliveries` en el store del server (id, source, receivedAt); si el id ya existe → no-op con resultado `duplicate: true`. Revocación = set `expiresAt`/`revokedAt`, nunca delete (los entitlements son aditivos y auditables).
- **Tests:** replay del mismo webhook de billing → un solo grant; cancel → entitlements vuelven al plan base; replay GitHub → un solo registro. En `packages/billing/tests/webhook.test.ts` y tests del server.

#### T1.4 (U0-14): call-sites de quotas

- **Qué:** conectar `assertConcurrentRunQuota` y `assertPersonalRunnerQuota` (`packages/domain/src/entitlements.ts:139,152`), hoy sin callers.
- **Cómo:** `assertPersonalRunnerQuota` en `pairRunner`; `assertConcurrentRunQuota` en el punto donde un run pasa a activo (`claimLease`/`markRunRunning`, elegir el que representa "run concurrente" según el dominio y documentarlo en un comentario).
- **Tests:** superar la quota → throw tipado; bajo la quota → pasa.

#### T1.5 (U0-19): borrar `computeReputation`

- **Qué:** eliminar `computeReputation` de `packages/domain/src/reputation.ts` y su re-export en `packages/domain/src/index.ts` (el score lineal está prohibido; la reputación v1 será grafo de evidencia en ola 8). Si el archivo queda vacío, borrarlo.
- **Tests:** typecheck del workspace pasa; ningún import roto.

#### T1.6 (S24 parcial): ledger no mutable

- **Qué:** en el store del server, el balance del treasury debe derivarse de las entradas del ledger (función `treasuryBalance(entries)`) en lugar de mantenerse como campo mutable, o al menos recalcularse y asertarse en cada `creditTreasury`.
- **Tests:** créditos consecutivos → balance = suma; una entrada nunca se modifica ni borra.

---

### WP-2 — Web: fugas de autorización, stubs teatrales, sesión, headers

**Archivos:** `apps/web/**`, `scripts/write-remaining-pages.mjs`. **No tocar `packages/`** (los helpers del server ya existen: `requireView`, `getScoped*`, `getOrganization`, `getPublicProject`, `canViewOrganization`). Si falta un helper, crear en `apps/web/lib/`.

#### T2.1 (U0-04): borrar el generador y las páginas teatrales

- **Qué:** borrar `scripts/write-remaining-pages.mjs`. Borrar toda página generada que sea shell sin datos reales ni autorización (las ~50 de `/admin/*`, `/manage/jams/*`, `/app/settings/*`, `/p/[slug]/settings/*`, `/o/[orgSlug]/*` shells, `/search`, `/onboarding`, `/auth/callback` placeholder, etc.).
- **Cómo:** criterio de conservación: la página se queda solo si (a) carga datos reales de `MultiplayerApp` **y** (b) aplica autorización. Las trece páginas hechas a mano (`/`, `/explore`, `/app`, `/auth/sign-in`, `/jams`, `/jams/[jamSlug]`, `/p/[projectSlug]`, tasks, channels, runs, proposals, builds, pulls, `/projects/[projectSlug]`, etc.) se conservan y se corrigen (T2.2). Todo link de navegación (`Shell.tsx`, pages) hacia rutas borradas se elimina o se reemplaza por texto no-link. Ninguna ruta muerta en la nav.
- **Tests:** build de Next pasa (`pnpm --filter @multiplayer/web build`); ningún `<Link>` apunta a una ruta inexistente (test simple que escanea hrefs vs rutas del filesystem, en `apps/web` con Vitest o script de verificación).

#### T2.2 (U0-03, S1–S3): cerrar fugas de lectura

- **Qué:** toda página/dato scoped pasa por el helper autorizado. En concreto: `/o/[orgSlug]/*` usa `app.getOrganization(viewerId, orgSlug)` (Aster invisible para anónimos); `/p/[projectSlug]/channels/[channelId]` verifica membership vía `requireView`/scoped helper antes de renderizar mensajes; proposals/builds/pulls/releases/threads/tasks/runs usan `getScoped*`. Nada lee `app.db` directo desde páginas.
- **Cómo:** cualquier throw de autorización/no-existencia → `notFound()` de Next (404 genérico). Grep obligatorio: ninguna página importa `.db` ni indexa colecciones directamente.
- **Tests:** Vitest de integración contra `MultiplayerApp` + los helpers de página donde sea posible, y al menos un smoke Playwright: anónimo visita `/o/aster-dynamics` (o slug privado del seed) → 404; anónimo visita URL de canal privado → 404.

#### T2.3 (U0-12, S6): matar el oráculo `PRIVATE_PROJECT`

- **Qué:** en todo borde HTTP/JSON/página de `apps/web`, el error `PRIVATE_PROJECT` (o cualquier distinción privado-vs-inexistente) se colapsa a 404/`NOT_FOUND`.
- **Cómo:** helper único `apps/web/lib/not-found.ts` → `throwNotFoundOnAuthError(err)` que mapea los codes de dominio (`PRIVATE_PROJECT`, `FORBIDDEN`, `NOT_FOUND`) a `notFound()`; usarlo en todas las páginas scoped.
- **Tests:** respuesta/HTML idéntico (status y shape) para slug privado vs slug inexistente.

#### T2.4 (U0-17, S23): un solo `requireActor()`

- **Qué:** crear `apps/web/lib/actor.ts` (o rehacerlo) con `requireActor()` (lanza/redirige a sign-in) y `currentActor()` (nullable). Eliminar el copy-paste de `cookies().get('mp_session')` + `app.sessionUser(...)` en los 13 page.tsx con server actions inline; todos importan el helper. `apps/web/lib/session.ts` queda como implementación interna o se fusiona.
- **Tests:** typecheck; grep = cero ocurrencias de `mp_session` fuera del helper y de la route de sign-in.

#### T2.5 (U0-09 parte web, S8, S10): cookie firme, throttle, origin

- **Qué:** (a) cookie `mp_session` con `httpOnly`, `sameSite: 'lax'`, `secure` cuando `NODE_ENV==='production'`, `maxAge` (p. ej. 30 días), `path:'/'`; (b) rate limit del sign-in por IP+email (ventana en memoria: máx 10 intentos / 5 min → 429); (c) verificación de `Origin`/`Host` en el POST de sign-in y en toda route de mutación.
- **Archivos:** `apps/web/app/api/v1/auth/sign-in/route.ts`, helper `apps/web/lib/rate-limit.ts`.
- **Tests:** 11º intento → 429; origin cruzado → 403; cookie con flags correctos en la respuesta.

#### T2.6 (U0-16, S11): CSP y security headers

- **Qué:** en `apps/web/next.config.ts`, `headers()` con: `Content-Security-Policy` (default-src 'self'; script-src 'self' 'unsafe-inline' solo si Next lo exige — documentar por qué; img-src 'self' data: blob:; connect-src 'self'), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, `Permissions-Policy` mínima.
- **Tests:** test de la config o smoke que asserte los headers en `/`.

#### T2.7 (U0-01 parcial): quitar copy mentiroso

- **Qué:** eliminar todo texto "Data is live from the project store" (o equivalente) en páginas que no renderizan esas filas; los settings que dicen persistir sin form pierden ese copy.

---

### WP-3 — Edge fail-closed + runner-cli TS fuera

**Archivos:** `apps/edge/**`, borrar `apps/runner-cli/`. **No tocar `apps/edge/src/pairing.ts` ni `crypto.ts` salvo lo indicado.**

#### T3.1 (U0-10, S12): deny-by-default

- **Qué:** en `apps/edge/src/api.ts` y el router de `index.ts`:
  - `requireRunner` **siempre** exige `Authorization: Bearer <token>` válido; sin header → 401. Aplica a heartbeat, claim, events POST, cancel.
  - `POST /v1/leases` deja de ser público: exige un bearer de plataforma (`PLATFORM_API_TOKEN` en env del worker); si el env no está seteado en producción → el worker rechaza el boot/request (fail-closed).
  - `GET /v1/runs/:id/events` y WS `?runId=` exigen token de viewer o runner (mínimo: bearer válido; el modelo fino llega en ola 4).
  - `POST /v1/pair/start` no acepta `ownerId` arbitrario del body: el owner sale del token autenticado.
  - No devolver el lease completo en claro en endpoints de lectura.
- **Cómo:** helper `requireAuth(request, env, scope)` único; todo endpoint lo llama primero. Respuestas 401/403 sin detalle interno.
- **Tests:** en `apps/edge/test/`: cada endpoint sin auth → 401; con token inválido → 401; con token válido → funciona. Actualizar los tests existentes que asuman acceso anónimo.

#### T3.2 (U0-10, S12): CORS scoped

- **Qué:** reemplazar `access-control-allow-origin: '*'` (`api.ts:13–17`) por allowlist de `env.ALLOWED_ORIGINS` (CSV); origen no listado → sin headers CORS.
- **Tests:** origin permitido → header eco; origin ajeno → sin header.

#### T3.3 (S14): signing seed default prohibido en prod

- **Qué:** si `env.ENVIRONMENT === 'production'` y la signing seed es el default de `wrangler.toml`/vacía → throw al inicializar. Documentar la var en `wrangler.toml` como placeholder no-productivo.
- **Tests:** unit con env simulado.

#### T3.4 (S13): un solo store

- **Qué:** `PairingHub` y `RunnerGateway` no deben mantener stores divergentes de runners/leases. Consolidar en `MemoryStore` compartido por DO id o documentar la reconstrucción de índices al despertar el DO (mínimo: eliminar duplicación de estado que pueda divergir).
- **Tests:** pair → heartbeat → claim en secuencia sobre el mismo estado.

#### T3.5 (U0-07): edge typecheck limpio

- **Qué:** arreglar los errores de typecheck del edge (imports `.ts` con `allowImportingTsExtensions` o quitar extensiones; cumplir `exactOptionalPropertyTypes`). Añadir script `typecheck` al package del edge si falta.
- **Tests:** `pnpm --filter @multiplayer/edge typecheck` (o `tsc --noEmit`) exit 0.

#### T3.6 (U0-20): borrar `apps/runner-cli` (TS)

- **Qué:** eliminar el directorio completo (el runner real es `crates/runner-cli`). Quitar referencias en scripts/README si las hay. El bin duplicado `multiplayer-runner` queda solo en Rust.

---

### WP-4 — Documentación honesta + ADR-0010

**Archivos:** `docs/implementation-status.md`, `docs/completion-report.md`, `.planning/STATE.md`, `README.md`, `docs/adr/`. Solo docs.

#### T4.1 (U0-01): reescribir status

- **Qué:** reescribir los tres archivos para que reflejen **solo lo ejercido**, usando la taxonomy de 6 niveles (implemented / integrated / persisted / security-tested / E2E-tested / production-proven). Fuente de verdad: la matriz de 94 requisitos del informe unificado 2 (§5) y los scores del informe 1. Regla escrita en el propio doc: prohibido `[x]` sin citar el test.
- **Cómo:** `implementation-status.md` = tabla de 94 requisitos con estado real + ola de cierre. `completion-report.md` = solo los 7 escenarios Vitest in-memory como "unit, nivel 1–2", con el disclaimer de que **no** son aceptación §47. `.planning/STATE.md` = fase real (Ola 0 en curso), sin 0% falso ni 100% falso. `README.md` = descripción honesta de prototipo.

#### T4.2 (U0-02): ADR-0010

- **Qué:** `docs/adr/0010-destino-100-secuencia-slice-first.md`: destino = master plan 100% (94 requisitos, A–G como E2E de producto); secuencia = slice A+B+C+D+G antes de amplitud (jams/admin/billing UI); Postgres única autoridad; runner solo Rust; edge fail-closed; prohibido overclaim. Formato consistente con ADRs 0001–0009.

---

### WP-5 — Toolchain, CI, deps, fail-closed de producción (SECUENCIAL, después de WP-1..4)

**Archivos:** `package.json` raíz, `pnpm-lock.yaml`, `.github/workflows/ci.yml`, `packages/eslint-config/` (nuevo), `apps/web/package.json`, `.gitignore`, boot del web.

#### T5.1 (U0-05): toolchain raíz

- **Qué:** añadir como devDeps raíz: `turbo`, `typescript`, `prettier`, `eslint` + `packages/eslint-config` (flat config, TS strict, import rules) consumido por web/edge/packages. Los scripts raíz (`lint`, `typecheck`, `format`) deben ejecutar de verdad.

#### T5.2 (U0-08, S15): patch de vulnerabilidades

- **Qué:** subir Next 15.5.2 al último patch de la 15.x (RCE conocida) y resolver `pnpm audit --audit-level high` a cero o con waivers documentados en `docs/security/audit-waivers.md`.

#### T5.3 (U0-06, parte de U0-15): CI que bloquea

- **Qué:** reescribir `.github/workflows/ci.yml`: jobs `typecheck` (web+edge+packages), `lint`, `format:check`, `unit`, `integration`, `web-build`, `rust` (`cargo test --workspace` **sin** `continue-on-error`), `audit` (`pnpm audit --audit-level high`). Todos blocking.

#### T5.4 (U0-15, S16, S22): production fail-closed

- **Qué:** llamar `assertProductionConfig` (`packages/config/src/index.ts:40`) en el boot del web (`apps/web/lib/app-instance.ts` o `instrumentation.ts`). Los modos `live` no implementados (`GITHUB_MODE=live`, `BILLING_MODE=live`, `STORAGE_MODE=r2`) → throw `unsupported` en producción, warning en dev. Ajustar `packages/config` si hace falta.

#### T5.5 (U0-18): `.gitignore` + primer commit

- **Qué:** `.gitignore` cubre `.next/`, `target/`, `*.tsbuildinfo`, `.data/`, `test-results/`, `node_modules/`. Primer commit lo hace el orquestador al cerrar la ola (no el agente).

---

## OLAS 1–10 (sesiones siguientes)

La especificación completa de las olas 1–10 vive en el informe unificado 2 (`docs/reviews/2026-08-16-unified-audit-and-100-plan.md`, §9), con la matriz de 94 requisitos (§5) y trazabilidad (§13). Resumen de contrato:

| Ola | Objetivo | Hecho cuando |
|---|---|---|
| 1 | Postgres + RLS + Drizzle (`packages/db`) | `PERSISTENCE_MODE=postgres` es el runtime; RLS matrix (anon/member/billing-admin/outsider, incluye Aster) en CI; los ~61 métodos de `MultiplayerApp` portados a commands/queries transaccionales; outbox desde el día 1 |
| 2 | Auth real | GitHub OAuth + magic link (Supabase Auth); onboarding con `reserved-usernames`; sesiones listar/revocar; reauth; redirect allowlist |
| 3 | Governance | `proposal_revisions` inmutables; tasks con deps/labels/board; DONE solo con evidencia; default `REQUEST_TO_BUILD`; SPDX obligatorio |
| 4 | Slice de ejecución | Un solo protocolo (`packages/contracts` → TS+Rust, golden files); Ed25519 verificado en `offerPledge`; pairing web→edge→`runner-cli pair`; Build Room WS; Playwright A+B |
| 4b | GitHub + Codex real | GitHub App, webhooks con efecto+reconcile, review pending hasta confirmación, git/gh en el runner, sandbox OS, keychain |
| 5 | Billing productivo | Lemon Squeezy live+mock lifecycle; planes en DB; `variant_id` server-side; ledger derivado |
| 6 | Red pública + UI + i18n | `packages/ui` 15+ componentes + Storybook; next-intl EN+ES; Landing/Explore/canal/perfil al spec §29 |
| 7 | Private orgs | Org workspace, sponsor-on-invite, privacy proofs, installation token in-memory |
| 8 | Trust | Moderación, reputación por evidencia, inbox+email, axe, perf budgets, observabilidad |
| 9 | Jams + admin | Create/submit/judge con rúbrica; admin §28.6 |
| 10 | Desktop + DoD | Tauri §29.19; Playwright 25 flujos + A–G; visual/load; DoD §48 firmado |

**Definition of Done global (no negociable):** A–G pasan como Playwright contra Postgres; RLS como roles SQL; `cargo test` gate duro; ninguna página dice "live" sin renderizar las filas; cero `continue-on-error`.

---

## Protocolo de validación (esta sesión y las siguientes)

1. Cada work package lo implementa un agente; un **agente validador independiente** revisa el diff completo contra la especificación de este documento y reporta: cumplimiento por tarea, bugs, tests faltantes, regresiones.
2. Gate de cierre de ola: `pnpm test:unit`, `pnpm test:integration`, `pnpm --filter @multiplayer/web build`, `cargo test --workspace`, typechecks — todo verde.
3. Los hallazgos del validador se corrigen antes del commit. El commit de la ola cita este documento.
