# MULTIPLAYER vs master plan — informe unificado

**Fecha:** 16 Aug 2026  
**Repo:** `multiplayer-coding`  
**Autoridad:** `MULTIPLAYER_COMPREHENSIVE_CODEX_BUILD_PROMPT.md`  
**Método:** 20 auditorías paralelas read-only (informes 01–20 en este directorio)

## Veredicto

El repositorio **no es el v1 del master plan**. Es un prototipo vertical file-backed con reglas de dominio reales. Tampoco es el Phase 0 vacío que describe GSD.

`docs/implementation-status.md` y `docs/completion-report.md` sobre-reclaman las fases 0–10. `.planning/STATE.md` sub-reclama 0% y apps vacíos. Gana el Definition of Done del master prompt (§0, §47, §48): no reclamar flujos que no se ejercieron con persistencia real y autorización.

## Scores

| Métrica | Valor | Notas |
| --- | --- | --- |
| Requirements `VERIFIED_DONE` | 32 / 94 | `.planning/REQUIREMENTS.md` lista 94 IDs; la línea de coverage dice 88 |
| Partial | 42 | Tipos/servidor existen; UI, RLS o adapter live incompletos |
| Stub or fake | 7 | Página o paquete existe y no cumple el contrato |
| Missing | 13 | No hay implementación |
| Rutas REAL_WIRED | ~31 / 81 | Section 28: todos los `page.tsx` existen; ~50 son shells |
| Completitud media por fase | ≈ 32% | Estimación de auditor, no métrica de release |
| Playwright A–G | 0 / 7 | 7 Vitest in-memory; 2 smokes anónimos |
| Tablas SQL vs §13.2 | 14 / ~110 | 1 policy RLS (`projects_select`) |

### Completitud por fase (estimación)

| Fase | Score | Veredicto | Qué falta vs §46 |
| --- | ---: | --- | --- |
| 0 Repo + design | 60% | PARTIAL | Rasters canónicos, Storybook, status honesto |
| 1 Identity + RLS | 35% | PARTIAL | OAuth, magic link, Postgres path, RLS completa |
| 2 Network + shell | 28% | PARTIAL | FTS, ⌘K, threads, chat RLS, nav mobile |
| 3 Governance | 42% | PARTIAL | Revisions table, board, DONE evidence, `REQUEST_TO_BUILD` |
| 4 GitHub | 18% | PARTIAL | App install, delivery store, review confirm |
| 5 Runner protocol | 38% | PARTIAL | Un solo protocolo; keychain; Build Room live |
| 6 Codex adapter | 22% | PARTIAL | No silent downgrade; git/gh real; desktop 29.19 |
| 7 Billing + Treasury | 40% | PARTIAL | LS live, downgrade, pricing desde planes |
| 8 Private orgs | 32% | PARTIAL | IDOR, org UI, GHUB-04, contribution terms |
| 9 Build Jams | 24% | PARTIAL | Auth create, rubric, submit/judge UI |
| 10 Trust + release | 12% | PARTIAL | Moderation, email, a11y, i18n, E2E, CI gates |

## Conflicto de autoridad

| Fuente | Claim | Disco |
| --- | --- | --- |
| `docs/implementation-status.md` | Runnable local v1; fases 0–9 checked | File store + ~50 shell routes |
| `docs/completion-report.md` | A–G passed; inventory completo | 7 Vitest in-memory; inventory = filenames |
| `.planning/STATE.md` | 0%; apps/crates/migrations empty | `apps/web`, crates, SQL, tests |
| Master prompt §0 / §48 | Do not claim unexercised flows | **Autoridad ganadora** |

Fuera de scope de v1 (sin violaciones): Git hosting nativo, voice/video, managed cloud agents, equity/tokens/withdrawal, auto-merge, auto-deploy, browser IDE, mobile nativo.

## Qué está realmente hecho

- Login demo (`AUTH_MODE` de facto local) y cookie `mp_session`.
- Helpers de visibilidad: Aster no aparece en search anónimo; slugs no autorizados → 404 de página.
- Join comunitario gratis vs cuota de Active Builder (Scenario D).
- Invalidación de pledge/lease al cambiar el hash de la task (Scenario B).
- 5 Active Build Slots + Capacity Pass +10 (dominio + test).
- `draft: true`, sandbox niega deploy/auto-merge, `assertNoWithdrawal`.
- Seed: Neon Colony, LocalMind, Autonomous Cyber Range, Pixel Commons, Orbital Maps, Project Aster, Agentic Game Jam 2026.
- ADRs 0001–0009 y runbooks (describen un sistema que no es el que corre).
- Crates Rust con tests de protocolo/policy (CI los corre con `continue-on-error: true`).

La persistencia del producto es `.data/app.json`. `PERSISTENCE_MODE`, `AUTH_MODE`, `GITHUB_MODE`, `BILLING_MODE` y `STORAGE_MODE` se parsean y **no cambian** el runtime. `loadConfig()` no lo importa web/server/edge.

## Riesgos de falsa completion

1. Copy “Data is live from the project store” en páginas que no renderizan las filas.
2. Settings que dicen que persisten y no tienen form.
3. Árbol `/admin/*` y `/manage/jams/*` = headings.
4. Dos stacks de runner (web `pk-${userId}` vs edge/CLI `/v1/pair/*`).
5. Approve de PR escribe estado local y puede marcar task `DONE`.
6. Landing/Explore parecen una red; falta casi todo §29.1/§29.2.
7. Billing/treasury parecen monetizados; pricing es un array estático.
8. Jams: register público sí; create/submit/judge no.
9. Docs que certifican el inventory como shipped.

## Escenarios A–G

El master prompt §47 exige que pasen con **persistencia real y autorización**. Hoy son Vitest contra `MultiplayerApp` in-memory.

| Scenario | Vitest | Product E2E | Holes |
| --- | --- | --- | --- |
| A Public contribution | Pass | Missing | Firma fake; no auto-start; PR mock; sin contribution history |
| B Bait-and-switch | Pass | Missing | No re-pledge; Accept sigue visible en INVALIDATED |
| C Private startup | Thin | Missing | 1 invite, no 30; sin suite OG/API; sin sponsor-on-invite |
| D Free limits | Strong | Missing | Sin UI archive/upgrade; invite-as-BUILDER bypasea cuota |
| E Provider limit | Pass | Missing | Sin UI wait / other-pledge / new-route |
| F Build Jam | Service-only | Missing | Usa jam seed; no create-project, rubric, manage UI |
| G Security | Partial | Missing | Sin quarantine de attachments; sin RLS SQL live; channel IDOR |

## Plan

No pulir Phase 10 sobre shells. Corregir honestidad, cerrar leaks, reentrar el roadmap en Phase 1. File mode queda como fallback local. Cada ola termina cuando el criterio es true en Postgres.

### P0

1. Reescribir `implementation-status.md`, `completion-report.md` y GSD STATE para que coincidan con lo ejercido.
2. `PERSISTENCE_MODE=postgres`: Drizzle, migraciones aplicadas, RLS en toda tabla tenant, matrix tests con roles SQL.
3. Cerrar IDOR de channel y release. Colapsar `PRIVATE_PROJECT` a `NOT_FOUND` en HTTP/JSON.
4. Autorizar `applyPlan`, `creditTreasury`, `createJam`, pairing personal y `channel.read` en lecturas.
5. Edge fail-closed: bearer obligatorio, no devolver lease en claro, no `POST /v1/leases` público, no `CORS *`.
6. Webhooks idempotentes (delivery ID). Replay de billing no debe apilar otro Capacity Pass.
7. Dejar de guardar `local:${password}` y sessions en JSON. Llamar `assertProductionConfig` al boot.
8. GitHub OAuth + magic link, onboarding con username reservado, listar/revocar sesiones, sign-out.
9. Un solo hash de lease + verificar Ed25519. Eliminar `sig:user:task` y `pk-${userId}`.
10. Review de PR pending hasta confirm de GitHub/mock. Nunca `DONE` por un write local.

### Olas 1–10

| Ola | Fase | Hecho cuando |
| --- | --- | --- |
| 1 | Identity + tenant | OAuth/magic link; PUBLIC/UNLISTED/PRIVATE; Aster no se infiere por search, slug, OG, errores, channel id ni release id; RLS live |
| 2 | Network + shell | Headline *Build wild things together.*; Explore público con filtros + cursor; ⌘K/⌘P + nav mobile; chat con nonce, sanitize, threads y RLS de canal |
| 3 | Governance | Voto/decisión persisten la revision; tasks con deps/labels/board; DONE con evidencia; default `REQUEST_TO_BUILD`; slot+cuota en una transacción |
| 4 | GitHub | App o mock install; webhooks persisten y reconcilian; review confirma; sigue sin auto-merge |
| 5 | Runner | Un protocolo domain/edge/Rust; pairing con código hasheado + keychain; `canAutoStart`; Build Room stream; bait-and-switch en el gateway |
| 6 | Codex | Missing secure mode bloquea; draft PR con git/gh local; checkpoint sobrevive restart; desktop 29.19 o el checkbox queda vacío |
| 7 | Billing | `resolveEntitlements(subject, grants, plans, now)`; pricing desde planes (Scale + Pass); archive + downgrade sin borrar; portal/grace/failed-pay; treasury adjust con audit |
| 8 | Private orgs | Org workspace real; sponsor-on-invite; acknowledgement comercial; installation token solo en memoria |
| 9 | Jams | Create autorizado con dates/tracks/rules/rubric; team crea proyecto jam; submit release/demo/repo; jueces usan rubric; grants expiran sin borrar |
| 10 | Trust + release | Inbox por categoría + email; reputación por outcomes; report/block/mute/queue/freeze; EN+ES; axe + visual; Playwright A–G; CI hard-fail |

### Definition of Done para no volver a overclaim

- Cada ruta v1 navega y muta estado real.
- A–G pasan en Playwright contra Postgres.
- RLS corre como SQL roles, no como regex del migration file.
- `cargo test` es gate duro.
- Ninguna página dice “data is live” si no renderiza las filas que cargó.

## Informes individuales

Ver [INDEX.md](./INDEX.md). Cada archivo 01–20 es el informe completo del auditor de esa área.
