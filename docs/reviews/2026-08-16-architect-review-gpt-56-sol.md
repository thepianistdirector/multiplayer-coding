# MULTIPLAYER — Auditoría arquitectónica (GPT 5.6 Sol)

## 0. Veredicto ejecutivo

**Veredicto de aseguramiento: REVISE AND RESUBMIT. No desplegar ni presentar como v1.**

**Avance honesto contra el master plan v1: 24%.** Esta cifra no mide archivos ni rutas, sino capacidad demostrada. La calculé sobre los 94 requisitos realmente enumerados en `.planning/REQUIREMENTS.md` —el propio documento declara 88, pero su inventario contiene 94— ponderando `DONE=1`, `PARTIAL=0,35`, `DIVERGED=0,25`, `FAKE=0,10` y `MISSING=0`. Es una estimación favorable: reconoce el dominio TypeScript, el protocolo/runner Rust, la simulación y algunos invariantes, pero no promueve mocks, JSX estático o pruebas in-memory al nivel de persistencia, autorización y operación exigido por el plan.

La contradicción de estado se resuelve así: `.planning/STATE.md` está desactualizado al decir 0%, porque sí existen monorepo, UI, dominio, edge, runner, migración y pruebas. `docs/implementation-status.md` y `docs/completion-report.md` son materialmente falsos al llamar a esto “Runnable local v1” y marcar fases 0–10 como enviadas. El producto actual es un **vertical-slice prototype file-backed**, con una biblioteca de dominio razonable y un runner Rust prometedor, cubierto por pruebas unitarias útiles. No es una aplicación multi-tenant Supabase, no tiene Auth real, GitHub App, R2, billing real, chat realtime, outbox, moderación, i18n, Storybook, E2E de aceptación ni desktop UI. Varias rutas existen sólo para inflar inventario; la compilación de una ruta no demuestra su comportamiento. La calidad visual es un wireframe oscuro funcional, no la superficie social, densa y original prometida. El edge gateway contiene fallos de autenticación críticos. La deuda principal no es “polish”: es que hay tres productos inconexos —web file-backed, edge DO y runner Rust— que no comparten una autoridad ni un flujo end-to-end.

### Top 10 riesgos

1. **Gateway de ejecución sin autenticación obligatoria.** `apps/edge/src/api.ts:193-206` acepta ausencia de `Authorization`; `/v1/leases`, GET runner, eventos y cancelación tienen rutas no autorizadas. CORS es `*`.
2. **Firma de pledge ficticia.** `MultiplayerApp.offerPledge` guarda cualquier string; `apps/web/.../tasks/[taskId]/page.tsx` fabrica `sig:${user.id}:${taskId}`. No hay verificación Ed25519 server-side.
3. **Web, edge y runner no están integrados.** El web emite leases en arrays; el edge emite otros leases en DO; el runner CLI no consume el flujo web. Las pruebas A–G llaman métodos en memoria.
4. **No existe persistencia productiva.** `PERSISTENCE_MODE`, `AUTH_MODE`, `GITHUB_MODE`, `BILLING_MODE` y `STORAGE_MODE` se parsean, pero `apps/web/lib/app-instance.ts` siempre crea el app file-backed con adapters mock/memory.
5. **RLS casi inexistente.** `0001_init.sql` crea 11 tablas frente al modelo requerido, habilita RLS en cinco y define una sola policy `SELECT` para `projects`; no hay políticas de mutación ni matrices ejecutadas contra Postgres.
6. **Gateway permite control-plane arbitrario.** Cualquiera puede iniciar pairing con `ownerId` elegido, emitir leases, pedir cancelaciones o enviar eventos; `requireRunner` sólo valida el token si el header está presente.
7. **Dependencias vulnerables.** `pnpm audit --audit-level high` reportó 60 vulnerabilidades: 2 críticas, 27 altas; `next@15.5.2` incluye una RCE conocida y DoS; Vitest, Playwright, Wrangler, Undici y PostCSS también están afectados.
8. **Integraciones “live” son máscaras sobre mocks.** `createGitHubAdapter({mode:'live'})` y billing no llaman proveedores; R2 cae a disco; los webhooks no persisten delivery IDs ni son idempotentes.
9. **Concurrencia y durabilidad incorrectas.** El JSON global se muta en memoria y se sobrescribe sin lock, compare-and-swap ni transacciones; quotas, ledger, invites, sesiones y leases son vulnerables a carreras y pérdida de actualizaciones.
10. **CI crea falsa confianza.** Rust usa `continue-on-error`; faltan lint, typecheck, format, edge build/test, DB/RLS, E2E, a11y, visual, dependency/secret scanning. Los scripts raíz de typecheck/lint/format ni siquiera arrancan.

### Top 10 oportunidades para llevar el producto a otro nivel

1. Convertir el pledge/lease/build room en un único vertical slice real y espectacular; hoy es la idea diferenciadora más fuerte y la parte más fragmentada.
2. Adoptar Postgres + RLS como única autoridad y borrar el runtime file-backed del producto, conservándolo sólo como fixture de dominio.
3. Unificar el protocolo en JSON Schema/OpenAPI generado para TS/Rust; eliminar los tres modelos incompatibles actuales.
4. Diseñar el Build Room como “flight recorder” verificable: estado, policy, diff, tests, checkpoints y provenance, no como lista de strings.
5. Reducir el alcance v1 visible: una landing, Explore, proyecto, tareas, pledge, Build Room y PR excelentes valen más que 80 rutas vacías.
6. Hacer del local-first trust model una ventaja UX: pairing claro, permisos legibles, revocación inmediata y evidencia criptográfica comprensible.
7. Replantear perfiles/reputación como grafo de evidencia aceptada, evitando el score lineal y gameable de `computeReputation`.
8. Hacer que la organización privada reutilice exactamente el mismo núcleo, con políticas y auditoría reales, sin una segunda piel empresarial.
9. Construir una librería de componentes propia, keyboard-first, con Storybook y estados exhaustivos; hoy `packages/ui` son ocho colores y `cx`.
10. Instituir una política de claims: `implemented`, `integrated`, `persisted`, `security-tested`, `E2E-tested` y `production-proven` deben ser estados distintos.

## 1. Método y evidencia

Auditoría independiente, de sólo lectura sobre el código; el único cambio es este documento. Baseline: árbol local del 2026-08-16 y master plan `MULTIPLAYER_COMPREHENSIVE_CODEX_BUILD_PROMPT.md`, secciones 0–49, leído completo. La autoridad de producto fue el master plan; planning/status/documentación se trataron como claims.

Inspeccioné:

- Las 4.072 líneas del master plan.
- `.planning/PROJECT.md`, `ROADMAP.md`, `STATE.md`, `REQUIREMENTS.md`.
- Todos los ADR 0001–0009 y documentación de producto, arquitectura, seguridad y operaciones.
- Todo el inventario fuente relevante de `apps/web`, `apps/edge`, `apps/runner-cli`, `apps/runner-desktop`, `crates/*`, `packages/*`, `supabase`, `tests`, CI y `design`.
- Símbolos críticos: `MultiplayerApp`, `defaultAdapters`, `createFileBackedApp`, `PairingHub`, `RunnerGateway`, `RunRoom`, `handleApi`, `requireRunner`, `RunnerEngine`, `CodexAdapter`, `SandboxPolicy`, `resolveEffectiveEntitlements`, state machines, migration/RLS y server actions.

Ejecución reproducida:

- `pnpm test:unit && pnpm test:integration`: **PASS**, 28 pruebas TS de paquetes + 12 de server. Son mayormente unit/in-memory.
- `cargo test --workspace`: **PASS**, 35 tests Rust + 1 desktop.
- `pnpm --filter @multiplayer/edge test`: **PASS**, 7 tests.
- `pnpm --filter @multiplayer/web build`: **PASS**, 83 rutas emitidas. Muchas son páginas de 311 B con heading.
- Typecheck directo de web/domain/server: **PASS**.
- `pnpm --filter @multiplayer/edge typecheck`: **FAIL**, imports `.ts` sin `allowImportingTsExtensions` y error `exactOptionalPropertyTypes`.
- `pnpm typecheck` y `pnpm lint`: **FAIL antes de ejecutar**, `turbo: command not found`.
- `pnpm format:check`: **FAIL antes de ejecutar**, `prettier: command not found`.
- `cargo fmt --check`: alcanzable; `cargo clippy`: **no ejecutable**, componente no instalado.
- `pnpm test:e2e`: **FAIL**, navegador Playwright no instalado; sólo existen dos smoke tests.
- `pnpm audit --audit-level high`: **FAIL**, 60 vulnerabilidades (2 critical, 27 high, 27 moderate, 4 low).

No ejecuté Supabase/Postgres, RLS real, GitHub App, Lemon Squeezy, R2, Resend, Cloudflare deployment, Codex autenticado ni binarios multi-OS porque no existen adapters productivos completos o faltan servicios/credenciales. Eso no impide el veredicto: el código muestra que el web no selecciona esos adapters.

## 2. Matriz master plan vs realidad

| § | Área | Estado | Evidencia | Brecha determinante |
|---:|---|---|---|---|
| 0 | Comando / DoD | PARTIAL | `package.json`, tests | Hay software, pero los gates exigidos no pasan ni existen completos. |
| 1 | Definición de producto | PARTIAL | `apps/web/app/page.tsx`, `packages/server` | Prototipo de proyecto vivo; comunidad, agentes y outcomes no están integrados. |
| 2 | Principios no negociables | PARTIAL | `capabilities.ts`, Rust policy | Join-free/no auto-merge están modelados; aprobación criptográfica y privacidad productiva no. |
| 3 | PUBLIC/UNLISTED/PRIVATE | PARTIAL | `visibility.ts`, `MultiplayerApp.access` | Funciona en arrays; no en RLS completo. UNLISTED carece de link/invite usable. |
| 4 | Project kinds | FAKE | `createProject` | `OPEN_SOURCE` recibe MIT por defecto; no hay términos/CLA/acknowledgement. |
| 5 | Roles/autorización | PARTIAL | `capabilities.ts`, `requireCap` | Mapa bueno; cobertura de mutaciones incompleta y RLS no implementa capacidades. |
| 6 | Entitlements/pricing | PARTIAL | `plans.ts`, `entitlements.ts` | Buen core puro; no tablas/config real, billing lifecycle, meters ni enforcement total. |
| 7 | Flujos core | FAKE | `scenarios.test.ts` | A–G son llamadas directas a un objeto, no browser→DB→edge→runner→GitHub. |
| 8 | V1 scope | MISSING | Inventario de rutas | Menos de un tercio tiene conducta sustantiva. |
| 9 | Out of scope | DONE | No Git hosting/auto-deploy/crypto | Las exclusiones principales se respetan. |
| 10 | Arquitectura objetivo | DIVERGED | `app-instance.ts`, `defaultAdapters` | Runtime real: Next→objeto global→JSON; edge/runner separados. |
| 11 | Monorepo | PARTIAL | `pnpm-workspace.yaml`, árbol | Faltan `contracts`, `db`, test-utils/configs; tooling raíz roto. |
| 12 | Web baseline | DIVERGED | `apps/web/package.json` | Next/RSC/Tailwind sí; no Zod, RHF, Query, Virtual, editor, diff, next-intl. |
| 13 | DB + RLS | MISSING | `0001_init.sql` | 11 tablas, 1 policy SELECT; no Drizzle, repositorio ni app Postgres. |
| 14 | Search/trending | FAKE | `searchProjects`, `trending.ts` | Substring sólo proyectos; score puro no usado ni auditable. |
| 15 | Realtime | FAKE | `realtime/src`, edge WS | In-process sin cliente; WS hace ping/broadcast no autorizado y no persiste. |
| 16 | Jobs/outbox | MISSING | `AppDatabase.outbox` | Array nunca escrito/drenado; no retry, dead-letter, admin. |
| 17 | Object storage | DIVERGED | `storage/src/index.ts` | `r2` retorna adapter local; sin signed direct upload, validación, quota o quarantine. |
| 18 | Auth | MISSING | local password route, callback placeholder | No Supabase Auth, OAuth, magic link, onboarding, revoke, reauth, deletion/export. |
| 19 | GitHub App | FAKE | `packages/github` | HMAC y Map de PRs; sin App/installations/API/webhook persistence/reconciliation. |
| 20 | Local runner | PARTIAL | `crates/*` | Core sólido inicial; no daemon/WSS real, worktree/git real, keychain, container o update. |
| 21 | Pledge/lease | DIVERGED | dominio TS, edge, Rust | Tres protocolos incompatibles; web no verifica firmas ni usa edge/Rust. |
| 22 | Seguridad | MISSING | `apps/edge/src/api.ts`, Next config | Controles documentados no implementados; gateway critical auth bypass. |
| 23 | Billing/Treasury | FAKE | billing adapter, ledger arrays | “live” no llama LS; no idempotencia; balance mutable; mutación sin cap/audit. |
| 24 | Reputation | FAKE | `computeReputation` | Score lineal no usado, sin evidence links ni anti-gaming. |
| 25 | Moderation | MISSING | rutas admin vacías | No report/block/mute/ban/queue/freeze/tombstones. |
| 26 | Notifications | PARTIAL | `notifications[]`, inbox | Sólo registros básicos; no preferencias, filtros, email, realtime o archive. |
| 27 | Visual direction | PARTIAL | CSS tokens, `ProjectLayout` | Paleta/layout básico; no densidad, tactilidad, loading/error/offline ni keyboard UX. |
| 28 | Routes | FAKE | `next build` | Inventario amplio, gran proporción son headings estáticos. |
| 29 | UX por pantalla | MISSING | páginas web | Ninguna pantalla canónica alcanza la especificación completa. |
| 30 | Image Gen workflow | MISSING | `design/` | Manifest promete assets inexistentes; sólo queda `01-explore.meta.json`, ni imagen. |
| 31 | Component system | MISSING | `packages/ui/src/index.ts` | Ocho tokens + `cx`; cero componentes, Storybook o visual tests. |
| 32 | Performance | MISSING | build output | Sin budgets, medición, virtualization, load evidence o bundle gate. |
| 33 | Cost engineering | PARTIAL | planes, local execution | Principio correcto; storage/retention/rate limits/meters no se implementan. |
| 34 | Accessibility | MISSING | focus CSS | Sin axe/manual keyboard/ARIA system/announcements/diff accessibility. |
| 35 | i18n EN+ES | FAKE | `packages/i18n` | Cuatro strings por idioma; UI hard-coded en inglés. |
| 36 | Analytics/observability | MISSING | `logEvent` | Un `console.info`; sin sink, traces, metrics, Sentry/OTel o privacy controls. |
| 37 | Email copy | MISSING | sin templates | Resend sólo existe en `.env.example`. |
| 38 | API design | MISSING | 4 web routes + edge `/v1` | No `/api/v1` runner contract completo, Zod/OpenAPI/idempotency/error uniforme. |
| 39 | State machines | PARTIAL | `state-machines.ts`, Rust machine | Buenas funciones; writes directos aún existen, faltan transacciones/evidencia. |
| 40 | Seed/demo | PARTIAL | `seed.ts` | Usuarios/proyectos coherentes; casi no hay mensajes, runners, runs, PRs, submissions o covers. |
| 41 | Testing | PARTIAL | 19 archivos test | Unit útiles; A–G no son E2E; DB/RLS/a11y/visual/load ausentes. |
| 42 | CI/CD | MISSING | `.github/workflows/ci.yml` | Workflow mínimo y Rust non-blocking; no gates de release. |
| 43 | Env config | PARTIAL | `.env.example`, config | Lista amplia; runtime ignora modos; validación production insuficiente. |
| 44 | Local development | DIVERGED | scripts | `db:reset` borra `.data`, no aplica SQL; `dev:services` no levanta stack por defecto. |
| 45 | Documentación | PARTIAL | `docs/**` | Cobertura amplia, pero describe arquitectura futura como presente. |
| 46 | Fases 0–10 | DIVERGED | status vs código | Phase 0 avanzada, slices de 1–9; ninguna fase completa según su gate; 10 casi ausente. |
| 47 | Escenarios A–G | FAKE | `scenarios.test.ts` | Prueban un aggregate in-memory con firmas fake y PR simulado. |
| 48 | Definition of Done | MISSING | resultados ejecutados | Build web pasa; gates, integraciones, UI y seguridad no. |
| 49 | Engineering judgment | PARTIAL | decisiones y Rust | Principios correctos; claims y gateway violan privacidad/autorización primero. |

## 3. Requisitos AUTH-01 … OPS-04

Nota de trazabilidad: hay **94 filas**, no 88. El total de `.planning/REQUIREMENTS.md:274-277` es incorrecto.

| ID | Estado | Evidencia | Nota |
|---|---|---|---|
| AUTH-01 | MISSING | callback placeholder | No GitHub OAuth. |
| AUTH-02 | MISSING | auth sign-in local | No magic link. |
| AUTH-03 | DONE | `signIn`, seed accounts | Mock local determinista, aunque password hashing es texto prefijado. |
| AUTH-04 | MISSING | `/onboarding` estático | Reserved usernames no están conectados a una mutación. |
| AUTH-05 | PARTIAL | `sessions[]`, cookie | Persiste refresh; no devices/list/revoke. |
| AUTH-06 | MISSING | sin reauth | Operaciones sensibles usan cookie corriente. |
| AUTH-07 | MISSING | sin workflow | No deletion/export request. |
| AUTH-08 | MISSING | `auth/callback/page.tsx` | Callback explícitamente placeholder; no redirect validation. |
| PROF-01 | FAKE | settings pages | Copy dice persistencia, pero no hay forms ni campos. |
| PROF-02 | PARTIAL | `/u/[username]` | Perfil mínimo; no GitHub verificado ni evidencia completa. |
| PROF-03 | MISSING | sin consent model | No badges privados consentidos. |
| PROF-04 | MISSING | sin block/mute tables runtime | No conducta. |
| PROJ-01 | PARTIAL | `createProject`, form | Tres modes/kinds en local; no validación robusta ni DB productiva. |
| PROJ-02 | PARTIAL | visibility helpers | Public/private local; UNLISTED sin flujo usable. |
| PROJ-03 | PARTIAL | `getPublicProject`, `notFound` | Slug/search local ocultos; no OG/autocomplete/analytics tests. |
| PROJ-04 | DONE | `assertOwnedProjectQuota` | Funciona en aggregate local; no garantía concurrente. |
| PROJ-05 | DONE | `joinCommunity` | Social join no consulta builder quota. |
| PROJ-06 | PARTIAL | `sponsorBuilder` | Regla local; sin lifecycle org/billing real. |
| PROJ-07 | FAKE | `licenseSpdx ?? 'MIT'` | Impone MIT por defecto y no bloquea contribución externa. |
| PROJ-08 | MISSING | sin contribution terms | No acknowledgement. |
| PROJ-09 | DONE | `capabilities.ts` | Roles y mapa existen. |
| PROJ-10 | PARTIAL | `requireCap` | Varias mutaciones omiten cap; RLS no aplica capabilities. |
| ORG-01 | PARTIAL | `createOrganization` | Existe aggregate, no ownership real de repos/policies/runners/treasury. |
| ORG-02 | DONE | `capabilitiesForOrgRole` | Mapa implementado. |
| ORG-03 | DONE | invite scenario | Invite local no cobra. |
| ORG-04 | PARTIAL | billing role sin `channel.read` | Dominio correcto; no RLS test real. |
| DISC-01 | PARTIAL | `/` | Header/hero/cards; faltan la mayoría de 11 secciones y headline exacto como principal. |
| DISC-02 | PARTIAL | `/explore` | Query + cards; sin filtros, sort, needs, cursor o activity rail. |
| DISC-03 | MISSING | `searchProjects` | Sólo substring sobre proyectos. |
| DISC-04 | PARTIAL | `computeTrendingScore` | Fórmula correcta aislada; no eventos, auditabilidad ni uso. |
| DISC-05 | PARTIAL | rutas existen | Public pages son mínimas; presence ≠ completeness. |
| CHAT-01 | PARTIAL | `ProjectLayout` | Cuatro columnas desktop; sin K/P, collapse, help. |
| CHAT-02 | MISSING | channel page | Sólo mensajes planos; no threads/reactions/mentions/attachments/presence/typing. |
| CHAT-03 | PARTIAL | nonce/idempotency local | Nonce server-generated; no edit history/sanitize/keyset/tombstone UX. |
| CHAT-04 | MISSING | SQL sin channels/messages | No suscripción autorizada ni policy. |
| CHAT-05 | MISSING | sidebars `hidden` | No bottom nav/sheets/fullscreen details. |
| PROP-01 | PARTIAL | proposal detail 4 panels | Resources/readiness son copy estático. |
| PROP-02 | DONE | transitions/server | Vote no dispara run/merge. |
| PROP-03 | PARTIAL | transition functions | No immutable revisions ni exact revision en result/decision. |
| TASK-01 | PARTIAL | task model/page | Acceptance criteria/status; faltan dependencies, labels, assignments, board/saved views. |
| TASK-02 | PARTIAL | `updateTask` | Invalida arrays/leases; no row immutable/transacción/audit. |
| TASK-03 | FAKE | `reviewPullRequest` | PR local aprobado marca DONE; no GitHub-confirmed evidence ni manual reason. |
| SLOT-01 | DONE | `slotConsumesQuota` | Estados correctos. |
| SLOT-02 | DONE | quota + Capacity Pass test | Funciona secuencialmente local. |
| SLOT-03 | MISSING | count→push | Carrera clásica; sin transacción/advisory lock. |
| RUNR-01 | DIVERGED | edge pairing + web fake pair | Edge tiene código hash; web lo salta; clave Rust va a archivo, no keychain. |
| RUNR-02 | PARTIAL | plan gate + Project runner row | No daemon org/gateway/credentials. |
| RUNR-03 | PARTIAL | Rust `CapabilityReport` | Buena estructura, no se entrega al web real. |
| RUNR-04 | PARTIAL | `RunnerPolicy::conservative` | Librería correcta; no enforcement integrado con lease web. |
| PLED-01 | FAKE | `offerPledge` | Firma arbitraria nunca se verifica. |
| PLED-02 | PARTIAL | `acceptPledge` | Audit/manifest/lease local; manifest no firma plataforma y no es durable. |
| PLED-03 | MISSING | `canAutoStart` no usado | UI requiere botón; no evaluación conjunta ni delivery. |
| EXEC-01 | PARTIAL | token hash + claim | Local single-use; no autoridad durable integrada. |
| EXEC-02 | PARTIAL | unit tests TS/Rust/edge | Replays/mismatch funcionan en silos; no endpoint v1 integrado. |
| EXEC-03 | FAKE | Build Room page | SSR de array; no stream, normalized union, reconnect o raw logs. |
| EXEC-04 | PARTIAL | TS/Rust provider-limit | Estado/checkpoint en librería; no flujo real UI/maintainer choices. |
| EXEC-05 | FAKE | `completeSimulatedRun`, Codex completion | Fabrica branch/commit/PR; no git/gh/test real. |
| EXEC-06 | DONE | simulated adapters/tests | Simulación determinista existe en TS y Rust. |
| GHUB-01 | MISSING | adapter Map | No GitHub App/installation/repos/permissions. |
| GHUB-02 | PARTIAL | HMAC | No delivery IDs persistidos, idempotencia ni side effects. |
| GHUB-03 | MISSING | Rust detecta `gh` | No clone/fork/branch/push/draft PR local. |
| GHUB-04 | MISSING | `encryptedSecrets: []` | No installation token cifrado in-memory. |
| GHUB-05 | FAKE | review muta cache | No llamada/confirmación GitHub; UI afirma integración. |
| GHUB-06 | PARTIAL | mock PR Map | Fixtures limitadas; no install/repos/webhook sync determinista. |
| GHUB-07 | DONE | policy/tests | No auto-merge/deploy. |
| BILL-01 | DIVERGED | `resolveEffectiveEntitlements` | Pure, pero firma/modelo difiere y planes siguen hard-coded. |
| BILL-02 | DONE | `PLAN_DEFINITIONS` | Límites principales coinciden. |
| BILL-03 | PARTIAL | quota errors | No downgrade lifecycle/grace/resolution UI. |
| BILL-04 | FAKE | billing adapter | “live” no llama Lemon Squeezy; sin portal/cancel/failure/reconcile. |
| BILL-05 | PARTIAL | HMAC fixture | Capacity Pass básico; no lifecycle completo. |
| TRES-01 | DIVERGED | ledger + mutable balance | Array append, pero balance se muta; no DB append-only/integrity. |
| TRES-02 | DONE | no withdrawal endpoint | Lenguaje correcto y sin cash-out. |
| TRES-03 | FAKE | `creditTreasury` | No `treasury.manage`, reason semántico débil y sin audit event. |
| JAM-01 | FAKE | `createJam` | Bloque de autorización vacío; cualquier usuario crea; faltan campos. |
| JAM-02 | PARTIAL | team + grant por fecha | No team membership/participation workflow completo. |
| JAM-03 | MISSING | `releaseId: null` | Submission sólo title/demo URL. |
| JAM-04 | FAKE | `scoreSubmission` | Cualquier ID puntúa cualquier score/rubric; management routes vacías. |
| JAM-05 | PARTIAL | entitlement computed by dates | Expira en lectura; no grant cleanup, prize model o lifecycle. |
| NOTF-01 | PARTIAL | notifications/inbox | Título/body, sin categorías/filtros. |
| NOTF-02 | MISSING | settings fake | No preferences/mute/digest/archive. |
| NOTF-03 | MISSING | sin email templates | Resend no implementado. |
| REPU-01 | FAKE | `computeReputation` | Score lineal no proyectado ni anti-gaming. |
| MODR-01 | MISSING | sin modelos/runtime | No report/block/mute/ban/slow mode. |
| MODR-02 | MISSING | Project sin contributionMode | No default `REQUEST_TO_BUILD`. |
| MODR-03 | MISSING | admin moderation heading | No queue/freeze/tombstone/audit. |
| SEC-01 | MISSING | migration + pseudo-test | RLS parcial; test sólo regex/función TS. |
| SEC-02 | MISSING | HMAC parcial | Sin rate limits, CSP, sanitizer, CSRF/origin o redaction robusta. |
| I18N-01 | FAKE | 4 strings EN/ES | UI completa hard-coded English. |
| ACCS-01 | MISSING | focus CSS | Sin axe ni keyboard evidence; controles/rutas incompletos. |
| PERF-01 | MISSING | sin budgets/tests | No virtualization ni mediciones. |
| OPS-01 | MISSING | scripts/root deps | `turbo` ausente; `db:reset` no aplica SQL. |
| OPS-02 | MISSING | PNPM CLI y Rust CLI | `pnpm runner:dev` sólo imprime status; cargo `pair` requiere args y no ejecuta daemon. |
| OPS-03 | PARTIAL | `seed.ts` | 8 users/6 projects/jam, pero narrativa por proyecto incompleta y sin assets. |
| OPS-04 | PARTIAL | runbooks existen | Son aspiracionales y contienen `VERIFY`; no corresponden al runtime. |

## 4. Escenarios A–G

| Escenario | Resultado | Evidencia | Por qué no pasa aceptación |
|---|---|---|---|
| A — contribución pública | FAIL | `scenarios.test.ts:8-45` | Firma string, pairing directo, lease in-memory, PR Map; no runner/gateway/GitHub/browser. |
| B — bait-and-switch | PARTIAL | `updateTask`, test B | Invalida pledge/lease local correctamente; sin transacción, revision row ni runner race real. |
| C — startup privada | FAIL | test C + visibility | Ocultamiento local parcial; no RLS/metadata/chat/PR/billing/Treasury tenant isolation. |
| D — límites/monetización | PARTIAL | test D | Reglas secuenciales útiles; sin concurrencia, provider, downgrade ni UI de resolución. |
| E — provider limit | PARTIAL | TS/Rust tests | Estado/checkpoint existe; no ruta real desde Codex/gateway hasta Build Room. |
| F — Build Jam | FAIL | test F | Team/submission/score son arrays sin autorización, rubric, release/repo/activity o management. |
| G — seguridad | FAIL | test G + edge | Algunas invariantes unitarias pasan; RLS real ausente, gateway vulnerable, attachments inexistentes. |

## 5. Arquitectura y backend

### Hallazgos

1. **`MultiplayerApp` es un God Object de 1.117 líneas.** Mezcla auth, authorization, projects, chat, proposals, tasks, quotas, runners, crypto protocol, GitHub, billing, Treasury, Jams, notifications y audit. No hay unit of work ni repository abstractions reales.
2. **El “database” es un aggregate JSON completo.** `saveApp` serializa todo después de cada server action. Dos requests concurrentes pueden leer/mutar el mismo objeto y sobrescribir estado; múltiples instancias serverless divergen. Un crash entre mutación y `saveApp` pierde el cambio.
3. **`PERSISTENCE_MODE=postgres` es decorativo.** `loadConfig` lo parsea, pero ningún path construye un Postgres app. No existen `packages/db`, Drizzle ni repositorios.
4. **La migración es una maqueta.** Omite channels, messages, proposals, task revisions, manifests, events, GitHub, billing, Jams, notifications, moderation, audit y outbox. Varias FK ni están declaradas. RLS enabled sin policies equivale a funcionalidad rota, no seguridad completa.
5. **La documentación invierte realidad y objetivo.** `docs/architecture/overview.md` dice “Postgres is the durable source of truth”; hoy lo es `.data/app.json`.
6. **El edge mantiene estado crítico en Maps.** PairingHub persiste sólo pairings; índices `pairingsByHash`, rates y otros Maps no se reconstruyen. RunnerGateway persiste runners/leases, no raw tokens; tras restart los pending leases no se pueden entregar.
7. **RunRoom no persiste runs/events.** Reinicio pierde stream; no hay backfill a Postgres/R2.
8. **No hay outbox.** El campo existe como teatro estructural.
9. **Input validation inexistente.** Server actions y route handlers convierten `FormData`/JSON con `String`/casts, sin Zod, límites o typed errors.
10. **App adapters no son honestos.** El parámetro `mode` no cambia implementación en GitHub/Billing; `createObjectStore('r2')` retorna local.

### Recomendación fuerte

- Construir un **modular monolith Postgres-first**: `identity`, `projects`, `work`, `execution`, `integrations`, `billing`, `trust`. Cada módulo tiene commands, queries, transaction boundary y policies.
- Borrar `AppDatabase` como runtime. Mantener un `InMemoryTestRepository` sólo para unit tests; acceptance/integration corre contra Postgres real.
- Crear `packages/contracts` como JSON Schema/Zod/OpenAPI y generar tipos Rust/TS. Un solo `ExecutionManifest`, `PledgePayload`, `Lease` y `EventEnvelope`.
- Llevar quota, task revision invalidation, lease claim y ledger append a funciones SQL transaccionales con constraints; la aplicación no debe implementar atomicidad con `find`+`push`.
- Introducir outbox real sólo cuando haya Postgres. No abstraer `JobQueue` antes de tener un drainer correcto.
- Mantener edge fino: auth, connection/fanout, sequence/ack y forwarding a APIs internas; no duplicar autoridad de lease.

## 6. Runner, pledges, Codex, GitHub

### Lo bueno

- `runner-protocol` Rust tiene canonicalización, firmas Ed25519, token redaction, tipos expresivos y tests sensatos.
- `RunnerPolicy` y `SandboxPolicy` codifican límites conservadores y rechazan deploy/auto-merge/system modification.
- Provider-limit y terminal-state handling están modelados.

### Lo que impide confiar

- `Identity.save` escribe el seed Ed25519 en `runner.ed25519`; permisos 0600 no equivalen a Keychain/DPAPI/libsecret.
- `prepare_workspace` sólo crea directorio y marker. No clona, fetch, verifica base SHA, crea worktree ni limpia.
- `SandboxPolicy` es un **validador**, no un sandbox. El proceso Codex se lanza directamente en host. No hay enforcement de filesystem/network/commands.
- El Codex adapter remueve `CODEX_API_KEY`, `OPENAI_API_KEY` y `CHATGPT_SESSION`, lo cual puede romper auth API local; no demuestra app-server ni policy approvals.
- Después de ejecutar Codex, devuelve `simulate_completion`: branch, commit, checks y PR son inventados aunque la ejecución haya sido real.
- El CLI Rust sólo soporta HTTP plano y `run --simulate`; no TLS/WSS daemon, heartbeat, leases, reconnect, logs, revoke o update.
- El CLI TypeScript paralelo sólo imprime detección/status. Debe eliminarse.
- Desktop no tiene frontend; sólo command layer Tauri.
- El web firma pledges falsos y nunca interactúa con el runner Rust.
- GitHub adapter no es una GitHub App y review local marca task DONE.

### Recomendación

Eliminar `packages/runner-protocol` TS como ejecutor y `apps/runner-cli` TS. El protocolo canónico debe vivir en schema generado; Rust será el único runner. Implementar primero un daemon que complete: HTTPS pairing autenticado → WSS → signed pledge → lease delivery → manifest verification → isolated worktree → simulated adapter → event batch/ack → mock Git server/PR adapter. Sólo después conectar Codex. No llamar “sandbox” a una policy hasta tener enforcement OS/container verificable.

## 7. Frontend, UI/UX, design system

### Crítica global

La UI usa la paleta correcta, radios contenidos, rail de 56 px y sidebars de 240/288 px. Eso es scaffolding, no design system. La mayoría de screens son server-rendered lists con clases Tailwind y texto. No hay iconografía coherente, typography import, state hierarchy, keyboard model, responsive mobile navigation, motion, skeletons, error recovery, offline state ni product-specific components. `packages/ui` no comparte ningún componente. El producto se siente como un admin scaffold oscuro, exactamente lo que §27 prohibía.

El inventario visual es además inconsistente: `screen-manifest.json`, `design-dna.md` y `visual-qa.md` señalan `design/generated/01-explore.jpg`, pero el archivo no existe; sólo existe metadata. Los otros siete canonical screens, móviles, runner desktop, hero, covers, banners y empty states tampoco existen.

### Pantalla por pantalla

- **Landing:** PARTIAL. Header y hero compactos; headline principal no es `Build wild things together.`; faltan composición Build Room, live strip, Join/Pledge/Ship, public/private comparison, runner, jam, resources, pricing/trust, CTA/footer.
- **Explore:** PARTIAL. Search y cards; falta decisión de join: needs, builds, builders, runners, release, tech, filters, sorting, cursor, activity rail.
- **Project overview:** PARTIAL. Identidad, CTA, tasks/releases; faltan cover, needs, slots, voting, roster, terms, activity, sponsors, channel preview.
- **4-column shell:** PARTIAL. Geometría existe; context rail siempre “Members”, no route context; tablet/mobile sólo oculta, sin drawers/bottom nav. No command palette.
- **Channels:** FAKE respecto al spec. Texto plano; no realtime, markdown, code, rich embeds, threads, reactions, mentions, attachments, typing, unread, moderation.
- **Proposals:** PARTIAL. Los cuatro conceptos aparecen, pero dos son copy; no immutable revision/history, comments, eligibility, conditions, audit.
- **Tasks:** PARTIAL. Lista y detail básicos; no board, keyboard, filters, saved views, dependencies, labels, assignment, drawer o quota meter.
- **Pledge modal:** FAKE. No modal/multi-step/signing/policy/manifest; un form de runner, horas y checkbox.
- **Build overview:** PARTIAL. Slots list; no plan meter, participants, checkpoints, tests, preview, PR/resource summary.
- **Build Room:** FAKE. Tabs que filtran strings; Diff/Preview son explicación. Sin stream, policy rail, timers, approvals, pause/resume/checkpoint/instruction.
- **Agents:** FAKE. Calcula variables y no renderiza cards.
- **Runners:** PARTIAL. Lista mínima; botón web “pair” crea una clave falsa.
- **PR review:** FAKE. Tabs con párrafos; sin diff, files, comments, checks o API GitHub. “Approve” muta cache.
- **Releases:** FAKE. Título/body únicamente.
- **Resources/Treasury:** FAKE/PARTIAL. Balance textual; sin ledger/allocation/state semantics.
- **Members:** PARTIAL. Roles en lista; no invitations, sponsored state actions, bans, bulk safeguards.
- **Organization dashboard:** FAKE. Portfolio y billing ID textual; policies/audit/treasury/runners son headings.
- **Build Jams:** FAKE/PARTIAL. Tracks y team registration; management pages headings, sin rules/countdown/judges/gallery quality.
- **Profile:** FAKE. Nombre/bio y contadores triviales; no evidence identity.
- **Runner desktop:** MISSING. No UI.

### Dirección UX recomendada

Reducir la navegación v1 a siete superficies profundas. Diseñar en Storybook: `ProjectRail`, `ProjectNav`, `ContextRail`, `Message`, `TaskRow`, `PledgeSheet`, `RunTimeline`, `EvidencePanel`, `DiffViewer`, `PermissionSummary`. Hacer mobile explícito, no “desktop hidden”. La firma del producto debe ser legibilidad de autoridad: quién propuso, qué hash se firmó, quién aceptó, qué policy se aplicó, qué ejecutó y qué evidencia se produjo.

## 8. Calidad de código

### Hallazgos

- Duplicación de protocolo entre `packages/domain`, `packages/runner-protocol`, `apps/edge` y `crates/runner-protocol`; nombres, campos, network enums y firmas divergen.
- `MultiplayerApp` concentra demasiadas responsabilidades y permite mutación pública vía `app.db`.
- Rutas como agents/runners/repositories/previews/releases/resources/treasury/members/audit repiten el mismo bloque y variables sin usar: evidencia de generación mecánica.
- Settings, admin y Jam management son dead routes con copy engañoso.
- `packages/auth`, `notifications`, `observability`, `ui`, `i18n` son shells que añaden boundaries sin funcionalidad.
- `flagEntitlement` importado en `app.ts` no aporta al flujo; varios imports/vars muertos no son atrapados por lint.
- TS strict está bien configurado, pero edge no typecheckea y los scripts raíz no están instalados.
- `hashPassword` es `local:${password}`; aceptable sólo si local mode está físicamente excluido de producción, cosa no garantizada.
- `createJam` contiene un `if` de autorización con cuerpo vacío: defecto de seguridad inequívoco.
- `creditTreasury` no autoriza ni audita y confunde `reason` con withdrawal kind.
- Error handling suele `return` silencioso si no auth; no hay form errors ni confirmation.

### Qué eliminar/consolidar

1. Eliminar CLI TypeScript y el pseudo real Codex path TS.
2. Eliminar todas las rutas heading-only del navigation hasta que tengan un vertical slice, o protegerlas con feature flags no discoverable.
3. Eliminar modos `live` que no sean live; usar nombres `mock`/`unsupported` y fallar si production los selecciona.
4. Eliminar packages vacíos hasta que haya una API que justifique boundary.
5. Dividir `MultiplayerApp`; no añadir más métodos.
6. Generar contratos cross-language; no mantener manualmente tres protocolos.

## 9. Seguridad, privacidad, RLS, secret isolation

### Blockers

1. `requireRunner` permite requests sin Bearer; debe fallar si falta/malforma.
2. `/v1/leases` no requiere identidad de plataforma; un atacante puede convertir runners en targets.
3. `/v1/runs/:id/cancel` y GET events no autorizan viewer/runner.
4. WebSocket upgrades no validan Supabase JWT ni runner token.
5. Pair start acepta `ownerId` del body y default `anonymous`.
6. `RunnerGateway` y `PairingHub` separan stores: un runner registrado en PairingHub no existe automáticamente en RunnerGateway.
7. Default mock signing seed está en `wrangler.toml`; production no valida que se reemplace.
8. No CSP/security headers/origin validation/CSRF strategy/rate limits web.
9. Mensajes se renderizan como React text —XSS directo mitigado por escaping— pero no hay markdown sanitizer ni attachment policy.
10. RLS no cubre ni la fracción mínima.
11. Local session cookie no establece `secure`, expiración ni firma; el token vive en JSON en claro.
12. No hay revoked membership/session immediate propagation.
13. `createJam`, `scoreSubmission`, `addJamTrack`, Treasury y varios getters carecen de autorización.
14. Key local en archivo y sandbox no enforceado.
15. Dependencias contienen RCE crítica conocida.

El threat model es una buena lista, pero sus dispositions “Mitigate” no significan closed. Debe incluir columnas `implemented control`, `test`, `residual risk`, `owner`; hoy se confunde intención con mitigación.

## 10. Billing, entitlements, Treasury

`PLAN_DEFINITIONS` y `resolveEffectiveEntitlements` son de las mejores piezas TS: deterministas, legibles y con tests de stacking básicos. Pero no satisfacen el modelo configurable en DB ni el lifecycle comercial.

Fallos:

- Billing webhook confía `plan_key`, `subject_type`, `subject_id` en `custom_data` sin reconciliar variant/provider ownership.
- No idempotencia: replay duplica grants.
- Cancelación devuelve `[]` pero no revoca grants existentes.
- `live` es mock.
- No portal, checkout real, grace, failed payment, subscription state o repair.
- `applyPlan` puede ser llamado internamente sin audit/provider proof.
- Treasury mantiene balance mutable; no constraint de sum ledger en runtime JSON.
- `creditTreasury` no verifica capability, no audit y permite cualquier amount mientras no deje balance negativo.
- No sponsorship allocation, bounty, spending o expiry.

Recomendación: ledger double-entry simple o, al menos, append-only entries con balance derivado/constraint; provider deliveries private con unique provider event ID; entitlement projection reconstruible. Nunca conceder un plan desde metadata cliente sin mapear `variant_id` server-side.

## 11. Trust: moderation, reputation, notifications, i18n, a11y, perf, observability

- **Moderation:** inexistente; inaceptable para public network.
- **Reputation:** `computeReputation` contradice el plan al producir un score global simplista. Eliminarlo y proyectar métricas/evidence por dimensión.
- **Notifications:** sólo title/body/read. Sin taxonomy, preferencias, dedupe, digest o email.
- **i18n:** 8 strings totales; no integración en React ni locale routing/formatting.
- **A11y:** focus global y HTML básico son un inicio, no WCAG evidence. Sidebars no tienen landmarks/labels consistentes, forms carecen de errores, live updates no anuncian.
- **Performance:** el bundle inicial es razonable (~102 kB shared) porque el producto casi no tiene client features. No es evidencia de cumplir Build Room/chat/diff budgets.
- **Observability:** un logger shallow redaction por nombre de key no redacciona strings/headers anidados de forma fiable. No trace IDs cross-system ni metrics.

## 12. Testing, CI, ops, demo/seed

Las pruebas de dominio y Rust son valiosas; especialmente canonicalización, lease replay, terminal states, visibility y policy. El problema es la promoción del nivel de evidencia:

- `scenarios.test.ts` no es acceptance/E2E.
- RLS test no inicia Postgres ni usa roles; sólo compara función TS y regex SQL.
- No se prueba concurrencia.
- Edge tests no detectan que auth missing sea permitido.
- E2E son dos smoke tests y no corrieron.
- No visual/a11y/load.
- No Storybook.
- CI no corre typecheck/lint/format; Rust puede fallar sin romper build.
- Edge typecheck falla hoy.
- Root tooling declara Turbo/Prettier sin dependencias.
- `db:reset` borra `.data`, contradiciendo la documentación que dice aplicar migrations.
- `dev:services` no inicia Supabase/edge/storage/webhook harness; sólo imprime mensajes salvo `START_POSTGRES=1`.
- Seed tiene nombres correctos, pero no la profundidad requerida y referencia imágenes inexistentes.

## 13. Plan de cierre vs master plan

### P0 — correctness / security / honesty

1. **Retirar claim “Runnable local v1”.** Por qué: afecta decisiones y confianza. Dónde: `implementation-status`, `completion-report`, README/status. Cambio: taxonomy de evidencia y matriz real. **S**. Dependencia: ninguna.
2. **Bloquear edge y rehacer auth.** Por qué: remote execution boundary crítica. Dónde: `apps/edge/src/api.ts`, WS upgrades. Cambio: fail-closed bearer/JWT, platform-auth lease issuance, viewer authorization, scoped CORS, replay/rate tests. **L**. Depende de contrato/auth.
3. **Actualizar dependencias vulnerables.** Por qué: RCE crítica Next. Dónde: manifests/lockfile. Cambio: versiones patched, audit gate. **M**. Depende de regression build.
4. **Elegir una autoridad de datos.** Por qué: JSON no es deployable. Dónde: `packages/server`, `apps/web/lib/app-instance.ts`. Cambio: Postgres-only runtime; file adapter sólo test/dev fixture no concurrente. **XL**. Depende de schema.
5. **Implementar migration/RLS real.** Por qué: privacidad privada es promesa central. Dónde: `supabase/migrations`, nuevo `packages/db`. Cambio: vertical slice tablas/policies/functions/tests con roles reales. **XL**. Dependencia: data model reducido.
6. **Unificar protocolo.** Por qué: TS/edge/Rust divergen. Dónde: domain/runner-protocol/edge/crates. Cambio: schemas generados y vectors cross-language. **L**. Dependencia: decisión canónica.
7. **Eliminar firma fake.** Por qué: invalida approval-native. Dónde: task page, `offerPledge`. Cambio: runner signs canonical payload; server verifies registered key. **L**. Depende de pairing integrado.
8. **Hacer CI bloqueante y ejecutable.** Por qué: gates actuales mienten. Dónde: root package + `ci.yml`. Cambio: install tooling, typecheck edge, lint, format, rust strict, audit, DB/RLS. **M**. Dependencia: fixes anteriores.
9. **Cerrar mutaciones sin capability.** Por qué: Jam/Treasury/runner abuse. Dónde: `MultiplayerApp` mientras se migra. Cambio: command handlers con authorization explícita y tests negativos. **M**. Dependencia: capability policy.
10. **Separar producción de local mock.** Por qué: defaults inseguros. Dónde: config/bootstrap. Cambio: production fail-closed, no dev secrets, no fake live. **M**. Dependencia: adapters.

### P1 — product-complete gaps

1. **Vertical slice auth + project tenancy.** GitHub OAuth, magic link, onboarding, sessions/revoke, create/join/invite. **XL**. Dónde: auth/web/db. Depende de P0 DB/RLS.
2. **Vertical slice execution end-to-end.** Pairing→pledge→accept→lease→sim runner→events→draft PR mock. **XL**. Dónde: web/edge/Rust/contracts. Depende de protocolo/auth.
3. **Chat productivo.** Messages, edit/tombstone, threads, reactions, mentions, attachments, unread, realtime/backfill. **XL**. Depende de RLS/storage.
4. **Governance/work completo.** Immutable proposal/task revisions, dependencies/labels/assignments, slot transaction. **L**. Depende de DB commands.
5. **GitHub App real.** Installations, links, delivery idempotency, reconcile, confirmed reviews. **XL**. Depende de outbox/DB.
6. **Runner workspace real.** Clone/worktree/base SHA/git/gh/draft PR, process kill, keychain. **XL**. Depende de protocol.
7. **Storage real.** R2 signed URLs, object metadata/quota/MIME/checksum/quarantine. **L**. Depende de DB.
8. **Billing lifecycle.** Provider variant mapping, delivery idempotency, subscriptions/grace/portal/Capacity Pass. **L**. Depende de DB/outbox.
9. **Moderation minimum viable.** Report, block/mute, ban, tombstone, queue, freeze, audit. **L**. Depende de tenancy/audit.
10. **Jams real o fuera de v1.** Si permanece: authorization, tracks/rules/teams/rubric/submission evidence/gallery. **XL**. Depende de releases/entitlements.

### P2 — salto de calidad

1. **Rediseñar arquitectura como modular monolith.** Extraer commands/queries/policies del God Object. **XL**. Depende de P1 slices.
2. **Design system real + Storybook.** Foundations y componentes domain-specific con keyboard/a11y. **L**.
3. **Rediseñar Build Room.** Timeline normalizada, policy/evidence rail, diff/tests/checkpoints, reconnect. **XL**.
4. **PR review GitHub-quality.** Lazy diff, files, threads, checks, evidence. **XL**.
5. **Project shell keyboard-first.** K/P, nav, drawers, context, mobile. **L**.
6. **Reputation por evidencia, sin score global.** Projections reversibles y consent privacy. **L**.
7. **Observability integrada.** Trace IDs web→outbox→edge→runner→GitHub, metrics y redaction. **L**.
8. **Property/concurrency/security testing.** Postgres concurrent slots/leases/ledger/RLS plus protocol fuzz. **L**.

### P3 — polish

1. Completar EN/ES, locale/timezone y expansion tests. **L**.
2. Axe + manual keyboard + screen reader announcements. **L**.
3. Visual baselines 4 viewports y canonical references reales. **M**.
4. Performance/load budgets con datos realistas. **L**.
5. Email templates y notification preferences/digests. **M**.
6. Runner desktop trust UI, signing/update/release matrix. **XL**.
7. Seed narrativo completo y assets coherentes. **M**.
8. Restore drill, webhook reconciliation drill y incident game day. **M**.

## 14. Cambios fuertes que yo autorizaría ahora

1. **Borrar el runtime file-backed del web** y aceptar una pausa de features hasta que Postgres/RLS sea real.
2. **Borrar 40–50 rutas teatrales** de navegación y status; reintroducir sólo vertical slices terminados.
3. **Borrar el runner CLI TypeScript** y todo completion “real” que devuelve `simulate_completion`.
4. **Congelar Build Jams y billing UI** hasta cerrar tenancy + execution; son amplitud sin núcleo.
5. **Reescribir edge control plane fail-closed** en lugar de parchar checks locales.
6. **Adoptar contratos generados cross-language** aunque implique breaking changes totales al protocolo actual.
7. **Eliminar el score `computeReputation`** antes de que se convierta en comportamiento de producto.
8. **Instituir release gates no negociables**: ningún check de seguridad/Rust/DB puede ser `continue-on-error`.
9. **Cambiar el milestone de “v1 completo” a “trusted contribution slice”.** Objetivo demostrable: una contribución pública y una privada, de browser a runner y draft PR, con evidencia.

## 15. Qué NO tocar

- No cambiar el principio local-first ni mover credenciales/model inference al host.
- No añadir native Git, auto-merge, auto-deploy, tokens/equity o managed compute a v1.
- Conservar los state machines TypeScript como base conceptual, ajustando transacciones y evidencia.
- Conservar `PLAN_DEFINITIONS` y la resolución determinista, migrando definiciones a datos sin perder pureza.
- Conservar canonicalización, firmas, lease replay protection y policy types del protocolo Rust.
- Conservar la postura de draft PR y GitHub como source of truth.
- Conservar la paleta/token direction, radios contenidos, rail geometry y marca SVG; necesitan ejecución, no reinvención.
- Conservar las pruebas unitarias actuales como regresión de dominio; dejar de llamarlas aceptación.
- Conservar los ADR como decisiones, pero marcar explícitamente implementación y evidencia por separado.
- Conservar la prioridad del master plan §49: máquina/privacidad/autorización antes que velocidad o superficie.
